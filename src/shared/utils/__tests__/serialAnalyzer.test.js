import {
  AppConstants,
  clearLocalStorage,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "../localStorage";
import { BLUETOOTH_SPP_UUID } from "../serialScale";
import {
  ANALYZER_FRAME_LENGTH,
  EKO_ULTRA_FRAME_LENGTH,
  autoConnectSerialAnalyzer,
  connectSerialAnalyzer,
  disconnectSerialAnalyzer,
  extractAnalyzerFrames,
  extractEkoUltraFrames,
  extractKsheeraFrames,
  extractLactoFrames,
  formatAnalyzerModelName,
  isEkoUltraAnalyzer,
  isKsheeraAnalyzer,
  isLactoAnalyzer,
  isSerialAnalyzerConnected,
  isUltraProAnalyzer,
  pairBluetoothSerialAnalyzer,
  parseAnalyzerFrame,
  parseEkoUltraFrame,
  parseEkoUltraMetric,
  parseKsheeraFrame,
  parseLactoFrame,
  parseUltraProFrame,
  setSerialAnalyzerType,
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
            if (readStep <= 3) {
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

  test("saves Bluetooth device name when available and falls back cleanly", async () => {
    const namedPort = {
      name: "LactoScan-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };
    const unnamedPort = {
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
    expect(firstPaired.analyzerName).toBe("LactoScan-BT");
    expect(firstPaired.deviceName).toBe("LactoScan-BT");
    expect(getItemFromLocalStorage(AppConstants.serialAnalyzer)).toMatchObject({
      selectedAnalyzer: "LactoScan-BT",
    });

    const secondPaired = await pairBluetoothSerialAnalyzer();
    expect(secondPaired.analyzerName).toBe("Bluetooth Analyzer");
  });

  test("autoConnectSerialAnalyzer retries transient NetworkError after reload and connects cleanly", async () => {
    const netError = new Error("Failed to open serial port.");
    netError.name = "NetworkError";

    let finishRead;
    const analyzerPort = {
      name: "Standard Serial over Bluetooth link (COM6)",
      open: jest
        .fn()
        .mockRejectedValueOnce(netError)
        .mockResolvedValueOnce(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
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

    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(analyzerPort),
      getPorts: jest.fn().mockResolvedValue([analyzerPort]),
    };

    await pairBluetoothSerialAnalyzer({ autoConnect: true });
    analyzerPort.open.mockClear();
    analyzerPort.open
      .mockRejectedValueOnce(netError)
      .mockResolvedValueOnce(undefined);

    let reloadedModule;
    jest.isolateModules(() => {
      reloadedModule = require("../serialAnalyzer");
    });

    const result = await reloadedModule.autoConnectSerialAnalyzer(
      undefined,
      undefined,
      { autoConnect: true, selectedAnalyzer: "COM6" }
    );

    expect(result).toMatchObject({ connected: true, alreadyConnected: false });
    expect(analyzerPort.open).toHaveBeenCalledTimes(2);

    await reloadedModule.disconnectSerialAnalyzer();
  });

  test("autoConnectSerialAnalyzer selects matching Bluetooth device name when multiple SPP ports exist after reload", async () => {
    let finishRead;
    const unrelatedSppPort = {
      name: "Other-BT-Device",
      open: jest.fn().mockRejectedValue(new Error("Port offline")),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };
    const analyzerPort = {
      name: "LactoScan-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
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

    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(analyzerPort),
      getPorts: jest.fn().mockResolvedValue([analyzerPort]),
    };

    await pairBluetoothSerialAnalyzer({ autoConnect: true });

    // Simulate reload where an extra SPP port appears ahead of the analyzer port.
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([unrelatedSppPort, analyzerPort]),
    };

    let reloadedModule;
    jest.isolateModules(() => {
      reloadedModule = require("../serialAnalyzer");
    });

    const result = await reloadedModule.autoConnectSerialAnalyzer(
      undefined,
      undefined,
      { autoConnect: true, selectedAnalyzer: "LactoScan-BT" }
    );

    expect(result).toMatchObject({ connected: true, alreadyConnected: false });
    expect(analyzerPort.open).toHaveBeenCalledTimes(1);
    expect(unrelatedSppPort.open).not.toHaveBeenCalled();

    await reloadedModule.disconnectSerialAnalyzer();
    expect(autoConnectSerialAnalyzer).toBeDefined();
  });

  test("parses 25-byte EKO Ultra hex frames when EKO Ultra analyzer is selected", async () => {
    expect(isEkoUltraAnalyzer("U")).toBe(true);
    expect(isEkoUltraAnalyzer("EKO Ultra")).toBe(true);
    expect(isEkoUltraAnalyzer("L")).toBe(false);
    expect(parseEkoUltraMetric(0x06, 0x23)).toBe("06.2");
    expect(parseEkoUltraMetric(0x07, 0x89)).toBe("07.8");
    expect(parseEkoUltraMetric(0xff, 0x23)).toBeNull();

    const ekoPacket = new Uint8Array(EKO_ULTRA_FRAME_LENGTH);
    ekoPacket.set([0x06, 0x23, 0x07, 0x89, 0x28, 0x45, 0x05, 0x10], 0);
    expect(parseEkoUltraFrame(ekoPacket)).toMatchObject({
      fat: "06.2",
      snf: "07.8",
      clr: "28.4",
      water: "05.1",
    });
    expect(extractEkoUltraFrames(ekoPacket.slice(0, 10))).toMatchObject({
      frames: [],
      remainder: ekoPacket.slice(0, 10),
    });

    let pushRead;
    let finishRead;
    let readStep = 0;
    const ekoPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: BLUETOOTH_SPP_UUID })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readStep += 1;
            if (readStep <= 3) {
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
      requestPort: jest.fn().mockResolvedValue(ekoPort),
      getPorts: jest.fn().mockResolvedValue([ekoPort]),
    };

    const received = [];
    const bursts = [];
    const unsubscribe = subscribeSerialAnalyzer((state) => {
      if (state.burstHex) {
        bursts.push({ byteCount: state.byteCount, burstHex: state.burstHex });
      }
      if (state.frame) {
        received.push({
          fat: state.fat,
          snf: state.snf,
          clr: state.clr,
          water: state.water,
        });
      }
    });

    await connectSerialAnalyzer(undefined, undefined, {
      analyzerType: "U",
      forcePicker: true,
    });

    // Simulate a stray 4-byte noise fragment followed by an inter-burst gap (>250ms)
    pushRead({ value: Uint8Array.from([0xaa, 0xbb, 0xcc, 0xdd]), done: false });
    await new Promise((r) => setTimeout(r, 270));
    expect(received).toEqual([]);
    expect(bursts[bursts.length - 1].byteCount).toBe(4);

    // Fresh 25-byte EKO Ultra reading split in two chunks (<250ms apart) must start at byte 0
    pushRead({ value: ekoPacket.slice(0, 11), done: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(received).toEqual([]);
    expect(bursts[bursts.length - 1].byteCount).toBe(11);

    pushRead({ value: ekoPacket.slice(11), done: false });
    await new Promise((r) => setTimeout(r, 10));

    expect(received).toEqual([
      { fat: "06.2", snf: "07.8", clr: "28.4", water: "05.1" },
    ]);
    expect(bursts[bursts.length - 1]).toMatchObject({ byteCount: 25 });

    setSerialAnalyzerType("");
    unsubscribe();
    await disconnectSerialAnalyzer();
  });

  test("parses 31-byte Ultra Pro frames into FAT, SNF, CLR, and WATER when Ultra Pro is selected", async () => {
    expect(isUltraProAnalyzer("P")).toBe(true);
    expect(isUltraProAnalyzer("Ultra Pro")).toBe(true);
    expect(isUltraProAnalyzer("L")).toBe(false);

    const ultraFrame = "(06230789123408951111111111111)";
    expect(ultraFrame).toHaveLength(ANALYZER_FRAME_LENGTH);
    expect(parseUltraProFrame(ultraFrame)).toEqual({
      fat: "06.2",
      snf: "07.8",
      clr: "12.34",
      water: "08.95",
      raw: ultraFrame,
    });
    expect(parseAnalyzerFrame(ultraFrame, "P")).toEqual({
      fat: "06.2",
      snf: "07.8",
      clr: "12.34",
      water: "08.95",
      raw: ultraFrame,
    });
  });

  test("parses variable-length Lacto #...\\r\\n frames across chunks when Lacto is selected", async () => {
    expect(isLactoAnalyzer("L")).toBe(true);
    expect(isLactoAnalyzer("Lacto Scan")).toBe(true);
    expect(isLactoAnalyzer("P")).toBe(false);

    const lactoLine = "#06.23 07.89 26.57 12.34 56.78 90.12 34.56 08.95 ";
    expect(parseLactoFrame(`${lactoLine}\r\n`)).toEqual({
      fat: "06.2",
      snf: "07.8",
      clr: "26.57",
      water: "08.95",
      raw: lactoLine,
    });
    expect(extractLactoFrames(`${lactoLine}\r\n#04.10 08.20`)).toEqual({
      frames: [lactoLine],
      remainder: "#04.10 08.20",
    });

    let pushRead;
    let finishRead;
    let readStep = 0;
    const lactoPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: BLUETOOTH_SPP_UUID })),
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
      requestPort: jest.fn().mockResolvedValue(lactoPort),
      getPorts: jest.fn().mockResolvedValue([lactoPort]),
    };

    const received = [];
    const unsubscribe = subscribeSerialAnalyzer((state) => {
      if (state.frame) {
        received.push({
          fat: state.fat,
          snf: state.snf,
          clr: state.clr,
          water: state.water,
        });
      }
    });

    await connectSerialAnalyzer(undefined, undefined, {
      analyzerType: "L",
      forcePicker: true,
    });

    const fullPayload = `${lactoLine}\r\n`;
    pushRead({
      value: Uint8Array.from(Array.from(fullPayload.slice(0, 20), (c) => c.charCodeAt(0))),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(received).toEqual([]);

    pushRead({
      value: Uint8Array.from(Array.from(fullPayload.slice(20), (c) => c.charCodeAt(0))),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(received).toEqual([
      { fat: "06.2", snf: "07.8", clr: "26.57", water: "08.95" },
    ]);

    setSerialAnalyzerType("");
    unsubscribe();
    await disconnectSerialAnalyzer();
  });

  test("parses Ksheera $...\\r\\n frames extracting F, S, C, W (case-sensitive S vs s)", async () => {
    expect(isKsheeraAnalyzer("K")).toBe(true);
    expect(isKsheeraAnalyzer("Ksheera")).toBe(true);
    expect(isKsheeraAnalyzer("L")).toBe(false);
    expect(formatAnalyzerModelName("U")).toBe("EKO Ultra");
    expect(formatAnalyzerModelName("P")).toBe("Ultra Pro");
    expect(formatAnalyzerModelName("L")).toBe("Lacto Scan");
    expect(formatAnalyzerModelName("K")).toBe("Ksheera");

    const ksheeraLine =
      "$4.12!A!COW!F06.23!S07.89!C26.57!P06.23!L26.57!s08.95!W08.95!T01.23!";
    expect(parseKsheeraFrame(`${ksheeraLine}\r\n`)).toEqual({
      fat: "06.2",
      snf: "07.8",
      clr: "26.57",
      water: "08.95",
      raw: ksheeraLine,
    });
    expect(extractKsheeraFrames(`${ksheeraLine}\r\n$4.10!`)).toEqual({
      frames: [ksheeraLine],
      remainder: "$4.10!",
    });

    let pushRead;
    let finishRead;
    let readStep = 0;
    const ksheeraPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: BLUETOOTH_SPP_UUID })),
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
      requestPort: jest.fn().mockResolvedValue(ksheeraPort),
      getPorts: jest.fn().mockResolvedValue([ksheeraPort]),
    };

    const received = [];
    const unsubscribe = subscribeSerialAnalyzer((state) => {
      if (state.frame) {
        received.push({
          fat: state.fat,
          snf: state.snf,
          clr: state.clr,
          water: state.water,
        });
      }
    });

    await connectSerialAnalyzer(undefined, undefined, {
      analyzerType: "K",
      forcePicker: true,
    });

    const fullPayload = `${ksheeraLine}\r\n`;
    pushRead({
      value: Uint8Array.from(Array.from(fullPayload.slice(0, 22), (c) => c.charCodeAt(0))),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(received).toEqual([]);

    pushRead({
      value: Uint8Array.from(Array.from(fullPayload.slice(22), (c) => c.charCodeAt(0))),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(received).toEqual([
      { fat: "06.2", snf: "07.8", clr: "26.57", water: "08.95" },
    ]);

    setSerialAnalyzerType("");
    unsubscribe();
    await disconnectSerialAnalyzer();
  });

  test("parseEkoUltraFrame rejects ASCII weighing scale byte streams", () => {
    const asciiSpaceWeight = Uint8Array.from(
      Array.from("  00.50\r\n  00.50\r\n  00.50", (ch) => ch.charCodeAt(0)),
    );
    const asciiDigitsOnly = Uint8Array.from(
      Array.from("0050005000500050005000500", (ch) => ch.charCodeAt(0)),
    );
    expect(asciiSpaceWeight).toHaveLength(EKO_ULTRA_FRAME_LENGTH);
    expect(asciiDigitsOnly).toHaveLength(EKO_ULTRA_FRAME_LENGTH);
    expect(parseEkoUltraFrame(asciiSpaceWeight)).toBeNull();
    expect(parseEkoUltraFrame(asciiDigitsOnly)).toBeNull();

    const validEko = new Uint8Array(EKO_ULTRA_FRAME_LENGTH);
    validEko[0] = 0x06;
    validEko[1] = 0x23;
    validEko[2] = 0x07;
    validEko[3] = 0x89;
    validEko[4] = 0x26;
    validEko[5] = 0x57;
    validEko[6] = 0x08;
    validEko[7] = 0x95;
    expect(parseEkoUltraFrame(validEko)).toMatchObject({
      fat: "06.2",
      snf: "07.8",
      clr: "26.5",
      water: "08.9",
    });
  });

  test("autoConnectSerialAnalyzer never falls back to a weighing scale SPP port", async () => {
    const scaleSppPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      })),
    };

    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([scaleSppPort]),
    };

    // Case 1: Only DB scale name is known (localStorage.serialScale empty) and analyzer was never paired.
    await expect(
      autoConnectSerialAnalyzer(undefined, undefined, {
        autoConnect: true,
        selectedAnalyzer: "EKO-BT",
        selectedScale: "Scale-BT",
      }),
    ).resolves.toBeNull();
    expect(scaleSppPort.open).not.toHaveBeenCalled();

    // Case 2: Generic SPP analyzer config exists without a distinct portIndex while scale is paired at index 0.
    setItemToLocalStorage(AppConstants.serialScale, {
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      scaleName: "Scale-BT",
      portIndex: 0,
      vendorId: null,
      productId: null,
      autoConnect: false,
    });
    setItemToLocalStorage(AppConstants.serialAnalyzer, {
      bluetoothServiceClassId: BLUETOOTH_SPP_UUID,
      selectedAnalyzer: "EKO-BT",
      vendorId: null,
      productId: null,
      autoConnect: true,
    });

    await expect(
      autoConnectSerialAnalyzer(undefined, undefined, {
        autoConnect: true,
        selectedAnalyzer: "EKO-BT",
        selectedScale: "Scale-BT",
      }),
    ).resolves.toBeNull();
    expect(scaleSppPort.open).not.toHaveBeenCalled();
  });
});
