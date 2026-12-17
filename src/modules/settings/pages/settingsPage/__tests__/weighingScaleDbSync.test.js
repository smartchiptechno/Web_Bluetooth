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
    } = require("../../../../../shared/utils/serialAnalyzer");
    const {
      disconnectBluetoothPrinter,
    } = require("../../../../../shared/utils/bluetoothPrinter");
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
    fireEvent.click(screen.getByLabelText(/^On$/i));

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

  test("SettingsPage pairs Bluetooth weighing scale using COM port, toggles autoConnect, and saves to DB", async () => {
    const btSerialPort = {
      name: "Standard Serial over Bluetooth link (COM5)",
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
          selectedScale: "COM5",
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
        "COM5"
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
          selectedScale: "COM5",
          autoConnect: true,
        }),
      })
    );

    delete navigator.serial;
  });

  test("CollectionPage displays all configured weighing scale settings from DB", async () => {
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
      await screen.findByText(/Weighing Scale Settings:/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/^Scale:/i)).toHaveTextContent("Scale: HC-05");
    expect(screen.getByText(/^Baud:/i)).toHaveTextContent("Baud: 9600");
    expect(screen.getByText(/^Data:/i)).toHaveTextContent("Data: 7");
    expect(screen.getByText(/^Parity:/i)).toHaveTextContent("Parity: even");
    expect(screen.getByText(/^Stop:/i)).toHaveTextContent("Stop: 2");
    expect(screen.getByText(/^Accuracy:/i)).toHaveTextContent("Accuracy: 10 mL");
    expect(screen.getByText(/^Tare:/i)).toHaveTextContent("Tare: Z");
    expect(screen.getByText(/^Auto Tare:/i)).toHaveTextContent("Auto Tare: Off");
    expect(screen.getByText(/^Auto Connect:/i)).toHaveTextContent(
      "Auto Connect: On"
    );
  });

  test("CollectionPage removes tare input and baud select and shows DB values without defaults", async () => {
    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: undefined,
    };
    navigator.serial = {
      requestPort: jest.fn(),
      getPorts: jest.fn().mockResolvedValue([]),
    };

    const { rerender } = render(<CollectionPage />);

    expect(
      await screen.findByText(/No weighing scale settings saved in DB for this device\./i)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Weighing scale baud rate/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Single-letter tare command/i)).not.toBeInTheDocument();

    mockDeviceData = {
      ...mockDeviceData,
      weighingScaleSettings: {},
    };
    rerender(<CollectionPage />);

    expect(screen.getByText(/^Scale:/i)).toHaveTextContent("Scale: —");
    expect(screen.getByText(/^Baud:/i)).toHaveTextContent("Baud: —");
    expect(screen.getByText(/^Data:/i)).toHaveTextContent("Data: —");
    expect(screen.getByText(/^Parity:/i)).toHaveTextContent("Parity: —");
    expect(screen.getByText(/^Stop:/i)).toHaveTextContent("Stop: —");
    expect(screen.getByText(/^Accuracy:/i)).toHaveTextContent("Accuracy: —");
    expect(screen.getByText(/^Tare:/i)).toHaveTextContent("Tare: —");
    expect(screen.getByText(/^Auto Tare:/i)).toHaveTextContent("Auto Tare: —");
    expect(screen.getByText(/^Auto Connect:/i)).toHaveTextContent(
      "Auto Connect: —"
    );

    delete navigator.serial;
  });

  test("CollectionPage displays baudRate and accuracy from getDeviceById when dairy list omits weighingScaleSettings", async () => {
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

    expect(await screen.findByText(/^Baud:/i)).toHaveTextContent("Baud: 19200");
    expect(screen.getByText(/^Accuracy:/i)).toHaveTextContent("Accuracy: 10 mL");
    expect(
      await screen.findByText(/Auto-connect is off\. Please connect HC-05\./i)
    ).toBeInTheDocument();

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
      name: /^Connect Weighing Scale \(HC-05\)$/i,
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
        /Saved scale "HC-06" is not paired or not compatible with available Bluetooth devices\. Please select from the list to pair\./i
      )
    ).toBeInTheDocument();
    expect(btSerialPort.open).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Select from List/i })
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
          selectedScale: "COM Port",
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
        "COM Port"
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
      screen.getByRole("button", { name: /Retry Connect/i })
    ).toBeInTheDocument();

    mockErrorToast.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Retry Connect/i }));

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
            if (readCall === 1) {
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

  test("SettingsPage pairs analyzer Bluetooth COM port and saves it with analyzer settings to DB", async () => {
    const analyzerPort = {
      name: "Standard Serial over Bluetooth link (COM6)",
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
          selectedAnalyzer: "COM6",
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
      expect(analyzerInput.value).toBe("COM6")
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
          selectedAnalyzer: "COM6",
          autoConnect: true,
        }),
      })
    );

    delete navigator.serial;
  });

  test("CollectionPage auto-connects paired Bluetooth analyzer on load when autoConnect is enabled", async () => {
    let finishRead;
    const analyzerPort = {
      comPort: "COM6",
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
        selectedAnalyzer: "COM6",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole("button", {
      name: /Disconnect Analyzer \(COM6\)/i,
    });
    expect(navigator.serial.requestPort).toHaveBeenCalledTimes(1);
    expect(analyzerPort.open).toHaveBeenCalledTimes(1);
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "COM6 connected automatically."
    );

    unmount();
    await disconnectSerialAnalyzer();
    delete navigator.serial;
  });

  test("CollectionPage automatically connects both paired Bluetooth analyzer and weighing scale when autoConnect is enabled", async () => {
    let finishScaleRead;
    let finishAnalyzerRead;
    const scalePortCandidate = {
      comPort: "COM5",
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
      comPort: "COM6",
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
        selectedScale: "COM5",
        autoConnect: true,
      },
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "COM6",
        autoConnect: true,
      },
    };

    const { unmount } = render(<CollectionPage />);

    await screen.findByRole(
      "button",
      {
        name: /Disconnect Scale \(COM5\)/i,
      },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      {
        name: /Disconnect Analyzer \(COM6\)/i,
      },
      { timeout: 3000 }
    );

    expect(scalePortCandidate.open).toHaveBeenCalledTimes(1);
    expect(analyzerPortCandidate.open).toHaveBeenCalledTimes(1);
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "COM5 connected automatically."
    );
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "COM6 connected automatically."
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
      comPort: "COM5",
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
      comPort: "COM6",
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
        selectedScale: "COM5",
        autoConnect: true,
      },
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "COM6",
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
      { name: /Disconnect Scale \(COM5\)/i },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      { name: /Disconnect Analyzer \(COM6\)/i },
      { timeout: 3000 }
    );

    expect(mockPrinter.gatt.connect).toHaveBeenCalledTimes(1);
    expect(scalePortCandidate.open).toHaveBeenCalledTimes(1);
    expect(analyzerPortCandidate.open).toHaveBeenCalledTimes(1);
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "MPT-II connected automatically."
    );
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "COM5 connected automatically."
    );
    expect(mockSuccessToast).toHaveBeenCalledWith(
      "COM6 connected automatically."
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
      comPort: "COM5",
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
      comPort: "COM6",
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
        selectedScale: "COM5",
        autoConnect: true,
      },
      analyzerSettings: {
        baudRate: 9600,
        dataBits: 8,
        parityBit: "none",
        stopBit: 1,
        selectedAnalyzer: "COM6",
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
      { name: /Disconnect Scale \(COM5\)/i },
      { timeout: 3000 }
    );
    await screen.findByRole(
      "button",
      { name: /Disconnect Analyzer \(COM6\)/i },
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
            if (readCall === 1) {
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
    const snfInput = document.querySelector('input[name="snf"]');

    const frame = "(04.208.50028.0000.00000000000)";
    pushChunk({
      value: Uint8Array.from(Array.from(frame, (c) => c.charCodeAt(0))),
      done: false,
    });

    await waitFor(() => expect(fatInput.value).toBe("4.2"));
    expect(snfInput.value).toBe("8.5");

    unmount();
    const {
      disconnectSerialAnalyzer,
    } = require("../../../../../shared/utils/serialAnalyzer");
    await disconnectSerialAnalyzer();
    if (origDecoder) global.TextDecoder = origDecoder;
    else delete global.TextDecoder;
    delete navigator.serial;
  });
});
