import { BLUETOOTH_SPP_UUID } from "./serialScale";

const DEFAULT_ANALYZER_SERIAL_SETTINGS = {
  baudRate: 9600,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
};

const VALID_STOP_BITS = [1, 1.5, 2];

export const normalizeSerialAnalyzerSettings = (settings = {}) => {
  const baudRate = parseInt(String(settings.baudRate ?? ""), 10);
  const dataBits = Number(settings.dataBits);
  const rawStopBits = Number(settings.stopBits ?? settings.stopBit);
  const parity = settings.parity ?? settings.parityBit;

  return {
    baudRate:
      Number.isFinite(baudRate) && baudRate > 0
        ? baudRate
        : DEFAULT_ANALYZER_SERIAL_SETTINGS.baudRate,
    dataBits: dataBits === 7 || dataBits === 8 ? dataBits : 8,
    parity: ["none", "even", "odd"].includes(parity) ? parity : "none",
    stopBits: VALID_STOP_BITS.includes(rawStopBits) ? rawStopBits : 1,
  };
};

export const normalizeAnalyzerSettings = (settings = {}) => ({
  ...normalizeSerialAnalyzerSettings(settings),
  selectedAnalyzer:
    typeof settings.selectedAnalyzer === "string"
      ? settings.selectedAnalyzer.trim()
      : "",
  autoConnect:
    settings.autoConnect === true || settings.autoConnect === "Y",
});

export const toDbAnalyzerSettings = (settings = {}, extra = {}) => {
  const normalized = normalizeAnalyzerSettings(settings);
  const selectedAnalyzer =
    typeof extra.selectedAnalyzer === "string"
      ? extra.selectedAnalyzer.trim()
      : normalized.selectedAnalyzer;
  const autoConnect =
    typeof extra.autoConnect === "boolean"
      ? extra.autoConnect
      : normalized.autoConnect;

  return {
    baudRate: normalized.baudRate,
    dataBits: normalized.dataBits,
    parityBit: normalized.parity,
    stopBit: normalized.stopBits,
    selectedAnalyzer,
    autoConnect,
  };
};

export const isSerialAnalyzerSupported = () =>
  typeof navigator !== "undefined" &&
  "serial" in navigator &&
  typeof navigator.serial.requestPort === "function";

const requestSerialAnalyzerPort = async () => {
  try {
    return await navigator.serial.requestPort({
      allowedBluetoothServiceClassIds: [BLUETOOTH_SPP_UUID],
    });
  } catch (error) {
    if (error?.name === "TypeError") {
      return await navigator.serial.requestPort();
    }
    throw error;
  }
};

export const pairBluetoothSerialAnalyzer = async (options = {}) => {
  if (!isSerialAnalyzerSupported()) {
    throw new Error(
      "Milk analyzer serial pairing requires Chrome or Edge with Web Serial support."
    );
  }

  const port = await requestSerialAnalyzerPort();
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};

  const resolvedName =
    typeof options.analyzerName === "string" && options.analyzerName.trim()
      ? options.analyzerName.trim()
      : typeof options.selectedAnalyzer === "string" &&
          options.selectedAnalyzer.trim()
        ? options.selectedAnalyzer.trim()
        : "HC-05";

  return {
    analyzerName: resolvedName,
    bluetoothServiceClassId: info.bluetoothServiceClassId || null,
    vendorId: Number.isInteger(info.usbVendorId) ? info.usbVendorId : null,
    productId: Number.isInteger(info.usbProductId) ? info.usbProductId : null,
  };
};
