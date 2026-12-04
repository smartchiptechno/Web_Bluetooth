const ESC = "\x1B";
const GS = "\x1D";
const PRINTER_SERVICES = [0xffe0, 0xfff0, 0x18f0];

let printerDevice = null;
let printerCharacteristic = null;

const browserSupported =
  typeof navigator !== "undefined" &&
  "bluetooth" in navigator &&
  typeof navigator.bluetooth.requestDevice === "function";

export const isBluetoothPrinterSupported = () => browserSupported;

export const getPrinterName = () => printerDevice?.name || "";

export const connectBluetoothPrinter = async () => {
  if (!browserSupported) {
    throw new Error(
      "Bluetooth printing is not supported in this browser. Use Chrome or Edge over HTTPS.",
    );
  }

  printerDevice = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: PRINTER_SERVICES,
  });

  const server = await printerDevice.gatt.connect();
  let characteristic = null;

  for (const serviceUuid of PRINTER_SERVICES) {
    try {
      const service = await server.getPrimaryService(serviceUuid);
      const characteristics = await service.getCharacteristics();
      characteristic =
        characteristics.find((item) => item.properties.write) ||
        characteristics.find((item) => item.properties.writeWithoutResponse) ||
        null;
      if (characteristic) break;
    } catch (_) {
      // Try the next common ESC/POS printer service.
    }
  }

  if (!characteristic) {
    throw new Error(
      "The printer was connected, but no writable GATT characteristic was found.",
    );
  }

  printerCharacteristic = characteristic;
  printerDevice.addEventListener("gattserverdisconnected", () => {
    printerCharacteristic = null;
  });

  return printerDevice.name || "Bluetooth Printer";
};

export const disconnectBluetoothPrinter = async () => {
  if (printerDevice?.gatt?.connected) {
    await printerDevice.gatt.disconnect();
  }
  printerCharacteristic = null;
};

const writeCharacteristic = async (bytes) => {
  if (!printerCharacteristic) {
    throw new Error("Printer is not connected.");
  }

  if (printerCharacteristic.properties.writeWithoutResponse) {
    await printerCharacteristic.writeValueWithoutResponse(bytes);
  } else {
    await printerCharacteristic.writeValue(bytes);
  }
};

const writeInChunks = async (bytes, chunkSize = 20) => {
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    await writeCharacteristic(bytes.slice(offset, offset + chunkSize));
  }
};

const textLine = (text, width = 32) => {
  const value = String(text ?? "");
  return value.length > width ? value.slice(0, width) : value;
};

const labelValue = (label, value, width = 32, labelWidth = 16) => {
  const left = `${String(label).padEnd(labelWidth)}:`;
  const valueWidth = Math.max(0, width - left.length - 1);
  const right = String(value ?? "").slice(0, valueWidth);
  const spaces = width - left.length - right.length;
  return `${left}${" ".repeat(spaces)}${right}`;
};

export const printMilkReceipt = async ({
  dairyName,
  receiptNo,
  deviceCode,
  memberCode,
  memberName,
  milkType,
  date,
  shift,
  fat,
  snf,
  qty,
  rate,
  incentive,
  totalAmount,
  isEdited = false,
}) => {
  if (!printerCharacteristic) {
    throw new Error("Connect a Bluetooth printer before printing.");
  }

  const amount = Number(qty || 0) * Number(rate || 0);
  const suppliedTotal = Number(totalAmount);
  const grandTotal =
    Number.isFinite(suppliedTotal) && suppliedTotal > 0
      ? suppliedTotal
      : amount + Number(incentive || 0);

  const receipt =
    `${ESC}@` +
    `${ESC}a\x01` +
    `${ESC}E\x01${textLine(dairyName || "MILK COLLECTION", 32)}${ESC}E\x00\n` +
    `${textLine("SMARTMILK COLLECTION RECEIPT", 32)}\n` +
    "--------------------------------\n" +
    `${ESC}a\x00` +
    `${labelValue("Receipt No", receiptNo || "", 32, 11)}\n` +
    `${labelValue("Device", deviceCode, 32, 11)}\n` +
    `${labelValue("Member Code", memberCode, 32, 11)}\n` +
    `${labelValue("Member Name", textLine(memberName || "", 20), 32, 11)}\n` +
    `${labelValue("Date", date, 32, 11)}\n` +
    `${labelValue("Shift", shift, 32, 11)}\n` +
    "--------------------------------\n" +
    `${labelValue("Milk Type", milkType)}\n` +
    `${labelValue("FAT(%)", `${Number(fat || 0).toFixed(1)}`)}\n` +
    `${labelValue("SNF(%)", Number(snf || 0).toFixed(1))}\n` +
    `${labelValue("Quantity(L)", `${Number(qty || 0).toFixed(2)}`)}\n` +
    `${labelValue("Rate (Rs.)", Number(rate || 0).toFixed(2))}\n` +
    `${labelValue("Amount (Rs.)", amount.toFixed(2))}\n` +
    `${labelValue("Incentive (Rs.)", Number(incentive || 0).toFixed(2))}\n` +
    "--------------------------------\n" +
    `${ESC}E\x01${labelValue("TOTAL (Rs.)", grandTotal.toFixed(2), 32)}${ESC}E\x00\n` +
    "--------------------------------\n" +
    (isEdited
      ? `${ESC}a\x01${ESC}E\x01RECORD EDITED${ESC}E\x00\n--------------------------------\n`
      : "") +
    `${ESC}a\x01` +
    "Thank you\n\n" +
    `${GS}V\x00`;

  await writeInChunks(new TextEncoder().encode(receipt));
};
