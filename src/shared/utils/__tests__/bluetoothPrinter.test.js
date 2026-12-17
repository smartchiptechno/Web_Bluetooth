import {
  AppConstants,
  clearLocalStorage,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "../localStorage";
import {
  BLUETOOTH_PRINTER_FILTERS,
  BLUETOOTH_SPP_PRINTER_UUID,
  autoConnectBluetoothPrinter,
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getBluetoothPrinterState,
  getSavedPrinterCompatibility,
  getStoredBluetoothDevices,
  isBluetoothPrinterSupported,
  printMilkReceipt,
  removeStoredBluetoothDevice,
  setBluetoothDeviceAutoConnect,
  subscribeBluetoothPrinter,
} from "../bluetoothPrinter";

const createMockBluetoothDevice = ({
  id,
  name,
  serviceUuid = 0xffe0,
  writeProps = { write: true, writeWithoutResponse: false },
  failFirstConnect = false,
  supportsWatchAdvertisements = false,
} = {}) => {
  let connected = false;
  let connectAttempts = 0;
  const listeners = new Map();

  const characteristic = {
    properties: writeProps,
    writeValue: jest.fn().mockResolvedValue(undefined),
    writeValueWithoutResponse: jest.fn().mockResolvedValue(undefined),
  };

  const gattServer = {
    getPrimaryService: jest.fn(async (uuid) => {
      if (uuid !== serviceUuid) {
        throw new Error(`Service ${uuid} not found`);
      }
      return {
        getCharacteristics: jest.fn().mockResolvedValue([characteristic]),
      };
    }),
  };

  const device = {
    id,
    name,
    gatt: {
      get connected() {
        return connected;
      },
      connect: jest.fn(async () => {
        connectAttempts += 1;
        if (failFirstConnect && connectAttempts === 1) {
          throw new Error("Bluetooth Device is no longer in range");
        }
        connected = true;
        return gattServer;
      }),
      disconnect: jest.fn(async () => {
        connected = false;
      }),
    },
    characteristic,
    addEventListener: jest.fn((event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    }),
    removeEventListener: jest.fn((event, handler) => {
      listeners.get(event)?.delete(handler);
    }),
    emit(event, payload = {}) {
      if (event === "gattserverdisconnected") {
        connected = false;
      }
      listeners.get(event)?.forEach((handler) => handler(payload));
    },
  };

  if (supportsWatchAdvertisements) {
    device.watchAdvertisements = jest.fn(async () => {
      setTimeout(() => {
        device.emit("advertisementreceived");
      }, 10);
    });
  }

  return device;
};

const originalTextEncoder = global.TextEncoder;

beforeAll(() => {
  if (!global.TextEncoder) {
    global.TextEncoder = class {
      encode(value) {
        return Uint8Array.from(Array.from(value, (character) => character.charCodeAt(0)));
      }
    };
  }
});

afterAll(() => {
  if (!originalTextEncoder) {
    delete global.TextEncoder;
  }
});

describe("Bluetooth device storage and auto-connect", () => {
  beforeEach(async () => {
    localStorage.clear();
    jest.clearAllMocks();
    await disconnectBluetoothPrinter();
    localStorage.clear();
  });

  afterEach(async () => {
    await disconnectBluetoothPrinter();
    delete navigator.bluetooth;
  });

  test("clearLocalStorage preserves stored Bluetooth devices across logout", () => {
    setItemToLocalStorage(AppConstants.accessToken, "token-123");
    setItemToLocalStorage(AppConstants.refreshToken, "refresh-123");
    setItemToLocalStorage(AppConstants.userInfo, { dairyName: "Demo Dairy" });
    setItemToLocalStorage(AppConstants.bluetoothDevices, [
      { id: "dev-1", name: "MPT-II", autoConnect: true },
    ]);

    clearLocalStorage();

    expect(getItemFromLocalStorage(AppConstants.accessToken)).toBeNull();
    expect(getItemFromLocalStorage(AppConstants.refreshToken)).toBeNull();
    expect(getItemFromLocalStorage(AppConstants.userInfo)).toBeNull();
    expect(getStoredBluetoothDevices()).toHaveLength(1);
    expect(getStoredBluetoothDevices()[0]).toMatchObject({
      id: "dev-1",
      name: "MPT-II",
      autoConnect: true,
    });
  });

  test("stores connected Bluetooth devices in order of most recent use", async () => {
    const printerA = createMockBluetoothDevice({
      id: "printer-a",
      name: "MPT-II",
      serviceUuid: 0xffe0,
    });
    const printerB = createMockBluetoothDevice({
      id: "printer-b",
      name: "RPP02N",
      serviceUuid: 0x18f0,
    });

    navigator.bluetooth = {
      requestDevice: jest
        .fn()
        .mockResolvedValueOnce(printerA)
        .mockResolvedValueOnce(printerB),
      getDevices: jest.fn().mockResolvedValue([printerA, printerB]),
    };

    await connectBluetoothPrinter();
    await new Promise((r) => setTimeout(r, 5));
    await connectBluetoothPrinter();

    expect(navigator.bluetooth.requestDevice).toHaveBeenNthCalledWith(1, {
      filters: BLUETOOTH_PRINTER_FILTERS,
      optionalServices: expect.arrayContaining([0xffe0, 0xfff0, 0x18f0]),
    });
    expect(BLUETOOTH_PRINTER_FILTERS).not.toContainEqual({
      namePrefix: "Amigos",
    });
    expect(
      navigator.bluetooth.requestDevice.mock.calls[0][0].acceptAllDevices,
    ).toBeUndefined();

    const stored = getStoredBluetoothDevices();
    expect(stored).toHaveLength(2);
    expect(stored[0]).toMatchObject({
      id: "printer-b",
      name: "RPP02N",
      serviceUuid: 0x18f0,
      autoConnect: true,
    });
    expect(stored[1]).toMatchObject({
      id: "printer-a",
      name: "MPT-II",
      serviceUuid: 0xffe0,
      autoConnect: true,
    });
  });

  test("autoConnectBluetoothPrinter reconnects previously stored device via getDevices without requestDevice", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-1",
      name: "BlueTooth Printer",
      serviceUuid: 0xfff0,
    });

    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();
    await disconnectBluetoothPrinter();

    // Simulate a fresh page session where manualDisconnectRequested is reset
    // by using connect/remove or testing with stored entry directly:
    // Re-seed storage after clearing active session via module state check:
    const savedList = getStoredBluetoothDevices();
    expect(savedList).toHaveLength(1);

    // Re-import module to simulate next page load / session
    jest.resetModules();
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    const freshBluetooth = require("../bluetoothPrinter");
    const result = await freshBluetooth.autoConnectBluetoothPrinter();

    expect(result).toMatchObject({
      connected: true,
      name: "BlueTooth Printer",
      id: "printer-1",
    });
    expect(navigator.bluetooth.requestDevice).not.toHaveBeenCalled();
    expect(freshBluetooth.getBluetoothPrinterState()).toMatchObject({
      connected: true,
      deviceName: "BlueTooth Printer",
      deviceId: "printer-1",
    });
  });

  test("reconnects a saved printer without reopening the pairing chooser", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-saved-reconnect",
      name: "SavedPrinter",
      serviceUuid: 0xffe0,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();
    await disconnectBluetoothPrinter();
    const name = await connectBluetoothPrinter({
      deviceId: "printer-saved-reconnect",
      deviceName: "SavedPrinter",
      serviceUuid: 0xffe0,
    });

    expect(name).toBe("SavedPrinter");
    expect(navigator.bluetooth.requestDevice).toHaveBeenCalledTimes(1);
    expect(getBluetoothPrinterState().connected).toBe(true);
  });

  test("reuses the active saved printer instead of opening the pairing chooser", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-already-connected",
      name: "ActivePrinter",
      serviceUuid: 0xffe0,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
    };

    await connectBluetoothPrinter();
    const name = await connectBluetoothPrinter({
      deviceId: "printer-already-connected",
      deviceName: "ActivePrinter",
      serviceUuid: 0xffe0,
    });

    expect(name).toBe("ActivePrinter");
    expect(navigator.bluetooth.requestDevice).toHaveBeenCalledTimes(1);
    expect(getBluetoothPrinterState().connected).toBe(true);
  });

  test("does not open the pairing chooser when a saved printer is unavailable", async () => {
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([]),
    };

    await expect(
      connectBluetoothPrinter({
        deviceId: "printer-unavailable",
        deviceName: "UnavailablePrinter",
      }),
    ).rejects.toThrow("Saved printer is unavailable");

    expect(navigator.bluetooth.requestDevice).not.toHaveBeenCalled();
    expect(getBluetoothPrinterState().status).toBe("disconnected");
  });

  test("uses the printer chooser for saved reconnect when getDevices is unsupported", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-legacy-browser",
      name: "SavedPrinter",
      serviceUuid: 0xffe0,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
    };

    const name = await connectBluetoothPrinter({
      deviceId: "printer-legacy-browser",
      deviceName: "SavedPrinter",
      serviceUuid: 0xffe0,
    });

    expect(name).toBe("SavedPrinter");
    expect(navigator.bluetooth.requestDevice).toHaveBeenCalledWith({
      filters: [{ name: "SavedPrinter" }],
      optionalServices: expect.arrayContaining([0xffe0, 0xfff0, 0x18f0]),
    });
  });

  test("marks auto-reconnect as active while checking permitted devices", async () => {
    setItemToLocalStorage(AppConstants.bluetoothDevices, [
      { id: "printer-pending", name: "Pending Printer", autoConnect: true },
    ]);

    let resolveDevices;
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveDevices = resolve;
          })
      ),
    };

    jest.resetModules();
    const freshBluetooth = require("../bluetoothPrinter");
    const connectPromise = freshBluetooth.autoConnectBluetoothPrinter();

    expect(freshBluetooth.getBluetoothPrinterState().status).toBe("reconnecting");

    resolveDevices([]);
    await expect(connectPromise).resolves.toBeNull();
    expect(freshBluetooth.getBluetoothPrinterState().status).toBe("disconnected");
  });

  test("autoConnectBluetoothPrinter falls back to watchAdvertisements when initial connect fails", async () => {
    setItemToLocalStorage(AppConstants.bluetoothDevices, [
      {
        id: "printer-adv",
        rawName: "AdvPrinter",
        name: "AdvPrinter",
        serviceUuid: 0xffe0,
        autoConnect: true,
        lastConnectedAt: new Date().toISOString(),
      },
    ]);

    const printer = createMockBluetoothDevice({
      id: "printer-adv",
      name: "AdvPrinter",
      serviceUuid: 0xffe0,
      failFirstConnect: true,
      supportsWatchAdvertisements: true,
    });

    jest.resetModules();
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    const freshBluetooth = require("../bluetoothPrinter");
    const result = await freshBluetooth.autoConnectBluetoothPrinter({
      timeoutMs: 1000,
    });

    expect(printer.watchAdvertisements).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      connected: true,
      name: "AdvPrinter",
      id: "printer-adv",
    });
  });

  test("respects autoConnect toggle and forget action", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-toggle",
      name: "TogglePrinter",
      serviceUuid: 0xffe0,
    });

    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();
    setBluetoothDeviceAutoConnect("printer-toggle", false);

    expect(getStoredBluetoothDevices()[0].autoConnect).toBe(false);

    await removeStoredBluetoothDevice("printer-toggle");
    expect(getStoredBluetoothDevices()).toHaveLength(0);
    expect(getBluetoothPrinterState().connected).toBe(false);
  });

  test("notifies subscribers on connect and unexpected disconnect", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-sub",
      name: "SubPrinter",
      serviceUuid: 0xffe0,
    });

    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    const statuses = [];
    const unsubscribe = subscribeBluetoothPrinter((state) => {
      statuses.push({ connected: state.connected, status: state.status });
    });

    await connectBluetoothPrinter();
    expect(getBluetoothPrinterState().connected).toBe(true);

    printer.emit("gattserverdisconnected");
    expect(getBluetoothPrinterState().connected).toBe(false);
    expect(statuses.some((s) => s.connected === true)).toBe(true);
    expect(statuses[statuses.length - 1].connected).toBe(false);

    unsubscribe();
  });

  test("prints a duplicate label when reprinting a saved receipt", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-duplicate",
      name: "DuplicatePrinter",
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();
    await printMilkReceipt({
      dairyName: "Demo Dairy",
      receiptNo: "receipt-1",
      receiptSerialNo: 1,
      memberCode: 1,
      memberName: "Test Member",
      deviceCode: "DPU-01",
      date: "10/12/2026",
      time: "17:45:10",
      shift: "EVENING",
      qty: 1,
      rate: 10,
      totalAmount: 10,
      isDuplicateReceipt: true,
    });

    const printedText = printer.characteristic.writeValue.mock.calls
      .map(([bytes]) => String.fromCharCode(...bytes))
      .join("");
    expect(printedText).toContain("Duplicate Receipt-0001");
    expect(printedText).toContain("Demo Dairy");
    expect(printedText).toContain("Device Code:DPU-01");
    expect(printedText).toContain("0001:Test Member");
    expect(printedText).toContain("10/12/2026 17:45:10 EVENING");
    expect(printedText).not.toContain("Collection Receipt-");
  });

  test("prints analyzer and quantity modes on their receipt labels", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-mode-labels",
      name: "ModeLabelPrinter",
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();
    await printMilkReceipt({
      dairyName: "Demo Dairy",
      receiptNo: "receipt-auto",
      fat: 4.2,
      snf: 8.5,
      qty: 1,
      rate: 10,
      analyzerMode: "AUTO",
      weightMode: "MANUAL",
    });
    await printMilkReceipt({
      dairyName: "Demo Dairy",
      receiptNo: "receipt-manual",
      fat: 4.2,
      snf: 8.5,
      qty: 1,
      rate: 10,
      analyzerMode: "MANUAL",
      weightMode: "AUTO",
    });

    const printedText = printer.characteristic.writeValue.mock.calls
      .map(([bytes]) => String.fromCharCode(...bytes))
      .join("");

    expect(printedText).toContain("FAT ( Auto ) (%)");
    expect(printedText).toContain("SNF ( Auto ) (%)");
    expect(printedText).toContain("FAT (Manual) (%)");
    expect(printedText).toContain("SNF (Manual) (%)");
    expect(printedText).toContain("Qty (Manual) (L)");
    expect(printedText).toContain("Qty ( Auto ) (L)");
  });

  test("ignores serial Bluetooth ports like HC-05 when checking or pairing Bluetooth printers", async () => {
    const hc05SerialPort = {
      open: jest.fn(),
      close: jest.fn(),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_PRINTER_UUID,
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(hc05SerialPort),
      getPorts: jest.fn().mockResolvedValue([hc05SerialPort]),
    };

    expect(isBluetoothPrinterSupported()).toBe(false);

    await expect(
      getSavedPrinterCompatibility({
        name: "Amigos 2-inch",
        transport: "spp",
        serviceUuid: BLUETOOTH_SPP_PRINTER_UUID,
      }),
    ).resolves.toEqual({
      compatible: false,
      reason: "not_paired",
    });

    await expect(
      autoConnectBluetoothPrinter({
        selectedPrinter: "HC-05",
        transport: "spp",
        serviceUuid: BLUETOOTH_SPP_PRINTER_UUID,
      }),
    ).resolves.toBeNull();

    await expect(
      connectBluetoothPrinter({
        transport: "spp",
        serviceUuid: BLUETOOTH_SPP_PRINTER_UUID,
      }),
    ).rejects.toThrow(/Bluetooth printing is not supported/i);

    expect(navigator.serial.requestPort).not.toHaveBeenCalled();
    expect(navigator.serial.getPorts).not.toHaveBeenCalled();
    expect(hc05SerialPort.open).not.toHaveBeenCalled();

    delete navigator.serial;
  });

  test("retries transient GATT connect failure and supports allowAllDevices when printer is unlisted", async () => {
    const flakyPrinter = createMockBluetoothDevice({
      id: "printer-flaky",
      name: "CustomPrinter",
      serviceUuid: 0xffe0,
      failFirstConnect: true,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(flakyPrinter),
      getDevices: jest.fn().mockResolvedValue([flakyPrinter]),
    };

    const name = await connectBluetoothPrinter({ allowAllDevices: true });

    expect(name).toBe("CustomPrinter");
    expect(flakyPrinter.gatt.connect).toHaveBeenCalledTimes(2);
    expect(navigator.bluetooth.requestDevice).toHaveBeenCalledWith({
      acceptAllDevices: true,
      optionalServices: expect.arrayContaining([
        0xffe0,
        0xfff0,
        0x18f0,
        "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
      ]),
    });
  });

  test("autoConnectBluetoothPrinter reconnects remembered printer in memory without getDevices and retries once when watchAdvertisements is unsupported", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-memory-retry",
      name: "MemoryPrinter",
      serviceUuid: 0xffe0,
      failFirstConnect: false,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
    };

    await connectBluetoothPrinter();
    await disconnectBluetoothPrinter();

    // First auto-connect attempt rejects transiently, second succeeds.
    printer.gatt.connect.mockRejectedValueOnce(new Error("Transient GATT busy"));

    const compat = await getSavedPrinterCompatibility({
      id: "printer-memory-retry",
      name: "MemoryPrinter",
    });
    expect(compat).toMatchObject({ compatible: true, reason: "compatible" });

    const result = await autoConnectBluetoothPrinter({
      selectedPrinter: "MemoryPrinter",
      deviceId: "printer-memory-retry",
      serviceUuid: 0xffe0,
      autoConnect: true,
    });
    expect(result).toMatchObject({
      connected: true,
      name: "MemoryPrinter",
      id: "printer-memory-retry",
    });
    expect(navigator.bluetooth.requestDevice).toHaveBeenCalledTimes(1);
  });

  test("connectBluetoothPrinter automatically feeds paper once on connect and skips when already connected", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-feed-manual",
      name: "AMIGOS412",
      serviceUuid: 0xffe0,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();

    expect(printer.characteristic.writeValue).toHaveBeenCalledTimes(1);
    const feedText = String.fromCharCode(
      ...printer.characteristic.writeValue.mock.calls[0][0],
    );
    expect(feedText).toBe("\x1B@\n\n");

    await connectBluetoothPrinter({
      deviceId: "printer-feed-manual",
      deviceName: "AMIGOS412",
    });
    expect(printer.characteristic.writeValue).toHaveBeenCalledTimes(1);
  });

  test("autoConnectBluetoothPrinter automatically feeds paper once on auto-connect", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-feed-auto",
      name: "AMIGOS412",
      serviceUuid: 0xffe0,
    });
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    await connectBluetoothPrinter();
    await disconnectBluetoothPrinter();
    printer.characteristic.writeValue.mockClear();

    const result = await autoConnectBluetoothPrinter({
      selectedPrinter: "AMIGOS412",
      deviceId: "printer-feed-auto",
      serviceUuid: 0xffe0,
      autoConnect: true,
    });

    expect(result).toMatchObject({ connected: true, alreadyConnected: false });
    expect(printer.characteristic.writeValue).toHaveBeenCalledTimes(1);
    const feedText = String.fromCharCode(
      ...printer.characteristic.writeValue.mock.calls[0][0],
    );
    expect(feedText).toBe("\x1B@\n\n");
  });

  test("connectBluetoothPrinter remains connected even if initial paper feed write fails", async () => {
    const printer = createMockBluetoothDevice({
      id: "printer-feed-err",
      name: "AMIGOS412",
      serviceUuid: 0xffe0,
    });
    printer.characteristic.writeValue.mockRejectedValueOnce(
      new Error("Characteristic write rejected"),
    );
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printer),
      getDevices: jest.fn().mockResolvedValue([printer]),
    };

    const name = await connectBluetoothPrinter();
    expect(name).toBe("AMIGOS412");
    expect(getBluetoothPrinterState().connected).toBe(true);
  });
});
