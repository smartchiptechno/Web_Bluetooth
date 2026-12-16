import {
  AppConstants,
  clearLocalStorage,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "../localStorage";
import {
  BLUETOOTH_SPP_UUID,
  autoConnectSerialScale,
  connectSerialScale,
  disconnectSerialScale,
  formatScaleWeight,
  getSavedScaleCompatibility,
  getStoredSerialScaleConfig,
  getStoredSerialScaleSettings,
  isSerialScaleConnected,
  normalizeWeighingScaleSettings,
  pairBluetoothSerialScale,
  reconnectSavedSerialScale,
  setSerialScaleAccuracy,
  setSerialScaleAutoConnect,
  setSerialScaleSettings,
  toDbWeighingScaleSettings,
} from "../serialScale";

const originalTextDecoder = global.TextDecoder;

beforeAll(() => {
  if (!global.TextDecoder) {
    global.TextDecoder = class {
      decode() {
        return "";
      }
    };
  }
});

afterAll(() => {
  if (!originalTextDecoder) {
    delete global.TextDecoder;
  }
});

const createSerialPort = (usbVendorId, usbProductId) => {
  let finishRead;
  return {
    open: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
    getInfo: jest.fn(() => ({ usbVendorId, usbProductId })),
    readable: {
      getReader: jest.fn(() => ({
        read: jest.fn(
          () =>
            new Promise((resolve) => {
              finishRead = resolve;
            })
        ),
        cancel: jest.fn(async () => finishRead?.({ done: true })),
        releaseLock: jest.fn(),
      })),
    },
  };
};

describe("weighing scale auto-connect", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(async () => {
    await disconnectSerialScale();
    delete navigator.serial;
  });

  test("auto-connects the uniquely matched previously permitted scale", async () => {
    const port = createSerialPort(1234, 5678);
    setItemToLocalStorage(AppConstants.serialScale, {
      vendorId: 1234,
      productId: 5678,
      baudRate: 19200,
      autoConnect: true,
    });
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([port]),
    };

    await expect(autoConnectSerialScale(jest.fn(), jest.fn())).resolves.toEqual({
      connected: true,
      alreadyConnected: false,
      baudRate: 19200,
    });

    expect(port.open).toHaveBeenCalledWith({
      baudRate: 19200,
      dataBits: 8,
      stopBits: 1,
      parity: "none",
    });
    expect(navigator.serial.getPorts).toHaveBeenCalledTimes(1);
  });

  test("applies saved serial port settings when connecting manually", async () => {
    const port = createSerialPort(1234, 5678);
    setSerialScaleSettings({
      baudRate: 19200,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
    });
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(port),
      getPorts: jest.fn(),
    };

    await connectSerialScale();

    expect(port.open).toHaveBeenCalledWith({
      baudRate: 19200,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
    });
    expect(getStoredSerialScaleSettings()).toEqual({
      baudRate: 19200,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
    });
  });

  test("normalizes tare and accuracy options and rounds scale weight", () => {
    expect(normalizeWeighingScaleSettings().accuracyMl).toBe(100);
    expect(normalizeWeighingScaleSettings().tareCommand).toBe("T");
    expect(normalizeWeighingScaleSettings().autoTare).toBe(true);
    expect(normalizeWeighingScaleSettings({ tareCommand: "" }).tareCommand).toBe("");
    expect(
      normalizeWeighingScaleSettings({
        tareCommand: "T",
        accuracyMl: 100,
        autoTare: false,
      })
    ).toMatchObject({
      tareCommand: "T",
      accuracyMl: 100,
      autoTare: false,
    });
    expect(
      normalizeWeighingScaleSettings({
        baudRate: 9600,
        dataBits: 7,
        parityBit: "even",
        stopBit: 2,
        tareCommand: "Z",
        autoTare: false,
        accuracy: 10,
      })
    ).toEqual({
      baudRate: 9600,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
      tareCommand: "Z",
      autoTare: false,
      accuracyMl: 10,
      selectedScale: "",
      autoConnect: false,
    });
    expect(
      toDbWeighingScaleSettings(
        {
          baudRate: 9600,
          dataBits: 7,
          parity: "even",
          stopBits: 2,
          tareCommand: "Z",
          autoTare: false,
          accuracyMl: 10,
        },
        { autoConnect: true, selectedScale: "Scale-1" }
      )
    ).toEqual({
      baudRate: 9600,
      dataBits: 7,
      parityBit: "even",
      stopBit: 2,
      autoTare: false,
      tareCommand: "Z",
      accuracy: 10,
      autoConnect: true,
      selectedScale: "Scale-1",
    });
    expect(formatScaleWeight(1.26, 10)).toBe("1.26");
    expect(formatScaleWeight(1.26, 100)).toBe("1.20");
    expect(formatScaleWeight(12.36, 100)).toBe("12.30");
    setSerialScaleAccuracy(100);
    expect(formatScaleWeight(1.01)).toBe("1.00");
    setSerialScaleAccuracy(10);
    expect(formatScaleWeight(1.01)).toBe("1.01");
    setSerialScaleAccuracy(100);
  });

  test("does not auto-connect when disabled or when more than one port matches", async () => {
    const firstPort = createSerialPort(1234, 5678);
    const secondPort = createSerialPort(1234, 5678);
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([firstPort, secondPort]),
    };
    setItemToLocalStorage(AppConstants.serialScale, {
      vendorId: 1234,
      productId: 5678,
      baudRate: 9600,
      autoConnect: true,
    });

    await expect(autoConnectSerialScale(jest.fn(), jest.fn())).resolves.toBeNull();
    expect(firstPort.open).not.toHaveBeenCalled();
    expect(secondPort.open).not.toHaveBeenCalled();

    setSerialScaleAutoConnect(false);
    expect(getStoredSerialScaleConfig().autoConnect).toBe(false);
    await expect(autoConnectSerialScale(jest.fn(), jest.fn())).resolves.toBeNull();
    expect(navigator.serial.getPorts).toHaveBeenCalledTimes(1);
  });

  test("reconnects a saved scale even when auto-connect is off", async () => {
    const port = createSerialPort(1234, 5678);
    setItemToLocalStorage(AppConstants.serialScale, {
      vendorId: 1234,
      productId: 5678,
      baudRate: 19200,
      autoConnect: false,
    });
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([port]),
    };

    await expect(reconnectSavedSerialScale()).resolves.toMatchObject({
      connected: true,
      baudRate: 19200,
    });
    expect(port.open).toHaveBeenCalledWith(
      expect.objectContaining({ baudRate: 19200 })
    );
    expect(navigator.serial.requestPort).not.toHaveBeenCalled();
  });

  test("waits for logout disconnect to finish before reconnecting", async () => {
    const port = createSerialPort(1234, 5678);
    setItemToLocalStorage(AppConstants.serialScale, {
      vendorId: 1234,
      productId: 5678,
      baudRate: 9600,
      autoConnect: true,
    });
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([port]),
    };

    await reconnectSavedSerialScale();
    const disconnecting = disconnectSerialScale();
    const reconnecting = reconnectSavedSerialScale();

    await disconnecting;
    await expect(reconnecting).resolves.toMatchObject({ connected: true });
    expect(port.open).toHaveBeenCalledTimes(2);
  });

  test("preserves the scale auto-connect setting when clearing login storage", () => {
    setItemToLocalStorage(AppConstants.serialScale, {
      vendorId: 1234,
      productId: 5678,
      baudRate: 9600,
      autoConnect: true,
    });
    setSerialScaleSettings({
      baudRate: 19200,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
    });

    clearLocalStorage();

    expect(getItemFromLocalStorage(AppConstants.serialScale)).toMatchObject({
      vendorId: 1234,
      productId: 5678,
      autoConnect: true,
    });
    expect(getStoredSerialScaleSettings()).toEqual({
      baudRate: 19200,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
    });
  });

  test("pairs and auto-connects an HC-05 Bluetooth SPP scale via Web Serial", async () => {
    const btPort = createSerialPort(undefined, undefined);
    btPort.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));
    const usbPort = createSerialPort(1234, 5678);

    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btPort),
      getPorts: jest.fn().mockResolvedValue([usbPort, btPort]),
    };

    const paired = await pairBluetoothSerialScale({
      scaleName: "HC-05",
      baudRate: 9600,
      autoConnect: true,
    });

    expect(paired).toMatchObject({
      scaleName: "HC-05",
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    });
    expect(navigator.serial.requestPort).toHaveBeenCalledWith({
      allowedBluetoothServiceClassIds: [BLUETOOTH_SPP_UUID],
    });

    await expect(autoConnectSerialScale(jest.fn(), jest.fn())).resolves.toEqual({
      connected: true,
      alreadyConnected: false,
      baudRate: 9600,
    });
    expect(btPort.open).toHaveBeenCalledWith(
      expect.objectContaining({ baudRate: 9600 })
    );
    expect(usbPort.open).not.toHaveBeenCalled();
  });

  test("reconnectSavedSerialScale connects to permitted Bluetooth port without requestPort even if localStorage config was cleared", async () => {
    const btPort = createSerialPort(undefined, undefined);
    btPort.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));
    const usbPort = createSerialPort(1234, 5678);

    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([usbPort, btPort]),
    };

    await expect(
      reconnectSavedSerialScale(undefined, undefined, {
        serialSettings: { baudRate: 9600, dataBits: 8, parity: "none", stopBits: 1 },
        preferStoredPort: true,
      })
    ).resolves.toMatchObject({
      connected: true,
      baudRate: 9600,
    });

    expect(navigator.serial.requestPort).not.toHaveBeenCalled();
    expect(btPort.open).toHaveBeenCalledWith({
      baudRate: 9600,
      dataBits: 8,
      parity: "none",
      stopBits: 1,
    });
  });

  test("getSavedScaleCompatibility returns false when no scale selected or name mismatches paired Bluetooth scale", async () => {
    const btPort = createSerialPort(undefined, undefined);
    btPort.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btPort),
      getPorts: jest.fn().mockResolvedValue([btPort]),
    };

    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: true });

    await expect(getSavedScaleCompatibility("")).resolves.toEqual({
      compatible: false,
      reason: "no_scale_selected",
    });
    await expect(getSavedScaleCompatibility("HC-06")).resolves.toEqual({
      compatible: false,
      reason: "incompatible_name",
    });
    await expect(getSavedScaleCompatibility("hc-05")).resolves.toEqual({
      compatible: true,
      reason: "compatible",
    });
  });

  test("reports weighing scale not connected when paired scale gives no response or fails to open", async () => {
    let resolveLateOpen;
    const hangingPort = {
      open: jest.fn(
        () =>
          new Promise((resolve) => {
            resolveLateOpen = resolve;
          })
      ),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(hangingPort),
      getPorts: jest.fn().mockResolvedValue([hangingPort]),
    };

    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: true });

    await expect(
      autoConnectSerialScale(undefined, undefined, { timeoutMs: 25 })
    ).rejects.toThrow(/Weighing scale not connected/i);
    expect(isSerialScaleConnected()).toBe(false);

    // Late open resolution after timeout closes the port cleanly.
    resolveLateOpen();
    await Promise.resolve();
    await Promise.resolve();
    expect(hangingPort.close).toHaveBeenCalledTimes(1);

    const failingPort = createSerialPort(undefined, undefined);
    failingPort.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));
    failingPort.open = jest
      .fn()
      .mockRejectedValue(new Error("Failed to open serial port."));
    navigator.serial.getPorts.mockResolvedValue([failingPort]);

    await expect(reconnectSavedSerialScale()).rejects.toThrow(
      /Weighing scale not connected/i
    );
    expect(isSerialScaleConnected()).toBe(false);
  });

  test("saves COM port number instead of Bluetooth device name when available", async () => {
    const namedPort = {
      name: "Standard Serial over Bluetooth link (COM5)",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };
    const unnamedPort = {
      name: "WeighMate-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };
    navigator.serial = {
      requestPort: jest
        .fn()
        .mockResolvedValueOnce(namedPort)
        .mockResolvedValueOnce(unnamedPort),
      getPorts: jest.fn().mockResolvedValue([namedPort, unnamedPort]),
    };

    const firstPaired = await pairBluetoothSerialScale({ autoConnect: true });
    expect(firstPaired.scaleName).toBe("COM5");
    expect(firstPaired.comPort).toBe("COM5");
    expect(getStoredSerialScaleConfig().scaleName).toBe("COM5");

    const secondPaired = await pairBluetoothSerialScale({ autoConnect: true });
    expect(secondPaired.scaleName).toBe("COM Port 2");
    expect(secondPaired.scaleName).not.toBe("WeighMate-BT");
    expect(secondPaired.scaleName).not.toBe("HC-05");
  });

  test("excludes analyzer Bluetooth SPP port and connects scale port cleanly when both are paired", async () => {
    const analyzerPort = createSerialPort(undefined, undefined);
    analyzerPort.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));
    const scalePortCandidate = createSerialPort(undefined, undefined);
    scalePortCandidate.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));

    setItemToLocalStorage(AppConstants.serialAnalyzer, {
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      portIndex: 0,
      selectedAnalyzer: "EKO Ultra",
      baudRate: 9600,
    });
    setItemToLocalStorage(AppConstants.serialScale, {
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      portIndex: null,
      scaleName: "COM5",
      baudRate: 2400,
      autoConnect: true,
    });

    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([analyzerPort, scalePortCandidate]),
    };

    await expect(autoConnectSerialScale(jest.fn(), jest.fn())).resolves.toEqual({
      connected: true,
      alreadyConnected: false,
      baudRate: 2400,
    });
    expect(analyzerPort.open).not.toHaveBeenCalled();
    expect(scalePortCandidate.open).toHaveBeenCalledTimes(1);
    expect(getStoredSerialScaleConfig().portIndex).toBe(1);
  });

  test("connectSerialScale saves portIndex and recovers when port.open throws InvalidStateError", async () => {
    const alreadyOpenError = new Error("The port is already open.");
    alreadyOpenError.name = "InvalidStateError";
    const scalePortCandidate = createSerialPort(undefined, undefined);
    scalePortCandidate.getInfo = jest.fn(() => ({
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
    }));
    scalePortCandidate.open = jest
      .fn()
      .mockRejectedValueOnce(alreadyOpenError)
      .mockResolvedValueOnce(undefined);

    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(scalePortCandidate),
      getPorts: jest.fn().mockResolvedValue([scalePortCandidate]),
    };

    await expect(
      connectSerialScale(undefined, undefined, 9600, { scaleName: "Scale-BT" })
    ).resolves.toEqual({
      connected: true,
      alreadyConnected: false,
      baudRate: 9600,
    });
    expect(scalePortCandidate.close).toHaveBeenCalledTimes(1);
    expect(scalePortCandidate.open).toHaveBeenCalledTimes(2);
    expect(getStoredSerialScaleConfig()).toMatchObject({
      scaleName: "Scale-BT",
      portIndex: 0,
    });
  });
});
