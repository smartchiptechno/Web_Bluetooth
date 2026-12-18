import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SettingsPage from "../SettingsPage";
import CollectionPage from "../../../../Transactions/Collection";
import {
  getStoredSerialScaleSettings,
  setSerialScaleSettings,
} from "../../../../../shared/utils/serialScale";

const mockEditDevice = jest.fn();
const mockRefetch = jest.fn();
const mockSuccessToast = jest.fn();
const mockErrorToast = jest.fn();
const mockNavigate = jest.fn();
const mockPdfSave = jest.fn();
const mockPdfText = jest.fn();
const mockAutoTable = jest.fn((doc) => {
  doc.lastAutoTable = { finalY: 120 };
});

jest.mock("jspdf", () => {
  return function MockJsPDF() {
    return {
      setFontSize: jest.fn(),
      setFont: jest.fn(),
      text: (...args) => mockPdfText(...args),
      save: (...args) => mockPdfSave(...args),
    };
  };
});

jest.mock("jspdf-autotable", () => (...args) => mockAutoTable(...args));

let mockDeviceData = null;
let mockLocationState = {};

jest.mock(
  "react-router-dom",
  () => ({
    useLocation: () => ({ state: mockLocationState }),
    useNavigate: () => mockNavigate,
  }),
  { virtual: true }
);

jest.mock("react-redux", () => ({
  useSelector: (selector) =>
    selector({
      userInfoSlice: {
        userInfo: {
          role: "DEVICE",
          deviceid: "0010001",
          dairyCode: "001",
          dairyName: "Test Dairy",
        },
      },
    }),
}));

let mockUserType = "device";
let mockDairyDevices = [];
let mockShiftRecords = [];

jest.mock("../../../../../shared/hooks/userTypeHook", () => ({
  UserTypeHook: () => mockUserType,
}));

jest.mock("../../../../../shared/utils/appToaster", () => ({
  successToast: (...args) => mockSuccessToast(...args),
  errorToast: (...args) => mockErrorToast(...args),
}));

jest.mock("../../../../device/store/deviceEndPoint", () => ({
  useGetDeviceByCodeQuery: () => ({ data: mockDairyDevices, isLoading: false }),
  useGetDeviceByIdQuery: (_id, options = {}) => ({
    data: options?.skip ? undefined : mockDeviceData,
    isLoading: false,
    isError: false,
    refetch: mockRefetch,
  }),
  useEditDeviceMutation: () => [
    (arg) => ({
      unwrap: () => mockEditDevice(arg),
    }),
    { isLoading: false },
  ],
}));

jest.mock("../../../../Transactions/recordApiSlice", () => ({
  useAddRecordMutation: () => [jest.fn()],
  useUpdateRecordMutation: () => [jest.fn()],
  useGetRecordsByDateShiftQuery: () => ({
    data: mockShiftRecords,
    isSuccess: true,
    isFetching: false,
  }),
}));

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

describe("Weighing scale settings DB persistence", () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    mockLocationState = {};
    mockUserType = "device";
    mockDairyDevices = [];
    mockShiftRecords = [];
    setSerialScaleSettings({
      baudRate: 2400,
      dataBits: 8,
      parity: "none",
      stopBits: 1,
    });

    mockDeviceData = {
      deviceid: "0010001",
      serverSettings: {
        serverControl: "Y",
        weightMode: "1",
        fatMode: "0",
        analyzer: "U",
        useCowSnf: "Y",
        useBufSnf: "Y",
        highFatAccept: "Y",
        lowFatAccept: "Y",
        dpuMemberList: "Y",
        dpuRateTables: "Y",
        dpuCollectionModeControl: "Y",
        autoTransfer: "Y",
        autoShiftClose: "N",
        mixedMilk: "N",
        machineLock: "N",
        commissionType: "N",
        normalCommission: "00.00",
        specialCommission: Array(9).fill("00.00"),
        clrBasedTable: "N",
      },
      weighingScaleSettings: {
        baudRate: 2400,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 100,
        selectedScale: "",
        autoConnect: false,
      },
      members: [{ CODE: 1, MEMBERNAME: "Farmer One", MILKTYPE: "C" }],
    };
  });

  afterEach(async () => {
    const {
      disconnectSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    const {
      disconnectSerialAnalyzer,
      setSerialAnalyzerType,
    } = require("../../../../../shared/utils/serialAnalyzer");
    const {
      disconnectBluetoothPrinter,
    } = require("../../../../../shared/utils/bluetoothPrinter");
    setSerialAnalyzerType("");
    await disconnectSerialScale();
    await disconnectSerialAnalyzer();
    await disconnectBluetoothPrinter();
    delete navigator.serial;
    delete navigator.bluetooth;
  });

  test("SettingsPage saves updated weighing scale settings to DB and syncs local serial settings", async () => {
    mockEditDevice.mockResolvedValueOnce({
      device: {
        ...mockDeviceData,
        weighingScaleSettings: {
          baudRate: 9600,
          dataBits: 7,
          parityBit: "even",
          stopBit: 2,
          tareCommand: "Z",
          autoTare: false,
          accuracy: 10,
          selectedScale: "",
          autoConnect: false,
        },
      },
    });

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole("tab", { name: /Weighing Scale/i }));
    fireEvent.change(screen.getByLabelText(/Baud Rate/i), {
      target: { value: "9600" },
    });
    fireEvent.change(screen.getByLabelText(/Data Bits/i), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText(/Parity Bit/i), {
      target: { value: "even" },
    });
    fireEvent.change(screen.getByLabelText(/Stop Bits/i), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText(/Single-character tare command/i), {
      target: { value: "Z" },
    });
    fireEvent.change(screen.getByLabelText(/Accuracy/i), {
      target: { value: "10" },
    });
    fireEvent.click(screen.getByLabelText(/Auto Tare/i));

    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() => expect(mockEditDevice).toHaveBeenCalledTimes(1));

    expect(mockEditDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "0010001",
        weighingScaleSettings: {
          baudRate: 9600,
          dataBits: 7,
          parityBit: "even",
          stopBit: 2,
          tareCommand: "Z",
          autoTare: false,
          accuracy: 10,
          selectedScale: "",
          autoConnect: false,
        },
      })
    );

    expect(getStoredSerialScaleSettings()).toEqual({
      baudRate: 9600,
      dataBits: 7,
      parity: "even",
      stopBits: 2,
    });
    expect(mockSuccessToast).toHaveBeenCalledWith("Settings saved successfully!");
  });

  test("SettingsPage warns when backend ignores weighingScaleSettings in response", async () => {
    mockEditDevice.mockResolvedValueOnce({
      device: {
        deviceid: "0010001",
        serverSettings: mockDeviceData.serverSettings,
      },
    });

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole("tab", { name: /Weighing Scale/i }));
    fireEvent.change(screen.getByLabelText(/Baud Rate/i), {
      target: { value: "9600" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() =>
      expect(mockErrorToast).toHaveBeenCalledWith(
        "Device settings saved, but the backend did not persist weighing scale settings."
      )
    );
  });

  test("SettingsPage warns when backend drops parityBit, stopBit, or accuracy", async () => {
    mockEditDevice.mockResolvedValueOnce({
      device: {
        deviceid: "0010001",
        serverSettings: mockDeviceData.serverSettings,
        weighingScaleSettings: {
          baudRate: 9600,
          dataBits: 7,
          tareCommand: "Z",
          autoTare: false,
          selectedScale: "",
          autoConnect: false,
        },
      },
    });

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole("tab", { name: /Weighing Scale/i }));
    fireEvent.change(screen.getByLabelText(/Baud Rate/i), {
      target: { value: "9600" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() =>
      expect(mockErrorToast).toHaveBeenCalledWith(
        "Backend did not save weighing scale fields: parityBit, stopBit, accuracy"
      )
    );
  });

  test("SettingsPage pairs Bluetooth weighing scale using Bluetooth device name, toggles autoConnect, and saves to DB", async () => {
    const btSerialPort = {
      name: "WeighMate-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };

    mockEditDevice.mockResolvedValueOnce({
      device: {
        ...mockDeviceData,
        weighingScaleSettings: {
          ...mockDeviceData.weighingScaleSettings,
          selectedScale: "WeighMate-BT",
          autoConnect: true,
        },
      },
    });

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole("tab", { name: /Weighing Scale/i }));
    fireEvent.click(screen.getByRole("button", { name: /Pair Bluetooth/i }));

    await waitFor(() =>
      expect(navigator.serial.requestPort).toHaveBeenCalledWith({
        allowedBluetoothServiceClassIds: [
          "00001101-0000-1000-8000-00805f9b34fb",
        ],
      })
    );

    await waitFor(() =>
      expect(screen.getByLabelText(/Weighing Scale Selection/i).value).toBe(
        "WeighMate-BT"
      )
    );

    const autoConnectSwitch = document.getElementById(
      "scale-settings-auto-connect-switch"
    );
    fireEvent.click(autoConnectSwitch);
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() => expect(mockEditDevice).toHaveBeenCalledTimes(1));

    expect(mockEditDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "0010001",
        weighingScaleSettings: expect.objectContaining({
          selectedScale: "WeighMate-BT",
          autoConnect: true,
        }),
      })
    );

    delete navigator.serial;
  });

  test("CollectionPage hides weighing scale settings summary bar while preserving DB scale sync", async () => {
    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 7,
        parityBit: "even",
        stopBit: 2,
        tareCommand: "Z",
        autoTare: false,
        accuracy: 10,
        selectedScale: "HC-05",
        autoConnect: true,
      },
    };

    render(<CollectionPage />);

    expect(
      await screen.findByText(/Hardware Connections/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Weighing Scale Settings:/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^Baud:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Auto Tare:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Auto Connect:/i)).not.toBeInTheDocument();
  });

  test("CollectionPage removes tare input, baud select, and weighing scale settings summary section", async () => {
    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: undefined,
    };
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([]),
    };

    render(<CollectionPage />);

    expect(
      await screen.findByText(/Hardware Connections/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Weighing Scale Settings:/i)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No weighing scale settings saved in DB for this device\./i)
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Weighing scale baud rate/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Single-letter tare command/i)).not.toBeInTheDocument();

    delete navigator.serial;
  });

  test("CollectionPage loads DB weighingScaleSettings from getDeviceById when dairy list omits them", async () => {
    mockUserType = "dairy";
    mockDairyDevices = [
      {
        deviceid: "0010001",
        members: [{ CODE: 1, MEMBERNAME: "Farmer One", MILKTYPE: "C" }],
        serverSettings: mockDeviceData.serverSettings,
      },
    ];
    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 19200,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 10,
        selectedScale: "HC-05",
        autoConnect: false,
      },
    };
    const {
      pairBluetoothSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    const btSerialPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };
    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: false });

    render(<CollectionPage />);

    const deviceSelect = screen
      .getAllByRole("combobox")
      .find((el) => el.querySelector('option[value="0010001"]'));
    fireEvent.change(deviceSelect, { target: { value: "0010001" } });

    expect(
      await screen.findByText(/Auto-connect is off\. Please connect HC-05\./i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Weighing Scale Settings:/i)
    ).not.toBeInTheDocument();

    delete navigator.serial;
  });

  test("CollectionPage auto-connects compatible paired scale when autoConnect is true and asks to connect when false", async () => {
    let finishRead;
    const btSerialPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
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
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };

    const {
      pairBluetoothSerialScale,
      disconnectSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: true });
    navigator.serial.requestPort.mockClear();

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 10,
        selectedScale: "HC-05",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await waitFor(() =>
      expect(btSerialPort.open).toHaveBeenCalledWith({
        baudRate: 9600,
        dataBits: 8,
        parity: "none",
        stopBits: 1,
      })
    );
    expect(navigator.serial.requestPort).not.toHaveBeenCalled();
    expect(
      await screen.findByRole("button", { name: /Disconnect Scale \(HC-05\)/i })
    ).toBeInTheDocument();

    unmount();
    await disconnectSerialScale();
    btSerialPort.open.mockClear();

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        ...mockDeviceData.weighingScaleSettings,
        autoConnect: false,
      },
    };

    render(<CollectionPage />);

    await waitFor(() =>
      expect(
        screen.getByText(/Auto-connect is off\. Please connect HC-05\./i)
      ).toBeInTheDocument()
    );
    expect(btSerialPort.open).not.toHaveBeenCalled();

    delete navigator.serial;
  });

  test("CollectionPage Connect Weighing Scale button connects directly without showing Bluetooth picker when autoConnect is enabled", async () => {
    let finishRead;
    const btSerialPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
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
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };

    const {
      pairBluetoothSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: true });
    navigator.serial.requestPort.mockClear();

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 10,
        selectedScale: "HC-05",
        autoConnect: true,
      },
    };

    render(<CollectionPage />);

    const disconnectBtn = await screen.findByRole("button", {
      name: /Disconnect Scale \(HC-05\)/i,
    });
    fireEvent.click(disconnectBtn);

    const connectBtns = await screen.findAllByRole("button", {
      name: /^Connect Weighing Scale$/i,
    });
    expect(connectBtns).toHaveLength(1);
    fireEvent.click(connectBtns[0]);

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Disconnect Scale \(HC-05\)/i })
      ).toBeInTheDocument()
    );
    expect(navigator.serial.requestPort).not.toHaveBeenCalled();

    delete navigator.serial;
  });

  test("CollectionPage asks to select from list when selectedScale is missing or incompatible with paired Bluetooth device", async () => {
    const btSerialPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };

    const {
      pairBluetoothSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: true });
    navigator.serial.requestPort.mockClear();

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 10,
        selectedScale: "HC-06",
        autoConnect: true,
      },
    };

    render(<CollectionPage />);

    expect(
      await screen.findByText(
        /Saved scale "HC-06" is not paired with Bluetooth\. Please pair your weighing scale first\./i
      )
    ).toBeInTheDocument();
    expect(btSerialPort.open).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Retry Scale/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Connect Weighing Scale$/i })
    ).toBeInTheDocument();
    expect(mockErrorToast).toHaveBeenCalledWith(
      'Saved scale "HC-06" is not paired with Bluetooth. Please pair your weighing scale first.'
    );
    expect(mockNavigate).not.toHaveBeenCalled();

    delete navigator.serial;
  });

  test("CollectionPage shows pairing message instead of auto-redirecting when no scale is saved, and SettingsPage returns to Collection after pairing and saving", async () => {
    const btSerialPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([]),
    };

    const { unmount } = render(<CollectionPage />);

    await waitFor(() =>
      expect(mockErrorToast).toHaveBeenCalledWith(
        "No weighing scale saved. Please pair a weighing scale first."
      )
    );
    expect(mockNavigate).not.toHaveBeenCalled();

    unmount();
    mockNavigate.mockClear();

    mockLocationState = {
      activeTab: "weighing-scale",
      returnTo: "/collection",
      selectedDeviceId: "0010001",
      reason: "no_scale_selected",
      savedScaleName: "",
    };
    mockEditDevice.mockResolvedValueOnce({
      device: {
        ...mockDeviceData,
        weighingScaleSettings: {
          ...mockDeviceData.weighingScaleSettings,
          selectedScale: "Bluetooth Scale",
          autoConnect: true,
        },
      },
    });

    render(<SettingsPage />);

    expect(
      await screen.findByText(
        /No weighing scale is saved in DB\. Pair your Bluetooth weighing scale and click Save Settings to continue to Collection\./i
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Pair Bluetooth/i }));
    await waitFor(() =>
      expect(screen.getByLabelText(/Weighing Scale Selection/i).value).toBe(
        "Bluetooth Scale"
      )
    );

    fireEvent.click(
      document.getElementById("scale-settings-auto-connect-switch")
    );
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith("/collection", {
        state: {
          selectedDeviceId: "0010001",
          fromScaleSetup: true,
        },
      })
    );
  });

  test("SettingsPage Bluetooth Printer submenu pairs, selects saved printer, toggles autoConnect, and saves", async () => {
    const mockCharacteristic = {
      properties: { write: true, writeWithoutResponse: false },
      writeValue: jest.fn().mockResolvedValue(undefined),
    };
    const createMockPrinter = (id, name) => ({
      id,
      name,
      gatt: {
        connected: false,
        connect: jest.fn(async function connect() {
          this.connected = true;
          return {
            getPrimaryService: jest.fn().mockResolvedValue({
              getCharacteristics: jest
                .fn()
                .mockResolvedValue([mockCharacteristic]),
            }),
          };
        }),
        disconnect: jest.fn(async function disconnect() {
          this.connected = false;
        }),
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    });

    const printerOne = createMockPrinter("printer-1", "MPT-II");
    const printerTwo = createMockPrinter("printer-2", "RPP02N");
    localStorage.setItem(
      "bluetoothDevices",
      JSON.stringify([
        {
          id: "printer-1",
          rawName: "MPT-II",
          name: "MPT-II",
          serviceUuid: 0xffe0,
          autoConnect: true,
          lastConnectedAt: "2026-12-12T05:00:00.000Z",
        },
      ])
    );

    navigator.bluetooth = {
      requestDevice: jest.fn().mockResolvedValue(printerTwo),
      getDevices: jest.fn().mockResolvedValue([printerOne, printerTwo]),
    };

    mockEditDevice.mockResolvedValueOnce({
      device: {
        ...mockDeviceData,
        bluetoothPrinterSettings: {
          selectedPrinter: "MPT-II",
          deviceId: "printer-1",
          serviceUuid: 0xffe0,
          autoConnect: false,
        },
      },
    });

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole("tab", { name: /Bluetooth Printer/i }));
    const printerInput = screen.getByLabelText(/Bluetooth Printer Selection/i);
    expect(printerInput).toHaveAttribute("readonly");
    expect(
      screen.queryByRole("button", { name: /Pair Windows BT Printer/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/Windows Bluetooth Printer Name/i)
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Pair Printer/i }));

    await waitFor(() =>
      expect(navigator.bluetooth.requestDevice).toHaveBeenCalledTimes(1)
    );
    await waitFor(() => expect(printerInput.value).toBe("RPP02N"));

    fireEvent.click(screen.getByRole("button", { name: /^Select MPT-II$/i }));
    expect(printerInput.value).toBe("MPT-II");
    fireEvent.click(
      document.getElementById("printer-settings-auto-connect-switch")
    );
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() => expect(mockEditDevice).toHaveBeenCalledTimes(1));
    expect(mockEditDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "0010001",
        bluetoothPrinterSettings: {
          selectedPrinter: "MPT-II",
          deviceId: "printer-1",
          serviceUuid: 0xffe0,
          autoConnect: false,
        },
      })
    );

    const {
      getStoredBluetoothDevices,
    } = require("../../../../../shared/utils/bluetoothPrinter");
    const stored = getStoredBluetoothDevices();
    expect(stored[0]).toMatchObject({
      id: "printer-1",
      name: "MPT-II",
      autoConnect: false,
    });
  });

  test("CollectionPage does not render Auto: On/Off or Forget (X) buttons for printers or scales", async () => {
    localStorage.setItem(
      "bluetoothDevices",
      JSON.stringify([
        {
          id: "printer-1",
          rawName: "MPT-II",
          name: "MPT-II",
          serviceUuid: 0xffe0,
          autoConnect: true,
          lastConnectedAt: "2026-12-12T05:00:00.000Z",
        },
      ])
    );
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([]),
    };
    const btSerialPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };

    const {
      pairBluetoothSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: false });

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 10,
        selectedScale: "HC-05",
        autoConnect: false,
      },
    };

    render(<CollectionPage />);

    expect(
      await screen.findByRole("button", { name: /Reconnect MPT-II/i })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /^Connect HC-05$/i }).length
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Auto:/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Forget MPT-II/i })).not.toBeInTheDocument();
    expect(screen.queryByText("×")).not.toBeInTheDocument();
  });

  test("CollectionPage asks to connect saved printer when autoConnect is disabled", async () => {
    const mockCharacteristic = {
      properties: { write: true, writeWithoutResponse: false },
      writeValue: jest.fn().mockResolvedValue(undefined),
    };
    const mockPrinter = {
      id: "printer-1",
      name: "MPT-II",
      gatt: {
        connected: false,
        connect: jest.fn(async function connect() {
          this.connected = true;
          return {
            getPrimaryService: jest.fn().mockResolvedValue({
              getCharacteristics: jest
                .fn()
                .mockResolvedValue([mockCharacteristic]),
            }),
          };
        }),
        disconnect: jest.fn(async function disconnect() {
          this.connected = false;
        }),
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };

    localStorage.setItem(
      "bluetoothDevices",
      JSON.stringify([
        {
          id: "printer-1",
          rawName: "MPT-II",
          name: "MPT-II",
          serviceUuid: 0xffe0,
          autoConnect: false,
          lastConnectedAt: "2026-12-12T05:00:00.000Z",
        },
      ])
    );

    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([mockPrinter]),
    };

    render(<CollectionPage />);

    expect(
      await screen.findByText(/Auto-connect is off\. Please connect MPT-II\./i)
    ).toBeInTheDocument();
    expect(mockPrinter.gatt.connect).not.toHaveBeenCalled();

    const connectPrinterBtn = screen.getByRole("button", {
      name: /^Connect MPT-II$/i,
    });
    fireEvent.click(connectPrinterBtn);

    await waitFor(() =>
      expect(screen.getByText(/MPT-II \(Connected\)/i)).toBeInTheDocument()
    );
    expect(mockPrinter.gatt.connect).toHaveBeenCalledTimes(1);
    expect(navigator.bluetooth.requestDevice).not.toHaveBeenCalled();
  });

  test("CollectionPage auto-connects paired Bluetooth printer on load when autoConnect is enabled", async () => {
    const mockCharacteristic = {
      properties: { write: true, writeWithoutResponse: false },
      writeValue: jest.fn().mockResolvedValue(undefined),
    };
    const mockPrinter = {
      id: "printer-auto-1",
      name: "MPT-II",
      gatt: {
        connected: false,
        connect: jest.fn(async function connect() {
          this.connected = true;
          return {
            getPrimaryService: jest.fn().mockResolvedValue({
              getCharacteristics: jest
                .fn()
                .mockResolvedValue([mockCharacteristic]),
            }),
          };
        }),
        disconnect: jest.fn(async function disconnect() {
          this.connected = false;
        }),
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };

    localStorage.setItem(
      "bluetoothDevices",
      JSON.stringify([
        {
          id: "printer-auto-1",
          rawName: "MPT-II",
          name: "MPT-II",
          serviceUuid: 0xffe0,
          autoConnect: true,
          lastConnectedAt: "2026-12-16T05:00:00.000Z",
        },
      ])
    );

    mockDeviceData = {
      ...mockDeviceData,
      bluetoothPrinterSettings: {
        selectedPrinter: "MPT-II",
        deviceId: "printer-auto-1",
        serviceUuid: 0xffe0,
        autoConnect: true,
      },
    };

    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([mockPrinter]),
    };

    render(<CollectionPage />);

    await screen.findByRole("button", { name: /Disconnect \(MPT-II\)/i });
    expect(mockPrinter.gatt.connect).toHaveBeenCalledTimes(1);
    expect(navigator.bluetooth.requestDevice).not.toHaveBeenCalled();
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "MPT-II connected automatically."
    );
  });

  test("CollectionPage displays separate Cow and Buf samples, Avg FAT, and Avg SNF in Detailed Shift Data", async () => {
    mockShiftRecords = [
      {
        _id: "rec-1",
        CODE: 1,
        MILKTYPE: "C",
        FAT: 4.0,
        SNF: 8.5,
        CLR: 28,
        QTY: 10,
        RATE: 35,
        INCENTIVEAMOUNT: 5,
        RECORDTYPE: "A",
      },
      {
        _id: "rec-2",
        CODE: 2,
        MILKTYPE: "B",
        FAT: 7.0,
        SNF: 9.1,
        CLR: 30,
        QTY: 20,
        RATE: 50,
        INCENTIVEAMOUNT: 10,
        RECORDTYPE: "A",
      },
    ];

    render(<CollectionPage />);

    expect(
      await screen.findByText(/Detailed Shift Data/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/^Samples:/i)).toHaveTextContent("Samples: 2");
    expect(screen.getByText(/^Total Qty:/i)).toHaveTextContent("Total Qty: 30.00 L");
    expect(screen.getByText(/^Total Amount:/i)).toHaveTextContent(
      "Total Amount: Rs. 1365.00"
    );
    expect(screen.getByText(/^Cow Samples:/i)).toHaveTextContent("Cow Samples: 1");
    expect(screen.getByText(/^Cow Avg FAT:/i)).toHaveTextContent("Cow Avg FAT: 4.0 %");
    expect(screen.getByText(/^Cow Avg SNF:/i)).toHaveTextContent("Cow Avg SNF: 8.5 %");
    expect(screen.getByText(/^Cow Qty:/i)).toHaveTextContent("Cow Qty: 10.00 L");
    expect(screen.getByText(/^Cow Total Amount:/i)).toHaveTextContent(
      "Cow Total Amount: Rs. 355.00"
    );
    expect(screen.getByText(/^Buf Samples:/i)).toHaveTextContent("Buf Samples: 1");
    expect(screen.getByText(/^Buf Avg FAT:/i)).toHaveTextContent("Buf Avg FAT: 7.0 %");
    expect(screen.getByText(/^Buf Avg SNF:/i)).toHaveTextContent("Buf Avg SNF: 9.1 %");
    expect(screen.getByText(/^Buf Qty:/i)).toHaveTextContent("Buf Qty: 20.00 L");
    expect(screen.getByText(/^Buf Total Amount:/i)).toHaveTextContent(
      "Buf Total Amount: Rs. 1010.00"
    );
  });

  test("CollectionPage shows weighing scale not connected message when paired scale is unavailable on connect", async () => {
    const btSerialPort = {
      open: jest.fn().mockRejectedValue(new Error("Failed to open serial port.")),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(btSerialPort),
      getPorts: jest.fn().mockResolvedValue([btSerialPort]),
    };

    const {
      pairBluetoothSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    await pairBluetoothSerialScale({ scaleName: "HC-05", autoConnect: true });

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 10,
        selectedScale: "HC-05",
        autoConnect: true,
      },
    };

    render(<CollectionPage />);

    expect(
      await screen.findByText(/Weighing scale not connected/i)
    ).toBeInTheDocument();
    expect(mockErrorToast).toHaveBeenCalledWith(
      expect.stringMatching(/Weighing scale not connected/i)
    );
    expect(
      screen.getByRole("button", { name: /Retry Scale/i })
    ).toBeInTheDocument();

    mockErrorToast.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Retry Scale/i }));

    await waitFor(() =>
      expect(mockErrorToast).toHaveBeenCalledWith(
        expect.stringMatching(/Weighing scale not connected/i)
      )
    );

    delete navigator.serial;
  });

  test("CollectionPage records table indicates FAT and Quantity modes for collected records", async () => {
    mockShiftRecords = [
      {
        _id: "rec-mode-1",
        CODE: 1,
        MILKTYPE: "C",
        FAT: 4.2,
        SNF: 8.5,
        CLR: 28,
        QTY: 10.5,
        RATE: 35,
        INCENTIVEAMOUNT: 5,
        RECORDTYPE: "A",
        ANALYZERMODE: "AUTO",
        WEIGHTMODE: "MANUAL",
      },
      {
        _id: "rec-mode-2",
        CODE: 2,
        MILKTYPE: "B",
        FAT: 7.0,
        SNF: 9.1,
        CLR: 30,
        QTY: 20.0,
        RATE: 50,
        INCENTIVEAMOUNT: 10,
        RECORDTYPE: "A",
        ANALYZERMODE: "MANUAL",
        WEIGHTMODE: "AUTO",
      },
    ];

    render(<CollectionPage />);

    expect(
      await screen.findByText(/Detailed Shift Data/i)
    ).toBeInTheDocument();

    expect(screen.getByLabelText("FAT Mode: AUTO")).toHaveTextContent("AUTO");
    expect(screen.getByLabelText("Qty Mode: MANUAL")).toHaveTextContent("MANUAL");
    expect(screen.getByLabelText("FAT Mode: MANUAL")).toHaveTextContent("MANUAL");
    expect(screen.getByLabelText("Qty Mode: AUTO")).toHaveTextContent("AUTO");

    mockPdfSave.mockClear();
    mockAutoTable.mockClear();
    fireEvent.click(
      screen.getByRole("button", { name: /Print Shift Records PDF/i })
    );

    expect(mockAutoTable).toHaveBeenCalledTimes(2);
    expect(mockAutoTable.mock.calls[0][1].body).toEqual([
      [
        1,
        "0001",
        "C",
        "4.2",
        "AUTO",
        "8.5",
        28,
        "10.50",
        "MANUAL",
        "35.00",
        "367.50",
        "5.00",
        "372.50",
      ],
      [
        2,
        "0002",
        "B",
        "7.0",
        "MANUAL",
        "9.1",
        30,
        "20.00",
        "AUTO",
        "50.00",
        "1000.00",
        "10.00",
        "1010.00",
      ],
    ]);
    expect(mockPdfSave).toHaveBeenCalledWith(
      expect.stringMatching(/^Shift_Records_0010001_.*\.pdf$/)
    );
  });

  test("CollectionPage quantity label reflects serverSettings weightMode regardless of scale connection", async () => {
    mockDeviceData = {
      ...mockDeviceData,
      members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "C" }],
      fatCowTable: [{ FAT: 4.2, RATE: 35 }],
      serverSettings: {
        ...mockDeviceData.serverSettings,
        useCowSnf: "N",
        weightMode: "1",
      },
    };
    mockShiftRecords = [
      {
        _id: "rec-qty-label-1",
        CODE: 1,
        MILKTYPE: "C",
        FAT: 4.2,
        SNF: 8.5,
        CLR: 28,
        QTY: 10.5,
        RATE: 35,
        INCENTIVEAMOUNT: 5,
        RECORDTYPE: "A",
        ANALYZERMODE: "MANUAL",
        WEIGHTMODE: "MANUAL",
      },
    ];

    const { unmount } = render(<CollectionPage />);
    const editButtons = await screen.findAllByRole("button", { name: /^Edit$/i });
    fireEvent.click(editButtons[0]);

    expect(await screen.findByText("QTY (AUTO)")).toBeInTheDocument();
    unmount();

    mockDeviceData = {
      ...mockDeviceData,
      serverSettings: {
        ...mockDeviceData.serverSettings,
        weightMode: "0",
      },
    };

    render(<CollectionPage />);
    const manualEditButtons = await screen.findAllByRole("button", {
      name: /^Edit$/i,
    });
    fireEvent.click(manualEditButtons[0]);

    expect(await screen.findByText("QTY (MANUAL)")).toBeInTheDocument();
  });

  test("SettingsPage Milk Analyzer Bluetooth reads live serial data into the received data text box", async () => {
    let pushChunk;
    let finishRead;
    let readCall = 0;
    const analyzerPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readCall += 1;
            if (readCall <= 2) {
              return new Promise((resolve) => {
                pushChunk = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushChunk?.({ done: true });
            finishRead?.({ done: true });
          }),
          releaseLock: jest.fn(),
        })),
      },
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(analyzerPort),
      getPorts: jest.fn().mockResolvedValue([analyzerPort]),
    };
    const origDecoder = global.TextDecoder;
    global.TextDecoder = class {
      decode(value) {
        return value ? String.fromCharCode(...value) : "";
      }
    };

    mockDeviceData = {
      ...mockDeviceData,
      serverSettings: {
        ...mockDeviceData.serverSettings,
        analyzer: "L",
      },
    };

    render(<SettingsPage />);

    fireEvent.click(
      screen.getByRole("tab", { name: /Milk Analyzer Bluetooth/i })
    );
    fireEvent.click(screen.getByRole("button", { name: /Pair Analyzer/i }));
    await waitFor(() =>
      expect(navigator.serial.requestPort).toHaveBeenCalledTimes(1)
    );

    fireEvent.click(screen.getByRole("button", { name: /Connect & Read/i }));
    await screen.findByRole("button", { name: /Disconnect Analyzer/i });

    const sampleFrame = "(04.208.50028.0000.00000000000)";
    pushChunk({
      value: Uint8Array.from(
        Array.from(sampleFrame, (c) => c.charCodeAt(0))
      ),
      done: false,
    });

    const dataBox = screen.getByLabelText(/Analyzer Received Data/i);
    await waitFor(() => expect(dataBox.value).toBe(sampleFrame));
    expect(
      await screen.findByText(/Parsed -> FAT: 4\.2% \| SNF: 8\.5%/i)
    ).toBeInTheDocument();

    const secondFrame = "(05.109.00029.0000.00000000000)";
    pushChunk({
      value: Uint8Array.from(
        Array.from(secondFrame, (c) => c.charCodeAt(0))
      ),
      done: false,
    });
    await waitFor(() => expect(dataBox.value).toBe(secondFrame));

    fireEvent.click(screen.getByRole("button", { name: /^Clear$/i }));
    expect(dataBox.value).toBe("");

    fireEvent.click(
      screen.getByRole("button", { name: /Disconnect Analyzer/i })
    );
    await screen.findByRole("button", { name: /Connect & Read/i });

    if (origDecoder) global.TextDecoder = origDecoder;
    else delete global.TextDecoder;
    delete navigator.serial;
  });

  test("SettingsPage pairs analyzer Bluetooth device name and saves it with analyzer settings to DB", async () => {
    const analyzerPort = {
      name: "LactoScan-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(analyzerPort),
      getPorts: jest.fn().mockResolvedValue([analyzerPort]),
    };

    mockEditDevice.mockResolvedValueOnce({
      device: {
        ...mockDeviceData,
        analyzerSettings: {
          baudRate: 19200,
          dataBits: 8,
          parityBit: "none",
          stopBit: 1,
          selectedAnalyzer: "LactoScan-BT",
          autoConnect: true,
        },
      },
    });

    render(<SettingsPage />);

    fireEvent.click(
      screen.getByRole("tab", { name: /Milk Analyzer Bluetooth/i })
    );

    const analyzerInput = screen.getByLabelText(/Milk Analyzer Selection/i);
    fireEvent.click(screen.getByRole("button", { name: /Pair Analyzer/i }));

    await waitFor(() =>
      expect(analyzerInput.value).toBe("LactoScan-BT")
    );

    fireEvent.click(
      screen.getByRole("checkbox", { name: /Milk Analyzer Auto Connect/i })
    );
    fireEvent.change(screen.getByLabelText(/Serial Speed \(Baud\)/i), {
      target: { value: "19200" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save Settings/i }));

    await waitFor(() => expect(mockEditDevice).toHaveBeenCalledTimes(1));
    expect(mockEditDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "0010001",
        analyzerSettings: expect.objectContaining({
          baudRate: 19200,
          dataBits: 8,
          parityBit: "none",
          stopBit: 1,
          selectedAnalyzer: "LactoScan-BT",
          autoConnect: true,
        }),
      })
    );

    delete navigator.serial;
  });

  test("CollectionPage auto-connects paired Bluetooth analyzer on load when autoConnect is enabled", async () => {
    let finishRead;
    const analyzerPort = {
      name: "LactoScan-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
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

    const {
      pairBluetoothSerialAnalyzer,
      disconnectSerialAnalyzer,
    } = require("../../../../../shared/utils/serialAnalyzer");

    await pairBluetoothSerialAnalyzer({ autoConnect: true });

    mockDeviceData = {
      ...mockDeviceData,
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "LactoScan-BT",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", {
      name: /Disconnect Analyzer \(LactoScan-BT\)/i,
    });
    expect(navigator.serial.requestPort).toHaveBeenCalledTimes(1);
    expect(analyzerPort.open).toHaveBeenCalledTimes(1);
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "LactoScan-BT connected automatically."
    );

    unmount();
    await disconnectSerialAnalyzer();
    delete navigator.serial;
  });

  test("CollectionPage automatically connects both paired Bluetooth analyzer and weighing scale when autoConnect is enabled", async () => {
    let finishScaleRead;
    let finishAnalyzerRead;
    const scalePortCandidate = {
      name: "Scale-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(
            () =>
              new Promise((resolve) => {
                finishScaleRead = resolve;
              })
          ),
          cancel: jest.fn(async () => finishScaleRead?.({ done: true })),
          releaseLock: jest.fn(),
        })),
      },
    };
    const analyzerPortCandidate = {
      name: "Analyzer-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(
            () =>
              new Promise((resolve) => {
                finishAnalyzerRead = resolve;
              })
          ),
          cancel: jest.fn(async () => finishAnalyzerRead?.({ done: true })),
          releaseLock: jest.fn(),
        })),
      },
    };

    navigator.serial = {
      requestPort: jest
        .fn()
        .mockResolvedValueOnce(scalePortCandidate)
        .mockResolvedValueOnce(analyzerPortCandidate),
      getPorts: jest
        .fn()
        .mockResolvedValue([scalePortCandidate, analyzerPortCandidate]),
    };

    const {
      pairBluetoothSerialScale,
      disconnectSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    const {
      pairBluetoothSerialAnalyzer,
      disconnectSerialAnalyzer,
    } = require("../../../../../shared/utils/serialAnalyzer");

    await pairBluetoothSerialScale({ autoConnect: true });
    await pairBluetoothSerialAnalyzer({ autoConnect: true });

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 2400,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 100,
        selectedScale: "Scale-BT",
        autoConnect: true,
      },
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "Analyzer-BT",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole(
      "button",
      {
        name: /Disconnect Scale \(Scale-BT\)/i,
      },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      {
        name: /Disconnect Analyzer \(Analyzer-BT\)/i,
      },
      { timeout: 3000 }
    );

    expect(scalePortCandidate.open).toHaveBeenCalledTimes(1);
    expect(analyzerPortCandidate.open).toHaveBeenCalledTimes(1);
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "Scale-BT connected automatically."
    );
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "Analyzer-BT connected automatically."
    );
    expect(mockErrorToast).not.toHaveBeenCalled();

    unmount();
    await disconnectSerialScale();
    await disconnectSerialAnalyzer();
    delete navigator.serial;
  });

  test("CollectionPage automatically connects Bluetooth printer alongside scale and analyzer when all autoConnect flags are enabled", async () => {
    let finishScaleRead;
    let finishAnalyzerRead;
    const scalePortCandidate = {
      name: "Scale-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(
            () =>
              new Promise((resolve) => {
                finishScaleRead = resolve;
              })
          ),
          cancel: jest.fn(async () => finishScaleRead?.({ done: true })),
          releaseLock: jest.fn(),
        })),
      },
    };
    const analyzerPortCandidate = {
      name: "Analyzer-BT",
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(
            () =>
              new Promise((resolve) => {
                finishAnalyzerRead = resolve;
              })
          ),
          cancel: jest.fn(async () => finishAnalyzerRead?.({ done: true })),
          releaseLock: jest.fn(),
        })),
      },
    };
    const mockCharacteristic = {
      properties: { write: true, writeWithoutResponse: false },
      writeValue: jest.fn().mockResolvedValue(undefined),
    };
    const mockPrinter = {
      id: "printer-all-3",
      name: "MPT-II",
      gatt: {
        connected: false,
        connect: jest.fn(async function connect() {
          this.connected = true;
          return {
            getPrimaryService: jest.fn().mockResolvedValue({
              getCharacteristics: jest
                .fn()
                .mockResolvedValue([mockCharacteristic]),
            }),
          };
        }),
        disconnect: jest.fn(async function disconnect() {
          this.connected = false;
        }),
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };

    navigator.serial = {
      requestPort: jest
        .fn()
        .mockResolvedValueOnce(scalePortCandidate)
        .mockResolvedValueOnce(analyzerPortCandidate),
      getPorts: jest
        .fn()
        .mockResolvedValue([scalePortCandidate, analyzerPortCandidate]),
    };
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([mockPrinter]),
    };

    const {
      pairBluetoothSerialScale,
      disconnectSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    const {
      pairBluetoothSerialAnalyzer,
      disconnectSerialAnalyzer,
    } = require("../../../../../shared/utils/serialAnalyzer");

    await pairBluetoothSerialScale({ autoConnect: true });
    await pairBluetoothSerialAnalyzer({ autoConnect: true });

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 2400,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 100,
        selectedScale: "Scale-BT",
        autoConnect: true,
      },
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "Analyzer-BT",
        autoConnect: true,
      },
      bluetoothPrinterSettings: {
        selectedPrinter: "MPT-II",
        deviceId: "printer-all-3",
        serviceUuid: 0xffe0,
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole(
      "button",
      { name: /Disconnect \(MPT-II\)/i },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      { name: /Disconnect Scale \(Scale-BT\)/i },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      { name: /Disconnect Analyzer \(Analyzer-BT\)/i },
      { timeout: 3000 }
    );

    expect(mockPrinter.gatt.connect).toHaveBeenCalledTimes(1);
    expect(scalePortCandidate.open).toHaveBeenCalledTimes(1);
    expect(analyzerPortCandidate.open).toHaveBeenCalledTimes(1);
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "MPT-II connected automatically."
    );
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "Scale-BT connected automatically."
    );
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "Analyzer-BT connected automatically."
    );
    expect(mockErrorToast).not.toHaveBeenCalled();

    const { disconnectBluetoothPrinter } = require("../../../../../shared/utils/bluetoothPrinter");

    unmount();
    await disconnectSerialScale();
    await disconnectSerialAnalyzer();
    await disconnectBluetoothPrinter();
    delete navigator.serial;
    delete navigator.bluetooth;
  });

  test("CollectionPage serializes simultaneous Bluetooth auto-connects so analyzer and printer wait for prior device handshake to finish", async () => {
    let finishScaleRead;
    let finishAnalyzerRead;
    let resolveScaleOpen;
    let resolveAnalyzerOpen;
    const callTimeline = [];

    const scalePortCandidate = {
      name: "Scale-BT",
      open: jest.fn(
        () =>
          new Promise((resolve) => {
            callTimeline.push("scale:open");
            resolveScaleOpen = resolve;
          })
      ),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(
            () =>
              new Promise((resolve) => {
                finishScaleRead = resolve;
              })
          ),
          cancel: jest.fn(async () => finishScaleRead?.({ done: true })),
          releaseLock: jest.fn(),
        })),
      },
    };
    const analyzerPortCandidate = {
      name: "Analyzer-BT",
      open: jest.fn(
        () =>
          new Promise((resolve) => {
            callTimeline.push("analyzer:open");
            resolveAnalyzerOpen = resolve;
          })
      ),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(
            () =>
              new Promise((resolve) => {
                finishAnalyzerRead = resolve;
              })
          ),
          cancel: jest.fn(async () => finishAnalyzerRead?.({ done: true })),
          releaseLock: jest.fn(),
        })),
      },
    };
    const mockCharacteristic = {
      properties: { write: true, writeWithoutResponse: false },
      writeValue: jest.fn().mockResolvedValue(undefined),
    };
    const mockPrinter = {
      id: "printer-seq-3",
      name: "AMIGOS412",
      gatt: {
        connected: false,
        connect: jest.fn(async function connect() {
          callTimeline.push("printer:connect");
          this.connected = true;
          return {
            getPrimaryService: jest.fn().mockResolvedValue({
              getCharacteristics: jest
                .fn()
                .mockResolvedValue([mockCharacteristic]),
            }),
          };
        }),
        disconnect: jest.fn(async function disconnect() {
          this.connected = false;
        }),
      },
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };

    navigator.serial = {
      requestPort: jest
        .fn()
        .mockResolvedValueOnce(scalePortCandidate)
        .mockResolvedValueOnce(analyzerPortCandidate),
      getPorts: jest
        .fn()
        .mockResolvedValue([scalePortCandidate, analyzerPortCandidate]),
    };
    navigator.bluetooth = {
      requestDevice: jest.fn(),
      getDevices: jest.fn().mockResolvedValue([mockPrinter]),
    };

    const {
      pairBluetoothSerialScale,
      disconnectSerialScale,
    } = require("../../../../../shared/utils/serialScale");
    const {
      pairBluetoothSerialAnalyzer,
      disconnectSerialAnalyzer,
    } = require("../../../../../shared/utils/serialAnalyzer");
    const {
      disconnectBluetoothPrinter,
    } = require("../../../../../shared/utils/bluetoothPrinter");

    await pairBluetoothSerialScale({ autoConnect: true });
    await pairBluetoothSerialAnalyzer({ autoConnect: true });

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {
        baudRate: 2400,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        tareCommand: "T",
        autoTare: true,
        accuracy: 100,
        selectedScale: "Scale-BT",
        autoConnect: true,
      },
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "Analyzer-BT",
        autoConnect: true,
      },
      bluetoothPrinterSettings: {
        selectedPrinter: "AMIGOS412",
        deviceId: "printer-seq-3",
        serviceUuid: 0xffe0,
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    // Step 1: Scale opens first; Analyzer and Printer must still wait.
    await waitFor(() => expect(scalePortCandidate.open).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(analyzerPortCandidate.open).not.toHaveBeenCalled();
    expect(mockPrinter.gatt.connect).not.toHaveBeenCalled();

    // Step 2: Finish Scale open -> Analyzer opens next; Printer still waits.
    resolveScaleOpen();
    await waitFor(
      () => expect(analyzerPortCandidate.open).toHaveBeenCalledTimes(1),
      { timeout: 3000 }
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(mockPrinter.gatt.connect).not.toHaveBeenCalled();

    // Step 3: Finish Analyzer open -> Printer connects last.
    resolveAnalyzerOpen();
    await screen.findByRole(
      "button",
      { name: /Disconnect \(AMIGOS412\)/i },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      { name: /Disconnect Scale \(Scale-BT\)/i },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      { name: /Disconnect Analyzer \(Analyzer-BT\)/i },
      { timeout: 3000 }
    );

    expect(callTimeline).toEqual([
      "scale:open",
      "analyzer:open",
      "printer:connect",
    ]);
    expect(mockErrorToast).not.toHaveBeenCalled();

    unmount();
    await disconnectSerialScale();
    await disconnectSerialAnalyzer();
    await disconnectBluetoothPrinter();
    delete navigator.serial;
    delete navigator.bluetooth;
  });

  test("CollectionPage parses 31-char (...) analyzer frame into FAT and SNF in AUTO mode", async () => {
    let pushChunk;
    let finishRead;
    let readCall = 0;
    const analyzerPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readCall += 1;
            if (readCall <= 2) {
              return new Promise((resolve) => {
                pushChunk = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushChunk?.({ done: true });
            finishRead?.({ done: true });
          }),
          releaseLock: jest.fn(),
        })),
      },
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(analyzerPort),
      getPorts: jest.fn().mockResolvedValue([analyzerPort]),
    };
    const origDecoder = global.TextDecoder;
    global.TextDecoder = class {
      decode(value) {
        return value ? String.fromCharCode(...value) : "";
      }
    };

    mockDeviceData = {
      ...mockDeviceData,
      members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "C" }],
      snfCowTable: { "4.2": [{ "8.5": 35.5 }] },
      serverSettings: {
        ...mockDeviceData.serverSettings,
        fatMode: "1",
        analyzer: "L",
        useCowSnf: "Y",
      },
      milkAnalyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "EKO Ultra",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", { name: /Disconnect Analyzer/i });

    const codeInput = document.querySelector('input[name="code"]');
    fireEvent.change(codeInput, { target: { name: "code", value: "1" } });
    fireEvent.blur(codeInput);

    const fatInput = await waitFor(() => {
      const el = document.querySelector('input[name="fat"]');
      expect(el).toBeInTheDocument();
      return el;
    });
    expect(
      screen.getByText(/Analyzer connected \(AUTO\): waiting for data\./i),
    ).toBeInTheDocument();

    const frame = "(04.208.50028.0000.00000000000)";
    pushChunk({
      value: Uint8Array.from(Array.from(frame, (c) => c.charCodeAt(0))),
      done: false,
    });

    await waitFor(() => expect(fatInput.value).toBe("4.2"));
    expect(
      screen.queryByText(/Analyzer connected \(AUTO\): waiting for data\./i),
    ).not.toBeInTheDocument();
    expect(document.querySelector('input[name="snf"]').value).toBe("8.5");

    unmount();
    const {
      disconnectSerialAnalyzer,
    } = require("../../../../../shared/utils/serialAnalyzer");
    await disconnectSerialAnalyzer();
    if (origDecoder) global.TextDecoder = origDecoder;
    else delete global.TextDecoder;
    delete navigator.serial;
  });

  test("CollectionPage parses 25-byte EKO Ultra hex frames when selected analyzer is EKO Ultra", async () => {
    let pushChunk;
    let finishRead;
    let readStep = 0;
    const ekoPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: "bt-analyzer-eko" })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readStep += 1;
            if (readStep <= 2) {
              return new Promise((resolve) => {
                pushChunk = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushChunk?.({ done: true });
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

    mockDeviceData = {
      ...mockDeviceData,
      members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "B" }],
      snfBufTable: { "6.2": [{ "7.8": 58.25 }] },
      serverSettings: {
        ...mockDeviceData.serverSettings,
        fatMode: "1",
        analyzer: "U",
        useBufSnf: "Y",
      },
      milkAnalyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "BT-Analyzer",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", { name: /Disconnect Analyzer/i });

    const codeInput = document.querySelector('input[name="code"]');
    fireEvent.change(codeInput, { target: { name: "code", value: "1" } });
    fireEvent.blur(codeInput);

    const fatInput = await waitFor(() => {
      const el = document.querySelector('input[name="fat"]');
      expect(el).toBeInTheDocument();
      return el;
    });

    const ekoPacket = new Uint8Array(25);
    expect(screen.getByText("EKO Ultra")).toBeInTheDocument();
    ekoPacket.set([0x06, 0x23, 0x07, 0x89, 0x28, 0x45, 0x05, 0x10], 0);
    pushChunk({ value: ekoPacket.slice(0, 10), done: false });
    await new Promise((r) => setTimeout(r, 10));
    pushChunk({ value: ekoPacket.slice(10), done: false });

    await waitFor(() => expect(fatInput.value).toBe("06.2"));
    expect(document.querySelector('input[name="snf"]').value).toBe("07.8");
    expect(document.querySelector('input[name="clr"]').value).toBe("28.4");
    expect(document.querySelector('input[name="water"]').value).toBe("05.1");

    unmount();
    const {
      disconnectSerialAnalyzer,
      setSerialAnalyzerType,
    } = require("../../../../../shared/utils/serialAnalyzer");
    setSerialAnalyzerType("");
    await disconnectSerialAnalyzer();
    delete navigator.serial;
  });

  test("CollectionPage parses 31-byte Ultra Pro frames into FAT, SNF, CLR, WATER, and computes rate", async () => {
    let pushChunk;
    let finishRead;
    let readStep = 0;
    const ultraPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: "bt-analyzer-ultra" })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readStep += 1;
            if (readStep <= 2) {
              return new Promise((resolve) => {
                pushChunk = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushChunk?.({ done: true });
            finishRead?.({ done: true });
          }),
          releaseLock: jest.fn(),
        })),
      },
    };
    navigator.serial = {
      requestPort: jest.fn().mockResolvedValue(ultraPort),
      getPorts: jest.fn().mockResolvedValue([ultraPort]),
    };
    const origDecoder = global.TextDecoder;
    global.TextDecoder = class {
      decode(value) {
        return value ? String.fromCharCode(...value) : "";
      }
    };

    mockDeviceData = {
      ...mockDeviceData,
      members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "B" }],
      snfBufTable: { "6.2": [{ "7.8": 59.0 }] },
      serverSettings: {
        ...mockDeviceData.serverSettings,
        fatMode: "1",
        analyzer: "P",
        useBufSnf: "Y",
      },
      milkAnalyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "BT-UltraPro",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", { name: /Disconnect Analyzer/i });

    const codeInput = document.querySelector('input[name="code"]');
    fireEvent.change(codeInput, { target: { name: "code", value: "1" } });
    fireEvent.blur(codeInput);

    const fatInput = await waitFor(() => {
      const el = document.querySelector('input[name="fat"]');
      expect(el).toBeInTheDocument();
      return el;
    });

    const ultraFrame = "(06230789123408951111111111111)";
    pushChunk({
      value: Uint8Array.from(Array.from(ultraFrame, (c) => c.charCodeAt(0))),
      done: false,
    });

    await waitFor(() => expect(fatInput.value).toBe("06.2"));
    expect(document.querySelector('input[name="snf"]').value).toBe("07.8");
    expect(document.querySelector('input[name="clr"]').value).toBe("12.34");
    expect(document.querySelector('input[name="water"]').value).toBe("08.95");
    await waitFor(() => {
      const rateInput = document.querySelector('input[name="rate"]');
      expect(rateInput).toBeInTheDocument();
      expect(rateInput.value).toBe("59.00");
    });

    unmount();
    const {
      disconnectSerialAnalyzer,
      setSerialAnalyzerType,
    } = require("../../../../../shared/utils/serialAnalyzer");
    setSerialAnalyzerType("");
    await disconnectSerialAnalyzer();
    if (origDecoder) global.TextDecoder = origDecoder;
    else delete global.TextDecoder;
    delete navigator.serial;
  });

  test("CollectionPage parses variable-length Lacto #...\\r\\n frames into FAT, SNF, CLR, WATER, and computes rate", async () => {
    let pushChunk;
    let finishRead;
    let readStep = 0;
    const lactoPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: "bt-analyzer-lacto" })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readStep += 1;
            if (readStep <= 2) {
              return new Promise((resolve) => {
                pushChunk = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushChunk?.({ done: true });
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
    const origDecoder = global.TextDecoder;
    global.TextDecoder = class {
      decode(value) {
        return value ? String.fromCharCode(...value) : "";
      }
    };

    mockDeviceData = {
      ...mockDeviceData,
      members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "B" }],
      snfBufTable: { "6.2": [{ "7.8": 59.0 }] },
      serverSettings: {
        ...mockDeviceData.serverSettings,
        fatMode: "1",
        analyzer: "L",
        useBufSnf: "Y",
      },
      milkAnalyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "BT-Lacto",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", { name: /Disconnect Analyzer/i });

    const codeInput = document.querySelector('input[name="code"]');
    fireEvent.change(codeInput, { target: { name: "code", value: "1" } });
    fireEvent.blur(codeInput);

    const fatInput = await waitFor(() => {
      const el = document.querySelector('input[name="fat"]');
      expect(el).toBeInTheDocument();
      return el;
    });

    const lactoPayload = "#06.23 07.89 26.57 12.34 56.78 90.12 34.56 08.95 \r\n";
    pushChunk({
      value: Uint8Array.from(
        Array.from(lactoPayload.slice(0, 18), (c) => c.charCodeAt(0)),
      ),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));
    pushChunk({
      value: Uint8Array.from(
        Array.from(lactoPayload.slice(18), (c) => c.charCodeAt(0)),
      ),
      done: false,
    });

    await waitFor(() => expect(fatInput.value).toBe("06.2"));
    expect(document.querySelector('input[name="snf"]').value).toBe("07.8");
    expect(document.querySelector('input[name="clr"]').value).toBe("26.57");
    expect(document.querySelector('input[name="water"]').value).toBe("08.95");
    await waitFor(() => {
      const rateInput = document.querySelector('input[name="rate"]');
      expect(rateInput).toBeInTheDocument();
      expect(rateInput.value).toBe("59.00");
    });

    unmount();
    const {
      disconnectSerialAnalyzer,
      setSerialAnalyzerType,
    } = require("../../../../../shared/utils/serialAnalyzer");
    setSerialAnalyzerType("");
    await disconnectSerialAnalyzer();
    if (origDecoder) global.TextDecoder = origDecoder;
    else delete global.TextDecoder;
    delete navigator.serial;
  });

  test("CollectionPage parses Ksheera $...\\r\\n frames into FAT, SNF, CLR, WATER, and computes rate", async () => {
    let pushChunk;
    let finishRead;
    let readStep = 0;
    const ksheeraPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({ bluetoothServiceClassId: "bt-analyzer-ksheera" })),
      readable: {
        getReader: jest.fn(() => ({
          read: jest.fn(() => {
            readStep += 1;
            if (readStep <= 2) {
              return new Promise((resolve) => {
                pushChunk = resolve;
              });
            }
            return new Promise((resolve) => {
              finishRead = resolve;
            });
          }),
          cancel: jest.fn(async () => {
            pushChunk?.({ done: true });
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
    const origDecoder = global.TextDecoder;
    global.TextDecoder = class {
      decode(value) {
        return value ? String.fromCharCode(...value) : "";
      }
    };

    mockDeviceData = {
      ...mockDeviceData,
      members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "B" }],
      snfBufTable: { "6.2": [{ "7.8": 59.0 }] },
      serverSettings: {
        ...mockDeviceData.serverSettings,
        fatMode: "1",
        analyzer: "K",
        useBufSnf: "Y",
      },
      milkAnalyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "BT-Ksheera",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", { name: /Disconnect Analyzer/i });

    const codeInput = document.querySelector('input[name="code"]');
    fireEvent.change(codeInput, { target: { name: "code", value: "1" } });
    fireEvent.blur(codeInput);

    const fatInput = await waitFor(() => {
      const el = document.querySelector('input[name="fat"]');
      expect(el).toBeInTheDocument();
      return el;
    });

    const ksheeraPayload =
      "$4.12!A!COW!F06.23!S07.89!C26.57!P06.23!L26.57!s08.95!W08.95!T01.23!\r\n";
    expect(screen.getByText("Ksheera")).toBeInTheDocument();
    pushChunk({
      value: Uint8Array.from(
        Array.from(ksheeraPayload.slice(0, 20), (c) => c.charCodeAt(0)),
      ),
      done: false,
    });
    await new Promise((r) => setTimeout(r, 10));
    pushChunk({
      value: Uint8Array.from(
        Array.from(ksheeraPayload.slice(20), (c) => c.charCodeAt(0)),
      ),
      done: false,
    });

    await waitFor(() => expect(fatInput.value).toBe("06.2"));
    expect(document.querySelector('input[name="snf"]').value).toBe("07.8");
    expect(document.querySelector('input[name="clr"]').value).toBe("26.57");
    expect(document.querySelector('input[name="water"]').value).toBe("08.95");
    await waitFor(() => {
      const rateInput = document.querySelector('input[name="rate"]');
      expect(rateInput).toBeInTheDocument();
      expect(rateInput.value).toBe("59.00");
    });

    unmount();
    const {
      disconnectSerialAnalyzer,
      setSerialAnalyzerType,
    } = require("../../../../../shared/utils/serialAnalyzer");
    setSerialAnalyzerType("");
    await disconnectSerialAnalyzer();
    if (origDecoder) global.TextDecoder = origDecoder;
    else delete global.TextDecoder;
    delete navigator.serial;
  });

  test("CollectionPage refuses to auto-connect EKO Ultra analyzer onto the weighing scale SPP port", async () => {
    const scaleSppPort = {
      open: jest.fn().mockResolvedValue(undefined),
      close: jest.fn().mockResolvedValue(undefined),
      getInfo: jest.fn(() => ({
        bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb",
      })),
    };

    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([scaleSppPort]),
    };

    mockDeviceData = {
      ...mockDeviceData,
      serverSettings: {
        ...mockDeviceData.serverSettings,
        analyzer: "U",
      },
      weighingScaleSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        autoTare: true,
        tareCommand: "T",
        accuracy: 100,
        selectedScale: "Scale-BT",
        autoConnect: false,
      },
      milkAnalyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "EKO-BT",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await waitFor(() => {
      expect(mockErrorToast).toHaveBeenCalledWith(
        'Saved milk analyzer "EKO-BT" is not paired with Bluetooth. Please pair your milk analyzer first.',
      );
    });
    expect(scaleSppPort.open).not.toHaveBeenCalled();

    unmount();
    delete navigator.serial;
  });
});
