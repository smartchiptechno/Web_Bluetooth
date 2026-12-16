import { AppConstants, clearLocalStorage, getItemFromLocalStorage } from "../localStorage";
import { BLUETOOTH_SPP_UUID } from "../serialScale";
import {
  ANALYZER_FRAME_LENGTH,
  connectSerialAnalyzer,
  disconnectSerialAnalyzer,
  extractAnalyzerFrames,
  isSerialAnalyzerConnected,
  pairBluetoothSerialAnalyzer,
  parseAnalyzerFrame,
  subscribeSerialAnalyzer,
} from "../serialAnalyzer";

const originalTextDecoder = global.TextDecoder;

beforeAll(() => {
  if (!global.TextDecoder) {
    global.TextDecoder = class {
      decode(value) {
        if (!value) return "";
        return String.fromCharCode(...value);
      }
    };
  }
});

afterAll(() => {
  if (!originalTextDecoder) {
    delete global.TextDecoder;
  }
});

describe("milk analyzer Bluetooth serial reader", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(async () => {
    await disconnectSerialAnalyzer();
    delete navigator.serial;
  });

  test("pairs, connects, extracts 31-char (...) frames across chunks, and preserves config across logout", async () => {
    let pushRead;
    let finishRead;
    let readStep = 0;
    const sampleFrame = "(04.208.50028.0000.00000000000)";
    expect(sampleFrame).toHaveLength(ANALYZER_FRAME_LENGTH);
    expect(parseAnalyzerFrame(sampleFrame)).toEqual({
      fat: "4.2",
      snf: "8.5",
      raw: sampleFrame,
    });
    expect(parseAnalyzerFrame("(04200850028.0000.000000000000)")).toEqual({
      fat: "4.2",
      snf: "8.5",
      raw: "(04200850028.0000.000000000000)",
    });

    const btAnalyzerPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readStep += 1;
            if (readStep <= 2) {
              return new Promise((resolve) => {
                pushRead = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushRead?.({ done: true });
            finishRead?.({ done: true });
          }),
          releaseLock: jest.fn(),
        })),
      },
    };

    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btAnalyzerPort),
      getPorts: jest.fn().mockResolvedValue([btAnalyzerPort]),
    };

    const paired = await pairBluetoothSerialAnalyzer({
      analyzerName: "EKO Ultra",
      baudRate: 9600,
      stopBits: 1.5,
    });
    expect(paired.analyzerName).toBe("EKO Ultra");

    const received = [];
    const unsubscribe = subscribeSerialAnalyzer((state) => {
      if (state.frame) received.push({ frame: state.frame, fat: state.fat, snf: state.snf });
    });

    await connectSerialAnalyzer(undefined, undefined, {
      serialSettings: {
        baudRate: 9600,
        dataBits: 8,
        parity: "none",
        stopBits: 1.5,
      },
    });

    expect(isSerialAnalyzerConnected()).toBe(true);
    expect(btAnalyzerPort.open).toHaveBeenCalledWith({
      baudRate: 9600,
      dataBits: 8,
      parity: "none",
      stopBits: 1,
    });

    const firstHalf = `noise(bad)${sampleFrame.slice(0, 12)}`;
    const secondHalf = sampleFrame.slice(12);
    pushRead({
      value: Uint8Array.from(Array.from(firstHalf, (c) => c.charCodeAt(0))),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(received).toEqual([]);

    pushRead({
      value: Uint8Array.from(Array.from(secondHalf, (c) => c.charCodeAt(0))),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(received).toEqual([{ frame: sampleFrame, fat: "4.2", snf: "8.5" }]);
    expect(extractAnalyzerFrames(`(short)${sampleFrame}(partial`)).toEqual({
      frames: [sampleFrame],
      remainder: "(partial",
    });

    clearLocalStorage();
    expect(getItemFromLocalStorage(AppConstants.serialAnalyzer)).toMatchObject({
      selectedAnalyzer: "EKO Ultra",
    });

    unsubscribe();
    await disconnectSerialAnalyzer();
    expect(isSerialAnalyzerConnected()).toBe(false);
  });

  test("throws Milk analyzer not connected when analyzer port gives no response", async () => {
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

    await pairBluetoothSerialAnalyzer({ analyzerName: "HC-05" });

    await expect(
      connectSerialAnalyzer(undefined, undefined, { timeoutMs: 25 })
    ).rejects.toThrow(/Milk analyzer not connected/i);
    expect(isSerialAnalyzerConnected()).toBe(false);

    resolveLateOpen();
    await Promise.resolve();
    await Promise.resolve();
    expect(hangingPort.close).toHaveBeenCalledTimes(1);
  });

  test("saves COM port number instead of Bluetooth device name when available", async () => {
    const namedPort = {
      name: "Standard Serial over Bluetooth link (COM6)",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };
    const unnamedPort = {
      name: "LactoScan-BT",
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
      getPorts: jest.fn().mockResolvedValue([namedPort]),
    };

    const firstPaired = await pairBluetoothSerialAnalyzer();
    expect(firstPaired.analyzerName).toBe("COM6");
    expect(firstPaired.comPort).toBe("COM6");
    expect(getItemFromLocalStorage(AppConstants.serialAnalyzer)).toMatchObject({
      selectedAnalyzer: "COM6",
    });

    const secondPaired = await pairBluetoothSerialAnalyzer();
    expect(secondPaired.analyzerName).toBe("COM Port");
    expect(secondPaired.analyzerName).not.toBe("LactoScan-BT");
    expect(secondPaired.analyzerName).not.toBe("HC-05");
  });
});
