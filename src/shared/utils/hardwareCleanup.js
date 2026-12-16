import { disconnectBluetoothPrinter } from "./bluetoothPrinter";
import { disconnectBluetoothScale } from "./bluetoothScale";
import { disconnectSerialAnalyzer } from "./serialAnalyzer";
import { disconnectSerialScale } from "./serialScale";

const invokeSafely = (fn, ...args) => {
  try {
    return Promise.resolve(fn(...args));
  } catch (error) {
    return Promise.reject(error);
  }
};

/**
 * Disconnect all connected Bluetooth GATT and Bluetooth Serial (SPP) devices.
 */
export const disconnectAllBluetoothDevices = (options = {}) =>
  Promise.allSettled([
    invokeSafely(disconnectBluetoothPrinter, options),
    invokeSafely(disconnectBluetoothScale, options),
    invokeSafely(disconnectSerialScale),
    invokeSafely(disconnectSerialAnalyzer),
  ]);
