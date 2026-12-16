import React from "react";
import { render } from "@testing-library/react";
import App from "../../../App";
import { disconnectAllBluetoothDevices } from "../hardwareCleanup";

const mockDisconnectPrinter = jest.fn();
const mockDisconnectBtScale = jest.fn();
const mockDisconnectSerialScale = jest.fn();
const mockDisconnectSerialAnalyzer = jest.fn();

jest.mock("../../../routes/routes", () => () => <div>Routes</div>);
jest.mock("react-hot-toast", () => ({
  Toaster: () => null,
}));
jest.mock("../../../store/store", () => ({
  __esModule: true,
  default: {
    getState: () => ({}),
    dispatch: jest.fn(),
    subscribe: () => () => {},
  },
}));

jest.mock("../bluetoothPrinter", () => ({
  disconnectBluetoothPrinter: (...args) => mockDisconnectPrinter(...args),
}));

jest.mock("../bluetoothScale", () => ({
  disconnectBluetoothScale: (...args) => mockDisconnectBtScale(...args),
}));

jest.mock("../serialScale", () => ({
  disconnectSerialScale: (...args) => mockDisconnectSerialScale(...args),
}));

jest.mock("../serialAnalyzer", () => ({
  disconnectSerialAnalyzer: (...args) =>
    mockDisconnectSerialAnalyzer(...args),
}));

describe("disconnectAllBluetoothDevices & App close cleanup", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDisconnectPrinter.mockResolvedValue(undefined);
    mockDisconnectBtScale.mockResolvedValue(undefined);
    mockDisconnectSerialScale.mockResolvedValue(undefined);
    mockDisconnectSerialAnalyzer.mockResolvedValue(undefined);
  });

  test("disconnects all Bluetooth and serial devices even if one rejects", async () => {
    mockDisconnectBtScale.mockRejectedValueOnce(new Error("Scale busy"));

    const results = await disconnectAllBluetoothDevices({ immediate: true });

    expect(mockDisconnectPrinter).toHaveBeenCalledWith({ immediate: true });
    expect(mockDisconnectBtScale).toHaveBeenCalledWith({ immediate: true });
    expect(mockDisconnectSerialScale).toHaveBeenCalledTimes(1);
    expect(mockDisconnectSerialAnalyzer).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(4);
    expect(results[1].status).toBe("rejected");
  });

  test("App disconnects all Bluetooth devices when pagehide or beforeunload fires", () => {
    const { unmount } = render(<App />);

    window.dispatchEvent(new Event("pagehide"));

    expect(mockDisconnectPrinter).toHaveBeenCalledWith({ immediate: true });
    expect(mockDisconnectBtScale).toHaveBeenCalledWith({ immediate: true });
    expect(mockDisconnectSerialScale).toHaveBeenCalledTimes(1);
    expect(mockDisconnectSerialAnalyzer).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    window.dispatchEvent(new Event("beforeunload"));

    expect(mockDisconnectPrinter).toHaveBeenCalledWith({ immediate: true });
    expect(mockDisconnectBtScale).toHaveBeenCalledWith({ immediate: true });
    expect(mockDisconnectSerialScale).toHaveBeenCalledTimes(1);
    expect(mockDisconnectSerialAnalyzer).toHaveBeenCalledTimes(1);

    unmount();
  });
});
