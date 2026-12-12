import {
  AppConstants,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "./localStorage";

let scalePort = null;
let scaleReader = null;
let readTask = null;
let disconnectRequested = false;
let autoConnectPromise = null;
let disconnectPromise = null;
const listeners = new Set();
let scaleAccuracyMl = 100;
const DEFAULT_SERIAL_SETTINGS = {
  baudRate: 2400,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
};
export const BLUETOOTH_SPP_UUID = "00001101-0000-1000-8000-00805f9b34fb";
const DEFAULT_CONNECT_TIMEOUT_MS = 5000;
const SCALE_NOT_CONNECTED_MESSAGE =
  "Weighing scale not connected. Paired weighing scale is not available or gave no response.";

const notifyScaleListeners = (event = {}) => {
  const state = {
    connected: Boolean(scalePort),
    ...event,
  };
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch (_) {
      // Isolate subscriber errors so scale updates reach every listener.
    }
  });
};

export const isSerialScaleConnected = () => Boolean(scalePort);

export const subscribeSerialScale = (listener) => {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  listener({ connected: isSerialScaleConnected() });
  return () => {
    listeners.delete(listener);
  };
};

const normalizeScaleConfig = (config) => {
  if (!config || typeof config !== "object") return null;

  const serialSettings = normalizeSerialScaleSettings(config);
  return {
    vendorId: Number.isInteger(config.vendorId) ? config.vendorId : null,
    productId: Number.isInteger(config.productId) ? config.productId : null,
    bluetoothServiceClassId:
      typeof config.bluetoothServiceClassId === "string" &&
      config.bluetoothServiceClassId.trim()
        ? config.bluetoothServiceClassId.trim()
        : null,
    scaleName:
      typeof config.scaleName === "string" ? config.scaleName.trim() : "",
    portIndex: Number.isInteger(config.portIndex) ? config.portIndex : null,
    ...serialSettings,
    autoConnect: config.autoConnect === true,
  };
};

export const normalizeSerialScaleSettings = (settings = {}) => {
  const baudRate = parseInt(String(settings.baudRate ?? ""), 10);
  const dataBits = Number(settings.dataBits);
  const stopBits = Number(settings.stopBits ?? settings.stopBit);
  const parity = settings.parity ?? settings.parityBit;

  return {
    baudRate:
      Number.isFinite(baudRate) && baudRate > 0
        ? baudRate
        : DEFAULT_SERIAL_SETTINGS.baudRate,
    dataBits: dataBits === 7 || dataBits === 8 ? dataBits : 8,
    parity: ["none", "even", "odd"].includes(parity) ? parity : "none",
    stopBits: stopBits === 2 ? 2 : 1,
  };
};

export const normalizeWeighingScaleSettings = (settings = {}) => {
  const rawAccuracy = settings.accuracyMl ?? settings.accuracy;
  const parsedAccuracy = parseInt(String(rawAccuracy ?? ""), 10);

  return {
    ...normalizeSerialScaleSettings(settings),
    tareCommand:
      typeof settings.tareCommand === "string"
        ? settings.tareCommand === "" || /^[a-z]$/i.test(settings.tareCommand)
          ? settings.tareCommand
          : "T"
        : "T",
    autoTare:
      settings.autoTare === undefined || settings.autoTare === null
        ? true
        : settings.autoTare === true || settings.autoTare === "Y",
    accuracyMl: parsedAccuracy === 10 ? 10 : 100,
    selectedScale:
      typeof settings.selectedScale === "string"
        ? settings.selectedScale.trim()
        : "",
    autoConnect:
      settings.autoConnect === true || settings.autoConnect === "Y",
  };
};

export const toDbWeighingScaleSettings = (settings = {}, extra = {}) => {
  const normalized = normalizeWeighingScaleSettings(settings);
  const selectedScale =
    typeof extra.selectedScale === "string"
      ? extra.selectedScale.trim()
      : normalized.selectedScale;
  const autoConnect =
    typeof extra.autoConnect === "boolean"
      ? extra.autoConnect
      : normalized.autoConnect;

  return {
    baudRate: normalized.baudRate,
    dataBits: normalized.dataBits,
    parityBit: normalized.parity,
    stopBit: normalized.stopBits,
    autoTare: normalized.autoTare,
    tareCommand: normalized.tareCommand,
    accuracy: normalized.accuracyMl,
    selectedScale,
    autoConnect,
  };
};

export const setSerialScaleAccuracy = (accuracyMl) => {
  scaleAccuracyMl = Number(accuracyMl) === 10 ? 10 : 100;
};

export const formatScaleWeight = (weight, accuracyMl = scaleAccuracyMl) => {
  const numericWeight = Number(weight);
  if (Number(accuracyMl) === 100) {
    const [whole, fraction = ""] = String(numericWeight).split(".");
    return `${whole}.${fraction.charAt(0) || "0"}0`;
  }
  return numericWeight.toFixed(2);
};

export const getStoredSerialScaleConfig = () =>
  normalizeScaleConfig(getItemFromLocalStorage(AppConstants.serialScale));

export const getStoredSerialScaleSettings = () => {
  const savedSettings = getItemFromLocalStorage(
    AppConstants.serialScaleSettings
  );
  const savedScale = getItemFromLocalStorage(AppConstants.serialScale);
  return normalizeSerialScaleSettings({
    ...(savedScale || {}),
    ...(savedSettings || {}),
  });
};

export const setSerialScaleSettings = (settings) => {
  const normalized = normalizeSerialScaleSettings(settings);
  setItemToLocalStorage(AppConstants.serialScaleSettings, normalized);
  return normalized;
};

const saveSerialScaleConfig = (port, serialSettings, overrides = {}) => {
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const currentConfig = getStoredSerialScaleConfig();
  const bluetoothServiceClassId =
    typeof info.bluetoothServiceClassId === "string" &&
    info.bluetoothServiceClassId.trim()
      ? info.bluetoothServiceClassId.trim()
      : null;
  const fallbackScaleName =
    bluetoothServiceClassId
      ? "HC-05"
      : currentConfig?.scaleName || "";

  setItemToLocalStorage(AppConstants.serialScale, {
    vendorId: Number.isInteger(info.usbVendorId) ? info.usbVendorId : null,
    productId: Number.isInteger(info.usbProductId) ? info.usbProductId : null,
    bluetoothServiceClassId,
    scaleName:
      typeof overrides.scaleName === "string" && overrides.scaleName.trim()
        ? overrides.scaleName.trim()
        : fallbackScaleName,
    portIndex: Number.isInteger(overrides.portIndex)
      ? overrides.portIndex
      : currentConfig && Number.isInteger(currentConfig.portIndex)
        ? currentConfig.portIndex
        : null,
    ...serialSettings,
    autoConnect:
      typeof overrides.autoConnect === "boolean"
        ? overrides.autoConnect
        : currentConfig
          ? currentConfig.autoConnect
          : true,
  });
  setSerialScaleSettings(serialSettings);
};

export const setSerialScaleAutoConnect = (autoConnect) => {
  const config = getStoredSerialScaleConfig();
  if (!config) return;

  setItemToLocalStorage(AppConstants.serialScale, {
    ...config,
    autoConnect: Boolean(autoConnect),
  });
};

export const isSerialScaleSupported = () =>
  typeof navigator !== "undefined" &&
  "serial" in navigator &&
  typeof navigator.serial.requestPort === "function";

const requestSerialScalePort = async () => {
  try {
    return await navigator.serial.requestPort({
      allowedBluetoothServiceClassIds: [BLUETOOTH_SPP_UUID],
    });
  } catch (error) {
    if (error?.name === "AbortError" || error?.name === "NotFoundError") {
      throw error;
    }
    return await navigator.serial.requestPort();
  }
};

const getPrinterSppPortIndices = () => {
  const storedDevices = getItemFromLocalStorage(AppConstants.bluetoothDevices);
  if (!Array.isArray(storedDevices)) return [];
  return storedDevices
    .filter(
      (item) =>
        item &&
        (item.transport === "spp" ||
          String(item.serviceUuid || "").toLowerCase() === BLUETOOTH_SPP_UUID) &&
        Number.isInteger(item.portIndex),
    )
    .map((item) => item.portIndex);
};

const portMatchesSerialConfig = (port, config) => {
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};

  if (config.bluetoothServiceClassId) {
    return (
      String(info.bluetoothServiceClassId || "").toLowerCase() ===
      config.bluetoothServiceClassId.toLowerCase()
    );
  }

  if (config.vendorId === null && config.productId === null) {
    return (
      !Number.isInteger(info.usbVendorId) &&
      !Number.isInteger(info.usbProductId)
    );
  }

  return (
    (config.vendorId === null || info.usbVendorId === config.vendorId) &&
    (config.productId === null || info.usbProductId === config.productId)
  );
};

const findMatchingSerialPorts = (permittedPorts, config) => {
  const printerPortIndices = getPrinterSppPortIndices();
  const candidatePorts = permittedPorts.filter(
    (_, index) =>
      !printerPortIndices.includes(index) || index === config?.portIndex,
  );

  if (
    Number.isInteger(config?.portIndex) &&
    config.portIndex >= 0 &&
    config.portIndex < permittedPorts.length
  ) {
    const indexedPort = permittedPorts[config.portIndex];
    if (
      candidatePorts.includes(indexedPort) &&
      portMatchesSerialConfig(indexedPort, config)
    ) {
      return [indexedPort];
    }
  }

  const matches = candidatePorts.filter((port) =>
    portMatchesSerialConfig(port, config),
  );

  if (
    matches.length === 0 &&
    config.vendorId === null &&
    config.productId === null &&
    !config.bluetoothServiceClassId
  ) {
    return candidatePorts;
  }

  return matches;
};

export const pairBluetoothSerialScale = async (options = {}) => {
  if (!isSerialScaleSupported()) {
    throw new Error(
      "HC-05 Bluetooth scale pairing requires Chrome or Edge with Web Serial support."
    );
  }

  const port = await requestSerialScalePort();
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const serialSettings = normalizeSerialScaleSettings({
    ...getStoredSerialScaleSettings(),
    ...options,
  });

  let portIndex = null;
  if (typeof navigator.serial?.getPorts === "function") {
    try {
      const permittedPorts = await navigator.serial.getPorts();
      if (Array.isArray(permittedPorts)) {
        const idx = permittedPorts.indexOf(port);
        if (idx >= 0) portIndex = idx;
      }
    } catch (_) {
      // Optional portIndex lookup; UUID/USB matching still applies.
    }
  }

  const resolvedName =
    typeof options.scaleName === "string" && options.scaleName.trim()
      ? options.scaleName.trim()
      : "HC-05";

  saveSerialScaleConfig(port, serialSettings, {
    scaleName: resolvedName,
    portIndex,
    autoConnect:
      typeof options.autoConnect === "boolean"
        ? options.autoConnect
        : undefined,
  });

  return {
    scaleName: resolvedName,
    bluetoothServiceClassId: info.bluetoothServiceClassId || null,
    vendorId: Number.isInteger(info.usbVendorId) ? info.usbVendorId : null,
    productId: Number.isInteger(info.usbProductId) ? info.usbProductId : null,
  };
};

const closePortSilently = async (port) => {
  if (typeof port?.close !== "function") return;
  try {
    await port.close();
  } catch (_) {
    // Ignore cleanup close errors when connection fails or times out.
  }
};

const openPortWithTimeout = async (
  port,
  serialSettings,
  timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS
) => {
  const effectiveTimeoutMs =
    Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Number(timeoutMs)
      : DEFAULT_CONNECT_TIMEOUT_MS;

  let timerId = null;
  let timedOut = false;

  const openPromise = Promise.resolve()
    .then(() => port.open(serialSettings))
    .then(async () => {
      if (timedOut) {
        await closePortSilently(port);
        return;
      }
      if (!port?.readable || typeof port.readable.getReader !== "function") {
        await closePortSilently(port);
        throw new Error(SCALE_NOT_CONNECTED_MESSAGE);
      }
    })
    .catch((error) => {
      if (timedOut) return;
      if (error?.message?.startsWith("Weighing scale not connected")) {
        throw error;
      }
      throw new Error(SCALE_NOT_CONNECTED_MESSAGE);
    });

  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      timedOut = true;
      reject(new Error(SCALE_NOT_CONNECTED_MESSAGE));
    }, effectiveTimeoutMs);
  });

  try {
    await Promise.race([openPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
};

const openSerialScale = async (
  port,
  onWeight,
  onError,
  serialSettings,
  configOverrides = {}
) => {
  if (disconnectPromise) await disconnectPromise;
  if (scalePort) {
    throw new Error("A weighing scale is already connected.");
  }

  await openPortWithTimeout(port, serialSettings, configOverrides?.timeoutMs);

  scalePort = port;
  disconnectRequested = false;
  saveSerialScaleConfig(port, serialSettings, configOverrides);
  notifyScaleListeners();
  const reader = port.readable.getReader();
  scaleReader = reader;

  readTask = (async () => {
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        buffer += chunk;
        const weightPattern = /[+-]?\d+\.\d+/g;
        let match;
        let consumedLength = 0;

        while ((match = weightPattern.exec(buffer)) !== null) {
          const weight = Number(match[0]);
          if (Number.isFinite(weight) && weight >= 0 && weight <= 999.99) {
            const formattedWeight = formatScaleWeight(weight);
            onWeight?.(formattedWeight);
            notifyScaleListeners({ weight: formattedWeight });
          }
          consumedLength = weightPattern.lastIndex;
        }

        if (consumedLength > 0) {
          buffer = buffer.slice(consumedLength);
        } else if (buffer.length > 128) {
          buffer = buffer.slice(-64);
        }
      }
    } catch (error) {
      if (!disconnectRequested) {
        onError?.(error);
        notifyScaleListeners({ connected: false, error });
      }
    } finally {
      reader.releaseLock();
      if (scaleReader === reader) scaleReader = null;

      if (!disconnectRequested && scalePort === port) {
        scalePort = null;
        notifyScaleListeners({ connected: false });
        try {
          await port.close();
        } catch (error) {
          onError?.(error);
          notifyScaleListeners({ connected: false, error });
        }
      }
    }
  })();
};

export const isStoredScaleCompatibleWithName = (
  targetScaleName,
  config = getStoredSerialScaleConfig()
) => {
  const normalizedTarget =
    typeof targetScaleName === "string"
      ? targetScaleName.trim().toLowerCase()
      : "";
  if (!normalizedTarget || !config) return false;

  const storedName =
    typeof config.scaleName === "string"
      ? config.scaleName.trim().toLowerCase()
      : "";
  if (!storedName) return false;

  return storedName === normalizedTarget;
};

export const getSavedScaleCompatibility = async (targetScaleName) => {
  const normalizedTarget =
    typeof targetScaleName === "string" ? targetScaleName.trim() : "";
  if (!normalizedTarget) {
    return { compatible: false, reason: "no_scale_selected" };
  }

  if (
    !isSerialScaleSupported() ||
    typeof navigator.serial.getPorts !== "function"
  ) {
    return { compatible: false, reason: "unsupported" };
  }

  const config = getStoredSerialScaleConfig();
  if (!isStoredScaleCompatibleWithName(normalizedTarget, config)) {
    return { compatible: false, reason: "incompatible_name" };
  }

  const permittedPorts = await navigator.serial.getPorts();
  const matchingPorts = findMatchingSerialPorts(permittedPorts, config);
  if (matchingPorts.length === 0) {
    return { compatible: false, reason: "not_paired" };
  }

  return { compatible: true, reason: "compatible" };
};

export const connectSerialScale = async (
  onWeight,
  onError,
  baudRate,
  options = {}
) => {
  if (!isSerialScaleSupported()) {
    throw new Error(
      "Scale connection requires Chrome or Edge with Web Serial support."
    );
  }

  const port = await requestSerialScalePort();
  const serialSettings = options?.serialSettings
    ? normalizeSerialScaleSettings(options.serialSettings)
    : getStoredSerialScaleSettings();
  if (Number.isFinite(Number(baudRate)) && Number(baudRate) > 0) {
    serialSettings.baudRate = Number(baudRate);
  }
  await openSerialScale(port, onWeight, onError, serialSettings, {
    scaleName: options?.scaleName,
    autoConnect: options?.autoConnect,
    timeoutMs: options?.timeoutMs,
  });
};

export const autoConnectSerialScale = async (
  onWeight,
  onError,
  options = {}
) => {
  if (
    !isSerialScaleSupported() ||
    typeof navigator.serial.getPorts !== "function"
  ) {
    return null;
  }

  if (options?.autoConnect === false) return null;

  const config = getStoredSerialScaleConfig();
  if (typeof options?.selectedScale === "string") {
    if (!isStoredScaleCompatibleWithName(options.selectedScale, config)) {
      return null;
    }
  }

  const shouldAutoConnect =
    typeof options?.autoConnect === "boolean"
      ? options.autoConnect
      : Boolean(config?.autoConnect);
  if (!shouldAutoConnect) return null;

  if (disconnectPromise) await disconnectPromise;
  if (scalePort) {
    const serialSettings = options?.serialSettings
      ? normalizeSerialScaleSettings(options.serialSettings)
      : getStoredSerialScaleSettings();
    return {
      connected: true,
      alreadyConnected: true,
      baudRate: serialSettings.baudRate,
    };
  }

  if (autoConnectPromise) return autoConnectPromise;

  autoConnectPromise = (async () => {
    const serialSettings = options?.serialSettings
      ? normalizeSerialScaleSettings(options.serialSettings)
      : getStoredSerialScaleSettings();
    const permittedPorts = await navigator.serial.getPorts();
    const matchingPorts = config
      ? findMatchingSerialPorts(permittedPorts, config)
      : permittedPorts.length === 1
        ? permittedPorts
        : [];

    if (matchingPorts.length !== 1) return null;

    const port = matchingPorts[0];
    const portIndex = permittedPorts.indexOf(port);
    await openSerialScale(port, onWeight, onError, serialSettings, {
      portIndex: portIndex >= 0 ? portIndex : undefined,
      timeoutMs: options?.timeoutMs,
    });
    return {
      connected: true,
      alreadyConnected: false,
      baudRate: serialSettings.baudRate,
    };
  })();

  try {
    return await autoConnectPromise;
  } finally {
    autoConnectPromise = null;
  }
};

export const reconnectSavedSerialScale = async (
  onWeight,
  onError,
  options = {}
) => {
  if (!isSerialScaleSupported()) {
    throw new Error(
      "Scale connection requires Chrome or Edge with Web Serial support."
    );
  }

  const config = getStoredSerialScaleConfig();
  const hasSelectedScaleFilter = typeof options?.selectedScale === "string";
  const isNameCompatible =
    !hasSelectedScaleFilter ||
    isStoredScaleCompatibleWithName(options.selectedScale, config);

  if (disconnectPromise) await disconnectPromise;
  const serialSettings = options?.serialSettings
    ? normalizeSerialScaleSettings(options.serialSettings)
    : getStoredSerialScaleSettings();
  if (scalePort && isNameCompatible) {
    return {
      connected: true,
      alreadyConnected: true,
      baudRate: serialSettings.baudRate,
    };
  }

  let port = null;
  let resolvedPortIndex = null;
  if (isNameCompatible && typeof navigator.serial.getPorts === "function") {
    const permittedPorts = await navigator.serial.getPorts();
    if (config) {
      const matchingPorts = findMatchingSerialPorts(permittedPorts, config);
      if (matchingPorts.length === 1) {
        port = matchingPorts[0];
      } else if (options?.preferStoredPort && matchingPorts.length > 1) {
        port = matchingPorts[0];
      } else if (
        options?.preferStoredPort &&
        matchingPorts.length === 0 &&
        permittedPorts.length === 1
      ) {
        port = permittedPorts[0];
      }
    } else if (!hasSelectedScaleFilter && permittedPorts.length > 0) {
      const printerIndices = getPrinterSppPortIndices();
      const nonPrinterPorts = permittedPorts.filter(
        (_, idx) => !printerIndices.includes(idx),
      );
      const bluetoothPort = nonPrinterPorts.find((permittedPort) => {
        const info =
          typeof permittedPort?.getInfo === "function"
            ? permittedPort.getInfo()
            : {};
        return (
          Boolean(info.bluetoothServiceClassId) ||
          (!Number.isInteger(info.usbVendorId) &&
            !Number.isInteger(info.usbProductId))
        );
      });
      port =
        bluetoothPort ||
        (nonPrinterPorts.length === 1 ? nonPrinterPorts[0] : null);
    }
    if (port) {
      const idx = permittedPorts.indexOf(port);
      if (idx >= 0) resolvedPortIndex = idx;
    }
  }

  let openedFromPicker = false;
  if (!port) {
    port = await requestSerialScalePort();
    openedFromPicker = true;
    if (typeof navigator.serial?.getPorts === "function") {
      try {
        const latestPorts = await navigator.serial.getPorts();
        if (Array.isArray(latestPorts)) {
          const idx = latestPorts.indexOf(port);
          if (idx >= 0) resolvedPortIndex = idx;
        }
      } catch (_) {
        // Optional portIndex lookup.
      }
    }
  }

  const overrideName =
    openedFromPicker &&
    typeof options?.selectedScale === "string" &&
    options.selectedScale.trim()
      ? options.selectedScale.trim()
      : undefined;

  await openSerialScale(port, onWeight, onError, serialSettings, {
    ...(overrideName ? { scaleName: overrideName } : {}),
    ...(Number.isInteger(resolvedPortIndex)
      ? { portIndex: resolvedPortIndex }
      : {}),
    timeoutMs: options?.timeoutMs,
  });
  return {
    connected: true,
    alreadyConnected: false,
    openedFromPicker,
    baudRate: serialSettings.baudRate,
  };
};

export const disconnectSerialScale = async () => {
  if (disconnectPromise) return disconnectPromise;
  const port = scalePort;
  if (!port) return;

  disconnectRequested = true;
  disconnectPromise = (async () => {
    try {
      if (scaleReader) await scaleReader.cancel();
      if (readTask) await readTask;
      await port.close();
    } finally {
      scaleReader = null;
      readTask = null;
      scalePort = null;
      notifyScaleListeners({ connected: false });
    }
  })().finally(() => {
    disconnectPromise = null;
  });

  return disconnectPromise;
};

export const sendScaleCommand = async (command) => {
  if (!scalePort?.writable) {
    throw new Error("Connect the weighing scale before sending a command.");
  }

  if (!/^[a-z]$/i.test(command)) {
    throw new Error("The tare command must be a single letter.");
  }

  const writer = scalePort.writable.getWriter();
  try {
    await writer.write(new TextEncoder().encode(command));
  } finally {
    writer.releaseLock();
  }
};
