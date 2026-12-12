import {
  AppConstants,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "./localStorage";

const ESC = "\x1B";
const GS = "\x1D";
const PRINTER_SERVICES = [0xffe0, 0xfff0, 0x18f0];
export const BLUETOOTH_SPP_PRINTER_UUID = "00001101-0000-1000-8000-00805f9b34fb";
const SPP_SERIAL_SETTINGS = {
  baudRate: 9600,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
};
const MAX_STORED_DEVICES = 10;
const RECONNECT_DELAYS_MS = [1500, 3000, 5000];

let printerDevice = null;
let printerCharacteristic = null;
let sppPort = null;
let sppWriter = null;
let sppPrinterName = "";
let sppPrinterId = "";
let sppDisconnectPromise = null;
let connectionStatus = "disconnected";
let manualDisconnectRequested = false;
let reconnectTimerId = null;
let autoConnectPromise = null;
let activeWatchAbortController = null;

const listeners = new Set();
const devicesWithDisconnectListener = new WeakSet();
const portsWithDisconnectListener = new WeakSet();
const deviceServiceMap = new WeakMap();

const isSppServiceUuid = (serviceUuid) => {
  if (typeof serviceUuid !== "string") return false;
  const normalized = serviceUuid.trim().toLowerCase();
  return normalized === "spp" || normalized === BLUETOOTH_SPP_PRINTER_UUID;
};

const isSppPrinterEntry = (entry) =>
  entry?.transport === "spp" || isSppServiceUuid(entry?.serviceUuid);

export const isWebBluetoothPrinterSupported = () =>
  typeof navigator !== "undefined" &&
  "bluetooth" in navigator &&
  typeof navigator.bluetooth?.requestDevice === "function";

export const isBluetoothSppPrinterSupported = () =>
  typeof navigator !== "undefined" &&
  "serial" in navigator &&
  typeof navigator.serial?.requestPort === "function";

export const isBluetoothPrinterSupported = () =>
  isWebBluetoothPrinterSupported() || isBluetoothSppPrinterSupported();

export const isBluetoothAutoReconnectSupported = () =>
  isWebBluetoothPrinterSupported() &&
  typeof navigator.bluetooth?.getDevices === "function";

export const isBluetoothSppAutoReconnectSupported = () =>
  isBluetoothSppPrinterSupported() &&
  typeof navigator.serial?.getPorts === "function";

const normalizeStoredDevice = (item) => {
  if (!item || typeof item !== "object") return null;
  const id = typeof item.id === "string" ? item.id.trim() : "";
  const rawName = typeof item.rawName === "string" ? item.rawName.trim() : "";
  const name = typeof item.name === "string" ? item.name.trim() : "";
  if (!id && !name && !rawName) return null;
  const transport = isSppPrinterEntry(item) ? "spp" : "ble";

  return {
    id,
    rawName: rawName || (name && name !== "Bluetooth Printer" ? name : ""),
    name: name || rawName || "Bluetooth Printer",
    serviceUuid: item.serviceUuid ?? null,
    transport,
    bluetoothServiceClassId:
      typeof item.bluetoothServiceClassId === "string" &&
      item.bluetoothServiceClassId.trim()
        ? item.bluetoothServiceClassId.trim()
        : transport === "spp"
          ? BLUETOOTH_SPP_PRINTER_UUID
          : null,
    vendorId: Number.isInteger(item.vendorId) ? item.vendorId : null,
    productId: Number.isInteger(item.productId) ? item.productId : null,
    portIndex: Number.isInteger(item.portIndex) ? item.portIndex : null,
    autoConnect: item.autoConnect !== false,
    lastConnectedAt:
      typeof item.lastConnectedAt === "string"
        ? item.lastConnectedAt
        : new Date(0).toISOString(),
  };
};

export const getStoredDeviceKey = (device) => device?.id || device?.name || "";

const matchesDeviceKey = (item, key) => {
  if (!item || !key) return false;
  return item.id ? item.id === key : item.name === key;
};

export const getStoredBluetoothDevices = () => {
  const raw = getItemFromLocalStorage(AppConstants.bluetoothDevices);
  if (!Array.isArray(raw)) return [];

  return raw
    .map(normalizeStoredDevice)
    .filter(Boolean)
    .sort(
      (a, b) =>
        new Date(b.lastConnectedAt).getTime() -
        new Date(a.lastConnectedAt).getTime(),
    );
};

const persistStoredBluetoothDevices = (devices) => {
  setItemToLocalStorage(
    AppConstants.bluetoothDevices,
    devices.slice(0, MAX_STORED_DEVICES),
  );
};

const isBleConnected = () =>
  Boolean(printerCharacteristic && printerDevice?.gatt?.connected);

const isSppConnected = () => Boolean(sppPort && sppWriter);

export const getBluetoothPrinterState = () => {
  const bleConnected = isBleConnected();
  const sppConnected = isSppConnected();
  const connected = bleConnected || sppConnected;
  return {
    connected,
    status: connected ? "connected" : connectionStatus,
    deviceName: bleConnected
      ? printerDevice?.name || "Bluetooth Printer"
      : sppConnected
        ? sppPrinterName || "Bluetooth Printer (SPP)"
        : "",
    deviceId: bleConnected
      ? printerDevice?.id || ""
      : sppConnected
        ? sppPrinterId || ""
        : "",
    transport: bleConnected ? "ble" : sppConnected ? "spp" : null,
    storedDevices: getStoredBluetoothDevices(),
  };
};

const notifyListeners = () => {
  const snapshot = getBluetoothPrinterState();
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (_) {
      // Isolate subscriber errors so state updates reach every listener.
    }
  });
};

export const subscribeBluetoothPrinter = (listener) => {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  listener(getBluetoothPrinterState());
  return () => {
    listeners.delete(listener);
  };
};

const saveStoredBluetoothDevice = ({
  id = "",
  rawName = "",
  name = "",
  serviceUuid = null,
  transport = "ble",
  bluetoothServiceClassId = null,
  vendorId = null,
  productId = null,
  portIndex = null,
  autoConnect = true,
}) => {
  const normalized = normalizeStoredDevice({
    id,
    rawName,
    name: name || rawName || "Bluetooth Printer",
    serviceUuid,
    transport,
    bluetoothServiceClassId,
    vendorId,
    productId,
    portIndex,
    autoConnect,
    lastConnectedAt: new Date().toISOString(),
  });
  if (!normalized) return;

  const existing = getStoredBluetoothDevices().filter((item) => {
    if (normalized.id && item.id) {
      return item.id !== normalized.id;
    }
    return item.name !== normalized.name;
  });

  persistStoredBluetoothDevices([normalized, ...existing]);
};

export const setBluetoothDeviceAutoConnect = (deviceKey, autoConnect) => {
  const devices = getStoredBluetoothDevices();
  const updated = devices.map((item) =>
    matchesDeviceKey(item, deviceKey)
      ? { ...item, autoConnect: Boolean(autoConnect) }
      : item,
  );
  persistStoredBluetoothDevices(updated);
  notifyListeners();
};

export const getStoredBluetoothPrinterKey = (item) =>
  item?.deviceId || item?.id || item?.selectedPrinter || item?.name || "";

export const normalizeBluetoothPrinterSettings = (
  dbSettings,
  storedDevices = getStoredBluetoothDevices(),
) => {
  const source =
    dbSettings && typeof dbSettings === "object" ? dbSettings : null;
  const primaryStored =
    Array.isArray(storedDevices) && storedDevices.length > 0
      ? storedDevices[0]
      : null;

  const selectedPrinter =
    typeof source?.selectedPrinter === "string"
      ? source.selectedPrinter.trim()
      : primaryStored?.name || "";
  const matchedStored =
    Array.isArray(storedDevices) && selectedPrinter
      ? storedDevices.find(
          (item) =>
            (source?.deviceId && item.id === source.deviceId) ||
            item.name === selectedPrinter ||
            item.rawName === selectedPrinter,
        )
      : null;

  const deviceId =
    typeof source?.deviceId === "string"
      ? source.deviceId.trim()
      : matchedStored?.id || (!source ? primaryStored?.id || "" : "");
  const serviceUuid =
    source?.serviceUuid ??
    matchedStored?.serviceUuid ??
    (!source ? primaryStored?.serviceUuid ?? null : null);
  const autoConnect =
    typeof source?.autoConnect === "boolean"
      ? source.autoConnect
      : matchedStored
        ? matchedStored.autoConnect !== false
        : primaryStored
          ? primaryStored.autoConnect !== false
          : true;

  return {
    selectedPrinter,
    deviceId,
    serviceUuid,
    autoConnect,
  };
};

export const toDbBluetoothPrinterSettings = (settings = {}) => ({
  selectedPrinter:
    typeof settings?.selectedPrinter === "string"
      ? settings.selectedPrinter.trim()
      : "",
  deviceId:
    typeof settings?.deviceId === "string" ? settings.deviceId.trim() : "",
  serviceUuid: settings?.serviceUuid ?? null,
  autoConnect:
    typeof settings?.autoConnect === "boolean" ? settings.autoConnect : true,
});

export const saveSelectedBluetoothPrinter = ({
  selectedPrinter = "",
  deviceId = "",
  serviceUuid = null,
  autoConnect = true,
} = {}) => {
  const normalizedName =
    typeof selectedPrinter === "string" ? selectedPrinter.trim() : "";
  const normalizedId =
    typeof deviceId === "string" ? deviceId.trim() : "";
  const existing = getStoredBluetoothDevices();
  const matched = existing.find(
    (item) =>
      (normalizedId && item.id === normalizedId) ||
      (normalizedName &&
        (item.name === normalizedName || item.rawName === normalizedName)),
  );

  if (!normalizedName && !normalizedId && !matched) {
    return null;
  }

  const nextEntry = normalizeStoredDevice({
    id: normalizedId || matched?.id || "",
    rawName: matched?.rawName || normalizedName || "",
    name: normalizedName || matched?.name || "Bluetooth Printer",
    serviceUuid: serviceUuid ?? matched?.serviceUuid ?? null,
    transport: isSppPrinterEntry({ serviceUuid }) || isSppPrinterEntry(matched)
      ? "spp"
      : "ble",
    bluetoothServiceClassId: matched?.bluetoothServiceClassId ?? null,
    vendorId: matched?.vendorId ?? null,
    productId: matched?.productId ?? null,
    portIndex: matched?.portIndex ?? null,
    autoConnect: Boolean(autoConnect),
    lastConnectedAt: new Date().toISOString(),
  });
  if (!nextEntry) return null;

  const remaining = existing.filter((item) => {
    if (nextEntry.id && item.id) {
      return item.id !== nextEntry.id;
    }
    return item.name !== nextEntry.name;
  });

  persistStoredBluetoothDevices([nextEntry, ...remaining]);
  notifyListeners();
  return nextEntry;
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

export const removeStoredBluetoothDevice = async (deviceKey) => {
  const activeKey = printerDevice ? getStoredDeviceKey(printerDevice) : "";
  if (activeKey && activeKey === deviceKey) {
    await disconnectBluetoothPrinter();
  }

  const remaining = getStoredBluetoothDevices().filter(
    (item) => !matchesDeviceKey(item, deviceKey),
  );
  persistStoredBluetoothDevices(remaining);
  notifyListeners();
};

export const getPrinterName = () => {
  if (isBleConnected()) {
    return printerDevice?.name || "Bluetooth Printer";
  }
  if (isSppConnected()) {
    return sppPrinterName || "Bluetooth Printer (SPP)";
  }
  return "";
};

const findWritableCharacteristic = async (server, preferredServiceUuid = null) => {
  const candidateServices = [
    preferredServiceUuid,
    ...PRINTER_SERVICES,
  ].filter(
    (uuid, index, list) =>
      uuid !== null && uuid !== undefined && list.indexOf(uuid) === index,
  );

  for (const serviceUuid of candidateServices) {
    try {
      const service = await server.getPrimaryService(serviceUuid);
      const characteristics = await service.getCharacteristics();
      const characteristic =
        characteristics.find((item) => item.properties.write) ||
        characteristics.find((item) => item.properties.writeWithoutResponse) ||
        null;
      if (characteristic) {
        return { characteristic, serviceUuid };
      }
    } catch (_) {
      // Try the next common ESC/POS printer service.
    }
  }

  if (typeof server.getPrimaryServices === "function") {
    try {
      const services = await server.getPrimaryServices();
      for (const service of services || []) {
        try {
          const characteristics = await service.getCharacteristics();
          const characteristic =
            characteristics.find((item) => item.properties.write) ||
            characteristics.find((item) => item.properties.writeWithoutResponse) ||
            null;
          if (characteristic) {
            return {
              characteristic,
              serviceUuid: service.uuid ?? null,
            };
          }
        } catch (_) {
          // Continue checking remaining primary GATT services.
        }
      }
    } catch (_) {
      // Ignore if primary service enumeration is unavailable.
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

  const stored = getStoredBluetoothDevices().find(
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
    if (manualDisconnectRequested || printerDevice !== device) {
      connectionStatus = "disconnected";
      notifyListeners();
      return;
    }

    try {
      await connectToBluetoothDevice(device, serviceUuid);
    } catch (_) {
      scheduleReconnect(device, serviceUuid, attempt + 1);
    }
  }, RECONNECT_DELAYS_MS[attempt]);
};

const attachDisconnectListener = (device) => {
  if (devicesWithDisconnectListener.has(device)) return;
  devicesWithDisconnectListener.add(device);

  device.addEventListener("gattserverdisconnected", () => {
    if (printerDevice !== device) return;
    printerCharacteristic = null;
    connectionStatus = "disconnected";
    notifyListeners();

    if (!manualDisconnectRequested) {
      scheduleReconnect(device, deviceServiceMap.get(device) ?? null, 0);
    }
  });
};

const connectToBluetoothDevice = async (
  device,
  preferredServiceUuid = null,
  options = {},
) => {
  const server = await device.gatt.connect();
  if (manualDisconnectRequested) {
    if (device.gatt?.connected) {
      await device.gatt.disconnect();
    }
    throw new Error("Bluetooth connection cancelled.");
  }

  const found = await findWritableCharacteristic(server, preferredServiceUuid);
  if (manualDisconnectRequested) {
    if (device.gatt?.connected) {
      await device.gatt.disconnect();
    }
    throw new Error("Bluetooth connection cancelled.");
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
      "The printer was connected, but no writable GATT characteristic was found.",
    );
  }

  printerDevice = device;
  printerCharacteristic = found.characteristic;
  manualDisconnectRequested = false;
  connectionStatus = "connected";
  deviceServiceMap.set(device, found.serviceUuid);
  attachDisconnectListener(device);

  saveStoredBluetoothDevice({
    id: device.id || "",
    rawName: device.name || "",
    name: device.name || "Bluetooth Printer",
    serviceUuid: found.serviceUuid,
    autoConnect:
      typeof options?.autoConnect === "boolean" ? options.autoConnect : true,
  });

  notifyListeners();
  return device.name || "Bluetooth Printer";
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
        const name = await connectToBluetoothDevice(device, serviceUuid);
        resolve(name);
      } catch (err) {
        reject(err);
      }
    };

    const timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Timed out waiting for Bluetooth printer advertisement."));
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

const getScalePortIndex = () => {
  const scaleConfig = getItemFromLocalStorage(AppConstants.serialScale);
  if (!scaleConfig || typeof scaleConfig !== "object") return null;
  return Number.isInteger(scaleConfig.portIndex) ? scaleConfig.portIndex : null;
};

const findMatchingSppPorts = (permittedPorts, stored = {}) => {
  if (!Array.isArray(permittedPorts) || permittedPorts.length === 0) {
    return [];
  }

  const scalePortIndex = getScalePortIndex();
  const hasScaleConfig = Boolean(getItemFromLocalStorage(AppConstants.serialScale));
  const candidatePorts = permittedPorts.filter(
    (_, idx) => idx !== scalePortIndex || idx === stored.portIndex,
  );

  if (
    Number.isInteger(stored.portIndex) &&
    stored.portIndex >= 0 &&
    stored.portIndex < permittedPorts.length &&
    stored.portIndex !== scalePortIndex
  ) {
    return [permittedPorts[stored.portIndex]];
  }

  // Do not hijack the weighing scale's serial port when the printer does not
  // yet have a dedicated portIndex on a single-port serial list.
  if (hasScaleConfig && candidatePorts.length <= 1 && !Number.isInteger(stored.portIndex)) {
    return [];
  }

  const targetBtUuid =
    typeof stored.bluetoothServiceClassId === "string" &&
    stored.bluetoothServiceClassId.trim()
      ? stored.bluetoothServiceClassId.trim().toLowerCase()
      : null;
  const hasUsbIds =
    Number.isInteger(stored.vendorId) || Number.isInteger(stored.productId);

  const matches = candidatePorts.filter((port) => {
    const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
    if (targetBtUuid && info.bluetoothServiceClassId) {
      return (
        String(info.bluetoothServiceClassId).trim().toLowerCase() ===
        targetBtUuid
      );
    }
    if (hasUsbIds) {
      return (
        (stored.vendorId === null || info.usbVendorId === stored.vendorId) &&
        (stored.productId === null || info.usbProductId === stored.productId)
      );
    }
    return false;
  });

  if (matches.length > 0) return matches;

  // On Windows some Bluetooth SPP COM ports return empty getInfo(); match the
  // single remaining non-scale port when USB IDs were not stored.
  if (!hasUsbIds && candidatePorts.length === 1) {
    return candidatePorts;
  }

  return [];
};

const requestBluetoothSppPort = async () => {
  try {
    return await navigator.serial.requestPort({
      allowedBluetoothServiceClassIds: [BLUETOOTH_SPP_PRINTER_UUID],
    });
  } catch (error) {
    if (error?.name === "AbortError" || error?.name === "NotFoundError") {
      throw error;
    }
    return await navigator.serial.requestPort();
  }
};

const closeSppPrinterConnection = async () => {
  if (sppDisconnectPromise) return sppDisconnectPromise;
  const activePort = sppPort;
  const activeWriter = sppWriter;
  sppPort = null;
  sppWriter = null;
  sppPrinterName = "";
  sppPrinterId = "";

  if (!activePort && !activeWriter) return;

  sppDisconnectPromise = (async () => {
    try {
      if (activeWriter && typeof activeWriter.releaseLock === "function") {
        activeWriter.releaseLock();
      }
      if (activePort && typeof activePort.close === "function") {
        await activePort.close();
      }
    } catch (_) {
      // Ignore close cleanup errors on already closed ports.
    }
  })().finally(() => {
    sppDisconnectPromise = null;
  });

  return sppDisconnectPromise;
};

const attachSppDisconnectListener = (port) => {
  if (
    !port ||
    typeof port.addEventListener !== "function" ||
    portsWithDisconnectListener.has(port)
  ) {
    return;
  }
  portsWithDisconnectListener.add(port);
  port.addEventListener("disconnect", () => {
    if (sppPort !== port) return;
    sppPort = null;
    sppWriter = null;
    sppPrinterName = "";
    sppPrinterId = "";
    connectionStatus = "disconnected";
    notifyListeners();
  });
};

const openSppPrinterPort = async (port, options = {}) => {
  if (sppDisconnectPromise) await sppDisconnectPromise;
  if (printerDevice?.gatt?.connected) {
    await printerDevice.gatt.disconnect();
  }
  printerCharacteristic = null;
  if (sppPort && sppPort !== port) {
    await closeSppPrinterConnection();
  }

  if (!sppPort) {
    await port.open(SPP_SERIAL_SETTINGS);
  }

  const writer =
    sppWriter ||
    (port.writable && typeof port.writable.getWriter === "function"
      ? port.writable.getWriter()
      : null);
  if (!writer) {
    if (typeof port.close === "function") {
      try {
        await port.close();
      } catch (_) {
        // Ignore cleanup close error.
      }
    }
    throw new Error("Bluetooth SPP printer port is not writable.");
  }

  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const bluetoothServiceClassId =
    typeof info.bluetoothServiceClassId === "string" &&
    info.bluetoothServiceClassId.trim()
      ? info.bluetoothServiceClassId.trim()
      : BLUETOOTH_SPP_PRINTER_UUID;
  const vendorId = Number.isInteger(info.usbVendorId) ? info.usbVendorId : null;
  const productId = Number.isInteger(info.usbProductId)
    ? info.usbProductId
    : null;
  const resolvedName =
    typeof options.deviceName === "string" && options.deviceName.trim()
      ? options.deviceName.trim()
      : "Bluetooth Printer (SPP)";
  const resolvedId =
    typeof options.deviceId === "string" && options.deviceId.trim()
      ? options.deviceId.trim()
      : `spp:${bluetoothServiceClassId}:${vendorId ?? "bt"}:${productId ?? "0"}`;

  let portIndex = Number.isInteger(options.portIndex)
    ? options.portIndex
    : null;
  if (
    portIndex === null &&
    typeof navigator.serial?.getPorts === "function"
  ) {
    try {
      const permittedPorts = await navigator.serial.getPorts();
      if (Array.isArray(permittedPorts)) {
        const idx = permittedPorts.indexOf(port);
        if (idx >= 0) portIndex = idx;
      }
    } catch (_) {
      // Optional portIndex lookup.
    }
  }

  sppPort = port;
  sppWriter = writer;
  sppPrinterName = resolvedName;
  sppPrinterId = resolvedId;
  manualDisconnectRequested = false;
  connectionStatus = "connected";
  attachSppDisconnectListener(port);

  saveStoredBluetoothDevice({
    id: resolvedId,
    rawName: resolvedName,
    name: resolvedName,
    serviceUuid: BLUETOOTH_SPP_PRINTER_UUID,
    transport: "spp",
    bluetoothServiceClassId,
    vendorId,
    productId,
    portIndex,
    autoConnect:
      typeof options?.autoConnect === "boolean" ? options.autoConnect : true,
  });

  notifyListeners();
  return resolvedName;
};

export const getSavedPrinterCompatibility = async (targetPrinter) => {
  const targetId =
    typeof targetPrinter === "object" && targetPrinter !== null
      ? (targetPrinter.deviceId || targetPrinter.id || "").trim()
      : "";
  const targetName =
    typeof targetPrinter === "string"
      ? targetPrinter.trim()
      : typeof targetPrinter === "object" && targetPrinter !== null
        ? (
            targetPrinter.selectedPrinter ||
            targetPrinter.rawName ||
            targetPrinter.name ||
            ""
          ).trim()
        : "";

  if (!targetId && !targetName) {
    return { compatible: false, reason: "no_printer_selected" };
  }

  if (
    typeof targetPrinter === "object" &&
    targetPrinter !== null &&
    isSppPrinterEntry(targetPrinter)
  ) {
    if (!isBluetoothSppAutoReconnectSupported()) {
      return { compatible: false, reason: "unsupported" };
    }
    const permittedPorts = await navigator.serial.getPorts();
    const matches = findMatchingSppPorts(permittedPorts, targetPrinter);
    if (matches.length === 0) {
      return { compatible: false, reason: "not_paired" };
    }
    return {
      compatible: true,
      reason: "compatible",
      transport: "spp",
      port: matches[0],
    };
  }

  if (!isBluetoothAutoReconnectSupported()) {
    return { compatible: false, reason: "unsupported" };
  }

  const permittedDevices = await navigator.bluetooth.getDevices();
  const matched = findPermittedDevice(permittedDevices || [], {
    id: targetId,
    name: targetName,
  });
  if (!matched) {
    return { compatible: false, reason: "not_paired" };
  }

  return {
    compatible: true,
    reason: "compatible",
    transport: "ble",
    device: matched,
  };
};

export const autoConnectBluetoothPrinter = async ({
  timeoutMs = 5000,
  selectedPrinter = "",
  deviceId = "",
  serviceUuid = null,
  transport = null,
  autoConnect,
} = {}) => {
  const targetName =
    typeof selectedPrinter === "string" ? selectedPrinter.trim() : "";
  const targetId = typeof deviceId === "string" ? deviceId.trim() : "";

  if (isBleConnected() || isSppConnected()) {
    const activeId = isBleConnected() ? printerDevice?.id || "" : sppPrinterId;
    const activeName = getPrinterName();
    const matchesCurrent =
      (!targetId && !targetName) ||
      (targetId && activeId === targetId) ||
      (targetName && activeName === targetName);
    if (matchesCurrent) {
      return {
        connected: true,
        alreadyConnected: true,
        name: activeName,
        id: activeId,
      };
    }
  }

  if (autoConnect === false) {
    return null;
  }

  if (autoConnectPromise) {
    return autoConnectPromise;
  }

  manualDisconnectRequested = false;

  const allStoredDevices = getStoredBluetoothDevices();
  let candidateStoredDevices = [];

  if (targetId || targetName) {
    const matchedStored = allStoredDevices.find(
      (item) =>
        (targetId && item.id === targetId) ||
        (targetName &&
          (item.name === targetName || item.rawName === targetName)),
    );
    if (matchedStored) {
      const shouldConnect =
        typeof autoConnect === "boolean"
          ? autoConnect
          : matchedStored.autoConnect !== false;
      if (shouldConnect) {
        candidateStoredDevices = [matchedStored];
      }
    } else if (autoConnect !== false) {
      const inferredTransport =
        transport === "spp" || isSppServiceUuid(serviceUuid) ? "spp" : "ble";
      candidateStoredDevices = [
        {
          id: targetId,
          rawName: targetName,
          name: targetName || "Bluetooth Printer",
          serviceUuid: serviceUuid ?? null,
          transport: inferredTransport,
          bluetoothServiceClassId:
            inferredTransport === "spp" ? BLUETOOTH_SPP_PRINTER_UUID : null,
          autoConnect: true,
        },
      ];
    }
  } else {
    candidateStoredDevices = allStoredDevices.filter(
      (item) => item.autoConnect !== false,
    );
  }

  if (candidateStoredDevices.length === 0) {
    return null;
  }

  const hasBleCandidate = candidateStoredDevices.some(
    (item) => !isSppPrinterEntry(item),
  );
  const hasSppCandidate = candidateStoredDevices.some((item) =>
    isSppPrinterEntry(item),
  );

  if (
    (!hasBleCandidate || !isBluetoothAutoReconnectSupported()) &&
    (!hasSppCandidate || !isBluetoothSppAutoReconnectSupported())
  ) {
    return null;
  }

  connectionStatus = "reconnecting";
  notifyListeners();

  autoConnectPromise = (async () => {
    try {
      const permittedBleDevices =
        hasBleCandidate && isBluetoothAutoReconnectSupported()
          ? await navigator.bluetooth.getDevices()
          : [];
      const permittedSppPorts =
        hasSppCandidate && isBluetoothSppAutoReconnectSupported()
          ? await navigator.serial.getPorts()
          : [];

      for (const stored of candidateStoredDevices) {
        if (manualDisconnectRequested) break;

        if (isSppPrinterEntry(stored)) {
          const matchingPorts = findMatchingSppPorts(permittedSppPorts, stored);
          if (matchingPorts.length === 0) continue;

          try {
            const name = await openSppPrinterPort(matchingPorts[0], {
              deviceId: stored.id,
              deviceName: stored.rawName || stored.name,
              autoConnect:
                typeof autoConnect === "boolean"
                  ? autoConnect
                  : stored.autoConnect !== false,
            });
            return {
              connected: true,
              alreadyConnected: false,
              name,
              id: sppPrinterId || stored.id || "",
            };
          } catch (_) {
            // Try remaining candidates.
          }
          continue;
        }

        const bluetoothDevice = findPermittedDevice(
          permittedBleDevices || [],
          stored,
        );
        if (!bluetoothDevice) continue;

        try {
          const name = await connectToBluetoothDevice(
            bluetoothDevice,
            stored.serviceUuid,
            {
              autoConnect:
                typeof autoConnect === "boolean"
                  ? autoConnect
                  : stored.autoConnect !== false,
            },
          );
          return {
            connected: true,
            alreadyConnected: false,
            name,
            id: bluetoothDevice.id || stored.id || "",
          };
        } catch (_) {
          // If direct GATT reconnect fails, wait briefly for an advertisement.
          if (typeof bluetoothDevice.watchAdvertisements === "function") {
            try {
              const name = await waitForAdvertisementAndConnect(
                bluetoothDevice,
                stored.serviceUuid,
                timeoutMs,
              );
              return {
                connected: true,
                alreadyConnected: false,
                name,
                id: bluetoothDevice.id || stored.id || "",
              };
            } catch (_) {
              // Try the next stored device.
            }
          }
        }
      }

      if (!isBleConnected() && !isSppConnected()) {
        connectionStatus = "disconnected";
        notifyListeners();
      }
      return null;
    } catch (_) {
      if (!isBleConnected() && !isSppConnected()) {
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

export const connectBluetoothPrinter = async (options = {}) => {
  const {
    deviceId = "",
    deviceName = "",
    serviceUuid = null,
    transport = null,
    forcePicker = false,
    autoConnect,
  } = options;
  const isSppTarget = transport === "spp" || isSppServiceUuid(serviceUuid);

  if (isSppTarget && !isBluetoothSppPrinterSupported()) {
    throw new Error(
      "Classic Bluetooth SPP printer pairing requires Chrome or Edge.",
    );
  }
  if (!isSppTarget && !isWebBluetoothPrinterSupported()) {
    throw new Error(
      "Bluetooth printing is not supported in this browser. Use Chrome or Edge over HTTPS.",
    );
  }

  const isRequestedPrinterConnected =
    (isBleConnected() || isSppConnected()) &&
    Boolean(deviceId || deviceName) &&
    (deviceId
      ? (isBleConnected() ? printerDevice.id : sppPrinterId) === deviceId
      : getPrinterName() === deviceName);

  if (isRequestedPrinterConnected) {
    return getPrinterName();
  }

  clearPendingReconnect();
  abortAdvertisementWatch();
  manualDisconnectRequested = false;

  if (isSppTarget) {
    if (
      (deviceId || deviceName) &&
      !forcePicker &&
      isBluetoothSppAutoReconnectSupported()
    ) {
      connectionStatus = "connecting";
      notifyListeners();

      try {
        const permittedPorts = await navigator.serial.getPorts();
        const storedMatch = getStoredBluetoothDevices().find(
          (item) =>
            (deviceId && item.id === deviceId) ||
            (deviceName &&
              (item.name === deviceName || item.rawName === deviceName)),
        );
        const matches = findMatchingSppPorts(permittedPorts, storedMatch || {});
        if (matches.length === 0) {
          throw new Error(
            "Saved printer is unavailable or no longer permitted. Use the printer setup button to pair it again.",
          );
        }

        return await openSppPrinterPort(matches[0], {
          deviceId: deviceId || storedMatch?.id || "",
          deviceName: deviceName || storedMatch?.name || "",
          autoConnect,
        });
      } catch (error) {
        if (!isBleConnected() && !isSppConnected()) {
          connectionStatus = "disconnected";
          notifyListeners();
        }
        throw error;
      }
    }

    connectionStatus = "connecting";
    notifyListeners();

    try {
      const port = await requestBluetoothSppPort();
      return await openSppPrinterPort(port, {
        deviceId,
        deviceName,
        autoConnect,
      });
    } catch (error) {
      if (!isBleConnected() && !isSppConnected()) {
        connectionStatus = "disconnected";
        notifyListeners();
      }
      throw error;
    }
  }

  if (sppPort) {
    await closeSppPrinterConnection();
  }

  if (
    (deviceId || deviceName) &&
    !forcePicker &&
    isBluetoothAutoReconnectSupported()
  ) {
    connectionStatus = "connecting";
    notifyListeners();

    try {
      const permittedDevices = await navigator.bluetooth.getDevices();
      const matched = findPermittedDevice(permittedDevices || [], {
        id: deviceId,
        name: deviceName,
      });
      if (!matched) {
        throw new Error(
          "Saved printer is unavailable or no longer permitted. Use the printer setup button to pair it again.",
        );
      }

      return await connectToBluetoothDevice(matched, serviceUuid, {
        autoConnect,
      });
    } catch (error) {
      if (!isBleConnected() && !isSppConnected()) {
        connectionStatus = "disconnected";
        notifyListeners();
      }
      throw error;
    }
  }

  connectionStatus = "connecting";
  notifyListeners();

  try {
    const requestOptions = deviceName
      ? {
          filters: [{ name: deviceName }],
          optionalServices: PRINTER_SERVICES,
        }
      : {
          acceptAllDevices: true,
          optionalServices: PRINTER_SERVICES,
        };

    const device = await navigator.bluetooth.requestDevice(requestOptions);
    return await connectToBluetoothDevice(device, serviceUuid, {
      autoConnect,
    });
  } catch (error) {
    if (!isBleConnected() && !isSppConnected()) {
      connectionStatus = "disconnected";
      notifyListeners();
    }
    throw error;
  }
};

export const disconnectBluetoothPrinter = async () => {
  manualDisconnectRequested = true;
  clearPendingReconnect();
  abortAdvertisementWatch();

  if (printerDevice?.gatt?.connected) {
    await printerDevice.gatt.disconnect();
  }
  printerCharacteristic = null;
  await closeSppPrinterConnection();
  connectionStatus = "disconnected";
  notifyListeners();
};

const writeCharacteristic = async (bytes) => {
  if (isSppConnected()) {
    await sppWriter.write(bytes);
    return;
  }

  if (!printerCharacteristic) {
    throw new Error("Printer is not connected.");
  }

  if (printerCharacteristic.properties.writeWithoutResponse) {
    await printerCharacteristic.writeValueWithoutResponse(bytes);
  } else {
    await printerCharacteristic.writeValue(bytes);
  }
};

const writeInChunks = async (bytes, chunkSize = 20) => {
  if (isSppConnected()) {
    await sppWriter.write(bytes);
    return;
  }

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    await writeCharacteristic(bytes.slice(offset, offset + chunkSize));
  }
};

const textLine = (text, width = 32) => {
  const value = String(text ?? "");
  return value.length > width ? value.slice(0, width) : value;
};

const labelValue = (label, value, width = 32, labelWidth = 16) => {
  const left = `${String(label).padEnd(labelWidth)}:`;
  const valueWidth = Math.max(0, width - left.length - 1);
  const right = String(value ?? "").slice(0, valueWidth);
  const spaces = width - left.length - right.length;
  return `${left}${" ".repeat(spaces)}${right}`;
};

export const printMilkReceipt = async ({
  dairyName,
  receiptSerialNo = 0,
  deviceCode,
  memberCode,
  memberName,
  milkType,
  analyzerMode = "MANUAL",
  weightMode = "MANUAL",
  date,
  time,
  shift,
  fat,
  snf,
  qty,
  rate,
  incentive,
  totalAmount,
  isEdited = false,
  isDuplicateReceipt = false,
}) => {
  if (!isBleConnected() && !isSppConnected()) {
    throw new Error("Connect a Bluetooth printer before printing.");
  }

  const amount = Number(qty || 0) * Number(rate || 0);
  const suppliedTotal = Number(totalAmount);
  const grandTotal =
    Number.isFinite(suppliedTotal) && suppliedTotal > 0
      ? suppliedTotal
      : amount + Number(incentive || 0);
  const analyzerModeLabel =
    analyzerMode === "AUTO" ? " Auto " : "Manual";
  const weightModeLabel = weightMode === "AUTO" ? " Auto " : "Manual";
  const printedAt = new Date();
  const printedDate = printedAt.toLocaleDateString("en-GB");
  const printedTime = [
    String(printedAt.getHours()).padStart(2, "0"),
    String(printedAt.getMinutes()).padStart(2, "0"),
    String(printedAt.getSeconds()).padStart(2, "0"),
  ].join(":");
  const formattedMemberCode =
    memberCode === undefined || memberCode === null || memberCode === ""
      ? ""
      : String(memberCode).padStart(4, "0");
  const receiptTitle = `${isDuplicateReceipt ? "Duplicate" : "Collection"} Receipt-${String(
    receiptSerialNo
  ).padStart(4, "0")}`;

  const receipt =
    `${ESC}@` +
    `${ESC}a\x01` +
    `${ESC}E\x01${textLine(receiptTitle, 32)}${ESC}E\x00\n` +
    `${ESC}a\x00` +
    "--------------------------------\n" +
    `${textLine(`Date:${printedDate}    Time:${printedTime}`, 32)}\n` +

    `${textLine(dairyName || "MILK COLLECTION", 32)}\n` +
    `${textLine(`Device Code:${deviceCode || ""}`, 32)}\n` +
    "--------------------------------\n" +
    `${textLine(
      `${formattedMemberCode}:${memberName || ""}`,
      32
    )}\n` +
    `${textLine(`${date || ""}   ${time || ""}    ${shift || ""}`, 32)}\n` +
    "--------------------------------\n" +
    `${labelValue("Milk Type", milkType)}\n` +
    `${labelValue(`FAT (${analyzerModeLabel}) (%)`, `${Number(fat || 0).toFixed(1)}`, 32, 16)}\n` +
    `${labelValue(`SNF (${analyzerModeLabel}) (%)`, Number(snf || 0).toFixed(1), 32, 16)}\n` +
    `${labelValue(`Qty (${weightModeLabel}) (L)`, `${Number(qty || 0).toFixed(2)}`, 32, 16)}\n` +
    `${labelValue("Rate       (Rs.)", Number(rate || 0).toFixed(2))}\n` +
    `${labelValue("Amount     (Rs.)", amount.toFixed(2))}\n` +
    `${labelValue("Incentive  (Rs.)", Number(incentive || 0).toFixed(2))}\n` +
    "--------------------------------\n" +
    `${ESC}E\x01${labelValue("TOTAL      (Rs.)", grandTotal.toFixed(2), 32)}${ESC}E\x00\n` +
    "--------------------------------\n" +
    (isEdited
      ? `${ESC}a\x01${ESC}E\x01RECORD EDITED${ESC}E\x00\n--------------------------------\n`
      : "") +
    `${ESC}a\x01` +
    "Thank you\n\n" +
    `${GS}V\x00`;

  await writeInChunks(new TextEncoder().encode(receipt));
};
