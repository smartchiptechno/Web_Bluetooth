import {
  AppConstants,
  clearLocalStorage,
  setItemToLocalStorage,
} from "../localStorage";
import {
  autoConnectBluetoothScale,
  connectBluetoothScale,
  disconnectBluetoothScale,
  getBluetoothScaleState,
  getStoredBluetoothScales,
  pairBluetoothScale,
  sendBluetoothScaleCommand,
  subscribeBluetoothScale,
} from "../bluetoothScale";

const originalTextDecoder = global.TextDecoder;
const originalTextEncoder = global.TextEncoder;

beforeAll(() => {
  if (!global.TextDecoder) {
    global.TextDecoder = class {
      decode(bytes) {
        return String.fromCharCode(...bytes);
      }
    };
  }
  if (!global.TextEncoder) {
    global.TextEncoder = class {
      encode(text) {
        return Uint8Array.from(
          Array.from(String(text)).map((char) => char.charCodeAt(0))
        );
      }
    };
  }
});

afterAll(() => {
  if (!originalTextDecoder) delete global.TextDecoder;
  if (!originalTextEncoder) delete global.TextEncoder;
});

const createMockScaleDevice = ({
  id = "scale-1",
  name = "SmartScale-BLE",
  serviceUuid = 0xffe0,
} = {}) => {
  let connected = false;
  const deviceListeners = new Map();
  const charListeners = new Map();

  const notifyChar = {
    uuid: "0000ffe1-0000-1000-8000-00805f9b34fb",
    properties: { notify: true, write: true, writeWithoutResponse: false },
    startNotifications: jest.fn().mockResolvedValue(undefined),
    stopNotifications: jest.fn().mockResolvedValue(undefined),
    writeValue: jest.fn().mockResolvedValue(undefined),
    addEventListener: jest.fn((event, handler) => {
      if (!charListeners.has(event)) charListeners.set(event, new Set());
      charListeners.get(event).add(handler);
    }),
    emitWeightText(text) {
      const bytes = new TextEncoder().encode(text);
      const dataView = new DataView(bytes.buffer);
      charListeners.get("characteristicvaluechanged")?.forEach((handler) =>
        handler({ target: { uuid: notifyChar.uuid, value: dataView } })
      );
    },
  };

  const gattServer = {
    getPrimaryService: jest.fn(async (uuid) => {
      if (uuid !== serviceUuid) throw new Error("Service not found");
      return {
        getCharacteristics: jest.fn().mockResolvedValue([notifyChar]),
      };
    }),
  };

  return {
    id,
    name,
    notifyChar,
    gatt: {
      get connected() {
        return connected;
      },
      connect: jest.fn(async () => {
        connected = true;
        return gattServer;
      }),
      disconnect: jest.fn(async () => {
        connected = false;
      }),
    },
    addEventListener: jest.fn((event, handler) => {
      if (!deviceListeners.has(event)) deviceListeners.set(event, new Set());
      deviceListeners.get(event).add(handler);
    }),
    removeEventListener: jest.fn((event, handler) => {
      deviceListeners.get(event)?.delete(handler);
    }),
  };
};

describe("Bluetooth weighing scale pairing and auto-connect", () => {
  beforeEach(async () => {
    localStorage.clear();
    jest.clearAllMocks();
    await disconnectBluetoothScale();
    localStorage.clear();
  });

  afterEach(async () => {
    await disconnectBluetoothScale();
    delete navigator.bluetooth;
  });

  test("pairBluetoothScale stores scale and streams weight + tare command", async () => {
    const scale = createMockScaleDevice();
    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(scale),
      getDevices: jest.fn().mockResolvedValue([scale]),
    };

    const weights = [];
    const unsubscribe = subscribeBluetoothScale((state) => {
      if (state.weight !== undefined) weights.push(state.weight);
    });

    const paired = await pairBluetoothScale();
    expect(paired).toMatchObject({
      id: "scale-1",
      name: "SmartScale-BLE",
      gattConnected: true,
    });
    expect(getStoredBluetoothScales()).toHaveLength(1);
    expect(getBluetoothScaleState().connected).toBe(true);

    scale.notifyChar.emitWeightText("12.34 kg\r\n");
    expect(weights).toContain("12.30");

    await sendBluetoothScaleCommand("T");
    expect(scale.notifyChar.writeValue).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  test("clearLocalStorage preserves paired Bluetooth scales across logout", () => {
    setItemToLocalStorage(AppConstants.accessToken, "abc");
    setItemToLocalStorage(AppConstants.bluetoothScale, [
      { id: "scale-1", name: "SmartScale-BLE", autoConnect: true },
    ]);

    clearLocalStorage();

    expect(getStoredBluetoothScales()).toHaveLength(1);
    expect(getStoredBluetoothScales()[0].name).toBe("SmartScale-BLE");
  });

  test("autoConnectBluetoothScale reconnects preferred scale without requestDevice", async () => {
    const scale = createMockScaleDevice();
    setItemToLocalStorage(AppConstants.bluetoothScale, [
      {
        id: "scale-1",
        rawName: "SmartScale-BLE",
        name: "SmartScale-BLE",
        serviceUuid: 0xffe0,
        autoConnect: true,
        lastConnectedAt: new Date().toISOString(),
      },
    ]);

    jest.resetModules();
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([scale]),
    };

    const freshBtScale = require("../bluetoothScale");
    const result = await freshBtScale.autoConnectBluetoothScale({
      preferredScaleName: "SmartScale-BLE",
      autoConnectEnabled: true,
    });

    expect(result).toMatchObject({
      connected: true,
      name: "SmartScale-BLE",
      id: "scale-1",
    });
    expect(navigator.bluetooth.requestDevice).not.toHaveBeenCalled();

    await freshBtScale.disconnectBluetoothScale();
  });

  test("connectBluetoothScale uses getDevices for saved scale before picker", async () => {
    const scale = createMockScaleDevice();
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([scale]),
    };

    const name = await connectBluetoothScale({
      deviceId: "scale-1",
      deviceName: "SmartScale-BLE",
      serviceUuid: 0xffe0,
    });

    expect(name).toBe("SmartScale-BLE");
    expect(navigator.bluetooth.requestDevice).not.toHaveBeenCalled();
  });
});
