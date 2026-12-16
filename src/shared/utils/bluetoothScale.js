import {
  AppConstants,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "./localStorage";
import { formatScaleWeight } from "./serialScale";

const NORDIC_UART_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const SCALE_BLUETOOTH_SERVICES = [
  0xffe0,
  0xfff0,
  0x181d,
  0x18f0,
  NORDIC_UART_SERVICE,
];
const WEIGHT_MEASUREMENT_CHAR_UUID = "00002a9d-0000-1000-8000-00805f9b34fb";
const MAX_STORED_SCALES = 10;
const RECONNECT_DELAYS_MS = [1500, 3000, 5000];

let scaleDevice = null;
let scaleNotifyCharacteristic = null;
let scaleWriteCharacteristic = null;
let connectionStatus = "disconnected";
let manualDisconnectRequested = false;
let reconnectTimerId = null;
let autoConnectPromise = null;
let activeWatchAbortController = null;
let weightBuffer = "";

let textDecoder = null;
const getTextDecoder = () => {
  if (!textDecoder && typeof TextDecoder !== "undefined") {
    textDecoder = new TextDecoder();
  }
  return textDecoder;
};
const listeners = new Set();
const devicesWithDisconnectListener = new WeakSet();
const characteristicsWithListener = new WeakSet();
const deviceServiceMap = new WeakMap();

export const isBluetoothScaleSupported = () =>
  typeof navigator !== "undefined" &&
  "bluetooth" in navigator &&
  typeof navigator.bluetooth?.requestDevice === "function";

export const isBluetoothScaleAutoReconnectSupported = () =>
  isBluetoothScaleSupported() &&
  typeof navigator.bluetooth?.getDevices === "function";

const normalizeStoredScale = (item) => {
  if (!item || typeof item !== "object") return null;
  const id = typeof item.id === "string" ? item.id.trim() : "";
  const rawName = typeof item.rawName === "string" ? item.rawName.trim() : "";
  const name = typeof item.name === "string" ? item.name.trim() : "";
  if (!id && !name && !rawName) return null;

  return {
    id,
    rawName: rawName || (name && name !== "Bluetooth Scale" ? name : ""),
    name: name || rawName || "Bluetooth Scale",
    serviceUuid: item.serviceUuid ?? null,
    autoConnect: item.autoConnect !== false,
    lastConnectedAt:
      typeof item.lastConnectedAt === "string"
        ? item.lastConnectedAt
        : new Date(0).toISOString(),
  };
};

export const getStoredScaleKey = (device) => device?.id || device?.name || "";

const matchesScaleKey = (item, key) => {
  if (!item || !key) return false;
  return item.id ? item.id === key : item.name === key;
};

export const getStoredBluetoothScales = () => {
  const raw = getItemFromLocalStorage(AppConstants.bluetoothScale);
  if (!Array.isArray(raw)) return [];

  return raw
    .map(normalizeStoredScale)
    .filter(Boolean)
    .sort(
      (a, b) =>
        new Date(b.lastConnectedAt).getTime() -
        new Date(a.lastConnectedAt).getTime(),
    );
};

const persistStoredBluetoothScales = (scales) => {
  setItemToLocalStorage(
    AppConstants.bluetoothScale,
    scales.slice(0, MAX_STORED_SCALES),
  );
};

export const getBluetoothScaleState = () => {
  const connected = Boolean(
    scaleNotifyCharacteristic && scaleDevice?.gatt?.connected,
  );
  return {
    connected,
    status: connected ? "connected" : connectionStatus,
    deviceName: connected ? scaleDevice?.name || "Bluetooth Scale" : "",
    deviceId: connected ? scaleDevice?.id || "" : "",
    storedScales: getStoredBluetoothScales(),
  };
};

const notifyListeners = (event = {}) => {
  const snapshot = {
    ...getBluetoothScaleState(),
    ...event,
  };
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (_) {
      // Isolate subscriber errors so state updates reach every listener.
    }
  });
};

export const subscribeBluetoothScale = (listener) => {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  listener(getBluetoothScaleState());
  return () => {
    listeners.delete(listener);
  };
};

const saveStoredBluetoothScale = ({
  id = "",
  rawName = "",
  name = "",
  serviceUuid = null,
  autoConnect = true,
}) => {
  const normalized = normalizeStoredScale({
    id,
    rawName,
    name: name || rawName || "Bluetooth Scale",
    serviceUuid,
    autoConnect,
    lastConnectedAt: new Date().toISOString(),
  });
  if (!normalized) return null;

  const existing = getStoredBluetoothScales().filter((item) => {
    if (normalized.id && item.id) {
      return item.id !== normalized.id;
    }
    return item.name !== normalized.name;
  });

  persistStoredBluetoothScales([normalized, ...existing]);
  return normalized;
};

export const setBluetoothScaleAutoConnect = (deviceKey, autoConnect) => {
  const scales = getStoredBluetoothScales();
  const updated = scales.map((item) =>
    matchesScaleKey(item, deviceKey)
      ? { ...item, autoConnect: Boolean(autoConnect) }
      : item,
  );
  persistStoredBluetoothScales(updated);
  notifyListeners();
};

const clearPendingReconnect = () => {
  if (reconnectTimerId !== null) {
    clearTimeout(reconnectTimerId);
    reconnectTimerId = null;
  }
};

const abortAdvertisementWatch = () => {
  if (activeWatchAbortController) {
    activeWatchAbortController.abort();
    activeWatchAbortController = null;
  }
};

export const removeStoredBluetoothScale = async (deviceKey) => {
  const activeKey = scaleDevice ? getStoredScaleKey(scaleDevice) : "";
  if (activeKey && activeKey === deviceKey) {
    await disconnectBluetoothScale();
  }

  const remaining = getStoredBluetoothScales().filter(
    (item) => !matchesScaleKey(item, deviceKey),
  );
  persistStoredBluetoothScales(remaining);
  notifyListeners();
};

const parseWeightFromNotification = (characteristic, dataView) => {
  if (!dataView || dataView.byteLength === 0) return [];

  const uuid = String(characteristic?.uuid || "").toLowerCase();
  if (
    (uuid === WEIGHT_MEASUREMENT_CHAR_UUID || uuid === "0x2a9d") &&
    dataView.byteLength >= 3
  ) {
    const flags = dataView.getUint8(0);
    const isImperial = (flags & 0x01) !== 0;
    const rawValue = dataView.getUint16(1, true);
    const kilograms = isImperial ? rawValue * 0.01 * 0.45359237 : rawValue * 0.005;
    if (Number.isFinite(kilograms) && kilograms >= 0 && kilograms <= 999.99) {
      return [formatScaleWeight(kilograms)];
    }
    return [];
  }

  const decoder = getTextDecoder();
  if (!decoder) return [];
  const bytes = new Uint8Array(
    dataView.buffer,
    dataView.byteOffset,
    dataView.byteLength,
  );
  weightBuffer += decoder.decode(bytes, { stream: true });

  const weights = [];
  const weightPattern = /[+-]?\d+\.\d+/g;
  let match;
  let consumedLength = 0;

  while ((match = weightPattern.exec(weightBuffer)) !== null) {
    const weight = Number(match[0]);
    if (Number.isFinite(weight) && weight >= 0 && weight <= 999.99) {
      weights.push(formatScaleWeight(weight));
    }
    consumedLength = weightPattern.lastIndex;
  }

  if (consumedLength > 0) {
    weightBuffer = weightBuffer.slice(consumedLength);
  } else if (weightBuffer.length > 128) {
    weightBuffer = weightBuffer.slice(-64);
  }

  return weights;
};

const handleCharacteristicValueChanged = (event) => {
  const characteristic = event?.target;
  const weights = parseWeightFromNotification(
    characteristic,
    characteristic?.value,
  );
  weights.forEach((weight) => {
    notifyListeners({ weight });
  });
};

const findScaleCharacteristics = async (server, preferredServiceUuid = null) => {
  const candidateServices = [
    preferredServiceUuid,
    ...SCALE_BLUETOOTH_SERVICES,
  ].filter(
    (uuid, index, list) =>
      uuid !== null && uuid !== undefined && list.indexOf(uuid) === index,
  );

  for (const serviceUuid of candidateServices) {
    try {
      const service = await server.getPrimaryService(serviceUuid);
      const characteristics = await service.getCharacteristics();
      const notifyChar =
        characteristics.find((item) => item.properties?.notify) ||
        characteristics.find((item) => item.properties?.indicate) ||
        null;
      const writeChar =
        characteristics.find((item) => item.properties?.write) ||
        characteristics.find((item) => item.properties?.writeWithoutResponse) ||
        null;

      if (notifyChar) {
        return { notifyChar, writeChar, serviceUuid };
      }
    } catch (_) {
      // Try the next common BLE scale service.
    }
  }

  return null;
};

const scheduleReconnect = (device, serviceUuid, attempt = 0) => {
  if (manualDisconnectRequested) return;
  if (attempt >= RECONNECT_DELAYS_MS.length) {
    connectionStatus = "disconnected";
    notifyListeners();
    return;
  }

  const stored = getStoredBluetoothScales().find(
    (item) =>
      (device.id && item.id === device.id) ||
      (device.name && item.name === device.name),
  );
  if (stored && stored.autoConnect === false) {
    connectionStatus = "disconnected";
    notifyListeners();
    return;
  }

  clearPendingReconnect();
  connectionStatus = "reconnecting";
  notifyListeners();

  reconnectTimerId = setTimeout(async () => {
    reconnectTimerId = null;
    if (manualDisconnectRequested || scaleDevice !== device) {
      connectionStatus = "disconnected";
      notifyListeners();
      return;
    }

    try {
      await connectToScaleDevice(device, serviceUuid);
    } catch (_) {
      scheduleReconnect(device, serviceUuid, attempt + 1);
    }
  }, RECONNECT_DELAYS_MS[attempt]);
};

const attachDisconnectListener = (device) => {
  if (devicesWithDisconnectListener.has(device)) return;
  devicesWithDisconnectListener.add(device);

  device.addEventListener("gattserverdisconnected", () => {
    if (scaleDevice !== device) return;
    scaleNotifyCharacteristic = null;
    scaleWriteCharacteristic = null;
    weightBuffer = "";
    connectionStatus = "disconnected";
    notifyListeners();

    if (!manualDisconnectRequested) {
      scheduleReconnect(device, deviceServiceMap.get(device) ?? null, 0);
    }
  });
};

const connectToScaleDevice = async (device, preferredServiceUuid = null) => {
  const server = await device.gatt.connect();
  if (manualDisconnectRequested) {
    if (device.gatt?.connected) {
      await device.gatt.disconnect();
    }
    throw new Error("Bluetooth scale connection cancelled.");
  }

  const found = await findScaleCharacteristics(server, preferredServiceUuid);
  if (manualDisconnectRequested) {
    if (device.gatt?.connected) {
      await device.gatt.disconnect();
    }
    throw new Error("Bluetooth scale connection cancelled.");
  }

  if (!found) {
    if (device.gatt?.connected) {
      try {
        await device.gatt.disconnect();
      } catch (_) {
        // Ignore cleanup disconnect failure.
      }
    }
    throw new Error(
      "The Bluetooth scale connected, but no weight notification characteristic was found.",
    );
  }

  if (!characteristicsWithListener.has(found.notifyChar)) {
    characteristicsWithListener.add(found.notifyChar);
    found.notifyChar.addEventListener(
      "characteristicvaluechanged",
      handleCharacteristicValueChanged,
    );
  }
  await found.notifyChar.startNotifications();

  scaleDevice = device;
  scaleNotifyCharacteristic = found.notifyChar;
  scaleWriteCharacteristic = found.writeChar;
  weightBuffer = "";
  manualDisconnectRequested = false;
  connectionStatus = "connected";
  deviceServiceMap.set(device, found.serviceUuid);
  attachDisconnectListener(device);

  saveStoredBluetoothScale({
    id: device.id || "",
    rawName: device.name || "",
    name: device.name || "Bluetooth Scale",
    serviceUuid: found.serviceUuid,
    autoConnect: true,
  });

  notifyListeners();
  return device.name || "Bluetooth Scale";
};

const waitForAdvertisementAndConnect = (device, serviceUuid, timeoutMs) =>
  new Promise((resolve, reject) => {
    if (typeof device.watchAdvertisements !== "function") {
      reject(new Error("watchAdvertisements is not supported."));
      return;
    }

    abortAdvertisementWatch();
    const controller = new AbortController();
    activeWatchAbortController = controller;

    let settled = false;
    const cleanup = () => {
      device.removeEventListener("advertisementreceived", onAdvertisement);
      clearTimeout(timerId);
      if (activeWatchAbortController === controller) {
        activeWatchAbortController = null;
      }
      controller.abort();
    };

    const onAdvertisement = async () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        const name = await connectToScaleDevice(device, serviceUuid);
        resolve(name);
      } catch (err) {
        reject(err);
      }
    };

    const timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Timed out waiting for Bluetooth scale advertisement."));
    }, timeoutMs);

    device.addEventListener("advertisementreceived", onAdvertisement);
    device
      .watchAdvertisements({ signal: controller.signal })
      .catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });
  });

const findPermittedDevice = (permittedDevices, stored) => {
  if (stored.id) {
    const byId = permittedDevices.find((dev) => dev.id === stored.id);
    if (byId) return byId;
  }
  if (stored.name) {
    return (
      permittedDevices.find(
        (dev) => dev.name && dev.name === stored.name,
      ) || null
    );
  }
  return null;
};

export const pairBluetoothScale = async () => {
  if (!isBluetoothScaleSupported()) {
    throw new Error(
      "Bluetooth scale pairing is not supported in this browser. Use Chrome or Edge over HTTPS.",
    );
  }

  clearPendingReconnect();
  abortAdvertisementWatch();
  manualDisconnectRequested = false;

  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: SCALE_BLUETOOTH_SERVICES,
  });

  const saved = saveStoredBluetoothScale({
    id: device.id || "",
    rawName: device.name || "",
    name: device.name || "Bluetooth Scale",
    serviceUuid: null,
    autoConnect: true,
  });

  let gattConnected = false;
  if (device.gatt && typeof device.gatt.connect === "function") {
    try {
      await connectToScaleDevice(device, null);
      gattConnected = true;
    } catch (_) {
      // Device may use Bluetooth SPP (serial COM port) or be out of GATT range; keep it paired/selected.
      notifyListeners();
    }
  } else {
    notifyListeners();
  }

  return {
    id: saved?.id || device.id || "",
    rawName: saved?.rawName || device.name || "",
    name: saved?.name || device.name || "Bluetooth Scale",
    gattConnected,
  };
};

export const autoConnectBluetoothScale = async ({
  preferredScaleName = "",
  autoConnectEnabled = true,
  timeoutMs = 5000,
} = {}) => {
  if (!autoConnectEnabled) {
    return null;
  }

  if (scaleNotifyCharacteristic && scaleDevice?.gatt?.connected) {
    return {
      connected: true,
      name: scaleDevice.name || "Bluetooth Scale",
      id: scaleDevice.id || "",
    };
  }

  if (autoConnectPromise) {
    return autoConnectPromise;
  }

  if (!isBluetoothScaleAutoReconnectSupported() || manualDisconnectRequested) {
    return null;
  }

  const storedScales = getStoredBluetoothScales().filter(
    (item) => item.autoConnect !== false,
  );
  if (storedScales.length === 0 && !preferredScaleName) {
    return null;
  }

  const orderedScales = preferredScaleName
    ? [
        ...storedScales.filter(
          (item) =>
            item.name === preferredScaleName ||
            item.rawName === preferredScaleName,
        ),
        ...storedScales.filter(
          (item) =>
            item.name !== preferredScaleName &&
            item.rawName !== preferredScaleName,
        ),
      ]
    : storedScales;

  autoConnectPromise = (async () => {
    try {
      const permittedDevices = await navigator.bluetooth.getDevices();
      if (!Array.isArray(permittedDevices) || permittedDevices.length === 0) {
        return null;
      }

      const candidates = orderedScales
        .map((stored) => ({
          stored,
          bluetoothDevice: findPermittedDevice(permittedDevices, stored),
        }))
        .filter((entry) => Boolean(entry.bluetoothDevice));

      if (candidates.length === 0 && preferredScaleName) {
        const directMatch = findPermittedDevice(permittedDevices, {
          id: "",
          name: preferredScaleName,
        });
        if (directMatch) {
          candidates.push({
            stored: {
              id: directMatch.id || "",
              name: directMatch.name || preferredScaleName,
              serviceUuid: null,
            },
            bluetoothDevice: directMatch,
          });
        }
      }

      if (candidates.length === 0) {
        return null;
      }

      connectionStatus = "reconnecting";
      notifyListeners();

      for (const { stored, bluetoothDevice } of candidates) {
        if (manualDisconnectRequested) break;

        try {
          const name = await connectToScaleDevice(
            bluetoothDevice,
            stored.serviceUuid,
          );
          return {
            connected: true,
            name,
            id: bluetoothDevice.id || stored.id || "",
          };
        } catch (_) {
          if (typeof bluetoothDevice.watchAdvertisements === "function") {
            try {
              const name = await waitForAdvertisementAndConnect(
                bluetoothDevice,
                stored.serviceUuid,
                timeoutMs,
              );
              return {
                connected: true,
                name,
                id: bluetoothDevice.id || stored.id || "",
              };
            } catch (_) {
              // Try the next stored scale.
            }
          }
        }
      }

      if (!scaleNotifyCharacteristic) {
        connectionStatus = "disconnected";
        notifyListeners();
      }
      return null;
    } catch (_) {
      if (!scaleNotifyCharacteristic) {
        connectionStatus = "disconnected";
        notifyListeners();
      }
      return null;
    } finally {
      autoConnectPromise = null;
    }
  })();

  return autoConnectPromise;
};

export const connectBluetoothScale = async (options = {}) => {
  if (!isBluetoothScaleSupported()) {
    throw new Error(
      "Bluetooth scale connection is not supported in this browser. Use Chrome or Edge over HTTPS.",
    );
  }

  clearPendingReconnect();
  abortAdvertisementWatch();
  manualDisconnectRequested = false;

  const { deviceId = "", deviceName = "", serviceUuid = null } = options;

  if ((deviceId || deviceName) && isBluetoothScaleAutoReconnectSupported()) {
    try {
      const permittedDevices = await navigator.bluetooth.getDevices();
      const matched = findPermittedDevice(permittedDevices || [], {
        id: deviceId,
        name: deviceName,
      });
      if (matched) {
        connectionStatus = "connecting";
        notifyListeners();
        try {
          return await connectToScaleDevice(matched, serviceUuid);
        } catch (_) {
          // Fall back to user-initiated picker below.
        }
      }
    } catch (_) {
      // Fall back to requestDevice below.
    }
  }

  connectionStatus = "connecting";
  notifyListeners();

  try {
    const requestOptions = deviceName
      ? {
          filters: [{ name: deviceName }],
          optionalServices: SCALE_BLUETOOTH_SERVICES,
        }
      : {
          acceptAllDevices: true,
          optionalServices: SCALE_BLUETOOTH_SERVICES,
        };

    const device = await navigator.bluetooth.requestDevice(requestOptions);
    return await connectToScaleDevice(device, serviceUuid);
  } catch (error) {
    if (!scaleNotifyCharacteristic) {
      connectionStatus = "disconnected";
      notifyListeners();
    }
    throw error;
  }
};

export const disconnectBluetoothScale = async ({ immediate = false } = {}) => {
  manualDisconnectRequested = true;
  clearPendingReconnect();
  abortAdvertisementWatch();

  if (immediate) {
    if (scaleNotifyCharacteristic) {
      try {
        Promise.resolve(scaleNotifyCharacteristic.stopNotifications()).catch(
          () => {},
        );
      } catch (_) {
        // Ignore synchronous stopNotifications failure on close.
      }
    }
    if (scaleDevice?.gatt?.connected) {
      try {
        await scaleDevice.gatt.disconnect();
      } catch (_) {
        // Ignore disconnect errors while closing app.
      }
    }
  } else {
    if (scaleNotifyCharacteristic) {
      try {
        await scaleNotifyCharacteristic.stopNotifications();
      } catch (_) {
        // Ignore stopNotifications failure when already disconnected.
      }
    }

    if (scaleDevice?.gatt?.connected) {
      try {
        await scaleDevice.gatt.disconnect();
      } catch (_) {
        // Ignore disconnect errors while tearing down connection.
      }
    }
  }

  scaleNotifyCharacteristic = null;
  scaleWriteCharacteristic = null;
  weightBuffer = "";
  connectionStatus = "disconnected";
  notifyListeners();
};

export const sendBluetoothScaleCommand = async (command) => {
  if (!scaleWriteCharacteristic) {
    throw new Error(
      "Connected Bluetooth scale does not support sending tare commands.",
    );
  }

  if (!/^[a-z]$/i.test(command)) {
    throw new Error("The tare command must be a single letter.");
  }

  const bytes = new TextEncoder().encode(command);
  if (scaleWriteCharacteristic.properties?.writeWithoutResponse) {
    await scaleWriteCharacteristic.writeValueWithoutResponse(bytes);
  } else {
    await scaleWriteCharacteristic.writeValue(bytes);
  }
};
