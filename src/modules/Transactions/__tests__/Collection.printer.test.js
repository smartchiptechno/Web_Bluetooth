import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CollectionPage from "../Collection";

const mockAddRecord = jest.fn();
const mockSuccessToast = jest.fn();
const mockErrorToast = jest.fn();
const mockConnectBluetoothPrinter = jest.fn();
const mockAutoConnectBluetoothPrinter = jest.fn();
const mockPrintMilkReceipt = jest.fn();
const mockGetSavedPrinterCompatibility = jest.fn();

let mockPrinterState = {
  supported: true,
  connected: false,
  status: "disconnected",
  deviceName: "",
  deviceId: "",
  transport: null,
  storedDevices: [],
  activeStoredDevice: null,
};

const mockDeviceData = {
  deviceid: "0010001",
  members: [{ CODE: 1, MEMBERNAME: "Member 1", MILKTYPE: "C" }],
  snfCowTable: { "4.2": [{ "8.5": 35.5 }] },
  serverSettings: {
    fatMode: "0",
    weightMode: "0",
    useCowSnf: "Y",
  },
  weighingScaleSettings: {
    selectedScale: "",
    autoConnect: false,
  },
  milkAnalyzerSettings: {
    selectedAnalyzer: "",
    autoConnect: false,
  },
  bluetoothPrinterSettings: {
    selectedPrinter: "BT-Printer-1",
    deviceId: "printer-1",
    autoConnect: false,
  },
};

jest.mock("jspdf", () => {
  return function MockJsPDF() {
    return {
      setFontSize: jest.fn(),
      setFont: jest.fn(),
      text: jest.fn(),
      save: jest.fn(),
    };
  };
});

jest.mock("jspdf-autotable", () => () => {});

jest.mock(
  "react-router-dom",
  () => ({
    useLocation: () => ({ state: {} }),
    useNavigate: () => () => {},
  }),
  { virtual: true },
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

jest.mock("../../../shared/hooks/userTypeHook", () => ({
  UserTypeHook: () => "device",
}));

jest.mock("../../../shared/utils/appToaster", () => ({
  successToast: (...args) => mockSuccessToast(...args),
  errorToast: (...args) => mockErrorToast(...args),
}));

jest.mock("../../device/store/deviceEndPoint", () => ({
  useGetDeviceByCodeQuery: () => ({ data: [], isLoading: false }),
  useGetDeviceByIdQuery: () => ({
    data: mockDeviceData,
    isLoading: false,
    isError: false,
    refetch: () => {},
  }),
  useEditDeviceMutation: () => [() => {}, { isLoading: false }],
}));

jest.mock("../recordApiSlice", () => ({
  useAddRecordMutation: () => [
    (arg) => ({
      unwrap: () => mockAddRecord(arg),
    }),
  ],
  useUpdateRecordMutation: () => [() => {}],
  useGetRecordsByDateShiftQuery: () => ({
    data: [],
    isSuccess: true,
    isFetching: false,
  }),
}));

jest.mock("../../../shared/utils/bluetoothPrinter", () => ({
  PRINTER_NOT_CONNECTED_MESSAGE:
    "Bluetooth printer not connected. Device is not responding.",
  autoConnectBluetoothPrinter: (...args) =>
    mockAutoConnectBluetoothPrinter(...args),
  connectBluetoothPrinter: (...args) => mockConnectBluetoothPrinter(...args),
  disconnectBluetoothPrinter: () => Promise.resolve(),
  getBluetoothPrinterState: () => mockPrinterState,
  getSavedPrinterCompatibility: (...args) =>
    mockGetSavedPrinterCompatibility(...args),
  getStoredDeviceKey: (item) => item?.id || item?.name || "",
  isBluetoothPrinterSupported: () => true,
  printMilkReceipt: (...args) => mockPrintMilkReceipt(...args),
  saveSelectedBluetoothPrinter: () => null,
  subscribeBluetoothPrinter: () => () => {},
}));

const getInputByName = (fieldName) =>
  screen
    .getAllByRole("textbox")
    .find((input) => input.getAttribute("name") === fieldName);

const fillAndSubmitRecord = async () => {
  const codeInput = getInputByName("code");
  fireEvent.change(codeInput, { target: { name: "code", value: "1" } });
  fireEvent.blur(codeInput);

  const fatInput = await waitFor(() => {
    const el = getInputByName("fat");
    expect(el).toBeTruthy();
    return el;
  });
  fireEvent.change(fatInput, { target: { name: "fat", value: "4.2" } });
  fireEvent.blur(fatInput);

  const snfInput = getInputByName("snf");
  fireEvent.change(snfInput, { target: { name: "snf", value: "8.5" } });
  fireEvent.blur(snfInput);

  const qtyInput = await waitFor(() => {
    const el = getInputByName("qty");
    expect(el).toBeTruthy();
    return el;
  });
  fireEvent.change(qtyInput, { target: { name: "qty", value: "5" } });
  fireEvent.blur(qtyInput);

  const submitBtn = await waitFor(() => {
    const btn = screen.getByRole("button", { name: /^Add Record$/i });
    expect(btn).toBeEnabled();
    return btn;
  });
  fireEvent.click(submitBtn);

  await waitFor(() => expect(mockAddRecord).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(mockSuccessToast).toHaveBeenCalledWith("Record added successfully!"),
  );
};

describe("Collection printer check behavior after adding a record", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetSavedPrinterCompatibility.mockResolvedValue({ compatible: true });
    mockAddRecord.mockResolvedValue({ _id: "REC-1" });
    mockPrintMilkReceipt.mockResolvedValue(undefined);
    mockPrinterState = {
      supported: true,
      connected: false,
      status: "disconnected",
      deviceName: "",
      deviceId: "",
      transport: null,
      storedDevices: [],
      activeStoredDevice: null,
    };
  });

  test("does not check or connect printer after adding record when printer is not connected", async () => {
    render(<CollectionPage />);
    await fillAndSubmitRecord();

    expect(mockConnectBluetoothPrinter).not.toHaveBeenCalled();
    expect(mockAutoConnectBluetoothPrinter).not.toHaveBeenCalled();
    expect(mockPrintMilkReceipt).not.toHaveBeenCalled();
    expect(mockErrorToast).not.toHaveBeenCalled();
  });

  test("prints receipt after adding record when printer is already connected before collection", async () => {
    mockPrinterState = {
      supported: true,
      connected: true,
      status: "connected",
      deviceName: "BT-Printer-1",
      deviceId: "printer-1",
      transport: "ble",
      storedDevices: [],
      activeStoredDevice: null,
    };

    render(<CollectionPage />);
    await fillAndSubmitRecord();

    await waitFor(() => expect(mockPrintMilkReceipt).toHaveBeenCalledTimes(1));
    expect(mockConnectBluetoothPrinter).not.toHaveBeenCalled();
    expect(mockAutoConnectBluetoothPrinter).not.toHaveBeenCalled();
    expect(mockErrorToast).not.toHaveBeenCalled();
  });

  test("does not interrupt saving record when connected printer is slow or fails to print", async () => {
    let rejectPrint;
    mockPrintMilkReceipt.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectPrint = reject;
        }),
    );
    mockPrinterState = {
      supported: true,
      connected: true,
      status: "connected",
      deviceName: "BT-Printer-1",
      deviceId: "printer-1",
      transport: "ble",
      storedDevices: [],
      activeStoredDevice: null,
    };

    render(<CollectionPage />);
    await fillAndSubmitRecord();

    // Form already reset after saving without waiting on receipt print
    await waitFor(() => expect(getInputByName("code").value).toBe(""));
    expect(mockPrintMilkReceipt).toHaveBeenCalledTimes(1);

    rejectPrint(new Error("Printer offline"));
    await waitFor(() =>
      expect(mockErrorToast).toHaveBeenCalledWith("Printer offline"),
    );
    expect(mockErrorToast).not.toHaveBeenCalledWith("Error adding record");
  });
});
