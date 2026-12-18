import {
  AppConstants,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "./localStorage";

let scalePort = null;
let scaleReader = null;
let readTask = null;
let pairedScalePort = null;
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
const DEFAULT_CONNECT_TIMEOUT_MS = 8000;
export const SCALE_NOT_CONNECTED_MESSAGE =
  "Weighing scale not connected. Device is not responding.";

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

export const isPortUsedByScale = (port) => Boolean(port && scalePort === port);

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

export const extractComPortFromText = (value) => {
  if (typeof value !== "string") return "";
  const match = value.match(/\b(COM\d+)\b/i);
  return match ? match[1].toUpperCase() : "";
};

export const normalizeSerialDeviceName = (value) =>
  typeof value === "string" ? value.trim() : "";

export const normalizeComPortValue = (value) => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const extracted = extractComPortFromText(trimmed);
  if (extracted) return extracted;
  if (/^\d{1,3}$/.test(trimmed)) return `COM${trimmed}`;
  const spacedCom = trimmed.match(/^com\s+(\d{1,3})$/i);
  if (spacedCom) return `COM${spacedCom[1]}`;
  return trimmed;
};

export const getPortComPort = (port) => {
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const explicitComCandidates = [
    port?.comPort,
    port?.portName,
    port?.path,
    info?.comPort,
    info?.portName,
    info?.path,
  ];
  for (const candidate of explicitComCandidates) {
    const raw =
      typeof candidate === "number"
        ? String(candidate)
        : typeof candidate === "string"
          ? candidate.trim()
          : "";
    if (!raw) continue;
    const normalized = normalizeComPortValue(raw);
    if (/^COM\d+$/i.test(normalized)) {
      return normalized.toUpperCase();
    }
  }

  const labelCandidates = [
    port?.name,
    info?.bluetoothName,
    info?.deviceName,
    info?.name,
    info?.productName,
  ];
  for (const candidate of labelCandidates) {
    const extracted = extractComPortFromText(candidate);
    if (extracted) return extracted;
  }

  return "";
};

export const toDbWeighingScaleSettings = (settings = {}, extra = {}) => {
  const normalized = normalizeWeighingScaleSettings(settings);
  const selectedScale =
    typeof extra.selectedScale === "string"
      ? normalizeSerialDeviceName(extra.selectedScale)
      : normalizeSerialDeviceName(normalized.selectedScale);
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

export const getPortDeviceName = (port) => {
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const candidates = [
    port?.name,
    info?.bluetoothName,
    info?.deviceName,
    info?.name,
    info?.productName,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return "";
};

const saveSerialScaleConfig = (port, serialSettings, overrides = {}) => {
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const currentConfig = getStoredSerialScaleConfig();
  const bluetoothServiceClassId =
    typeof info.bluetoothServiceClassId === "string" &&
    info.bluetoothServiceClassId.trim()
      ? info.bluetoothServiceClassId.trim()
      : null;
  const portDeviceName = getPortDeviceName(port);
  const overrideScaleName = normalizeSerialDeviceName(overrides.scaleName);
  const fallbackScaleName = currentConfig?.scaleName || "";

  setItemToLocalStorage(AppConstants.serialScale, {
    vendorId: Number.isInteger(info.usbVendorId) ? info.usbVendorId : null,
    productId: Number.isInteger(info.usbProductId) ? info.usbProductId : null,
    bluetoothServiceClassId,
    scaleName: overrideScaleName || portDeviceName || fallbackScaleName,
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

const getAnalyzerSppPortIndex = () => {
  const analyzerConfig = getItemFromLocalStorage(AppConstants.serialAnalyzer);
  return Number.isInteger(analyzerConfig?.portIndex) &&
    analyzerConfig.portIndex >= 0
    ? analyzerConfig.portIndex
    : null;
};

const getExcludedSppPortIndices = (config) => {
  const excluded = new Set(getPrinterSppPortIndices());
  if (Number.isInteger(config?.portIndex)) {
    excluded.delete(config.portIndex);
  }
  const analyzerPortIndex = getAnalyzerSppPortIndex();
  if (analyzerPortIndex !== null) {
    excluded.add(analyzerPortIndex);
  }
  return Array.from(excluded);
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

export const portDeviceNameMatches = (portName, targetName) => {
  const p = normalizeSerialDeviceName(portName).toLowerCase();
  const t = normalizeSerialDeviceName(targetName).toLowerCase();
  if (!p || !t) return false;
  if (p === t) return true;
  if (/^com\d+$/i.test(t) && p.includes(`(${t})`)) return true;
  if (/^com\d+$/i.test(p) && t.includes(`(${p})`)) return true;
  return false;
};

const findMatchingSerialPorts = (permittedPorts, config) => {
  const excludedIndices = getExcludedSppPortIndices(config);
  const analyzerConfig = getItemFromLocalStorage(AppConstants.serialAnalyzer);
  const normalizedScaleName = normalizeSerialDeviceName(
    config?.scaleName || "",
  );
  const normalizedAnalyzerName = normalizeSerialDeviceName(
    analyzerConfig?.selectedAnalyzer || "",
  );
  const hasAnalyzerConfigured = Boolean(
    normalizedAnalyzerName ||
      Number.isInteger(analyzerConfig?.portIndex) ||
      analyzerConfig?.bluetoothServiceClassId ||
      Number.isInteger(analyzerConfig?.vendorId) ||
      Number.isInteger(analyzerConfig?.productId),
  );
  const candidatePorts = permittedPorts.filter((port, index) => {
    if (excludedIndices.includes(index)) {
      return false;
    }
    const portDeviceName = getPortDeviceName(port);
    if (portDeviceName && portDeviceNameMatches(portDeviceName, normalizedAnalyzerName)) {
      return false;
    }
    if (
      normalizedScaleName &&
      portDeviceName &&
      !portDeviceNameMatches(portDeviceName, normalizedScaleName)
    ) {
      return false;
    }
    return true;
  });

  if (
    pairedScalePort &&
    candidatePorts.includes(pairedScalePort) &&
    portMatchesSerialConfig(pairedScalePort, config)
  ) {
    return [pairedScalePort];
  }

  if (normalizedScaleName) {
    const namedMatches = candidatePorts.filter((port) =>
      portDeviceNameMatches(getPortDeviceName(port), normalizedScaleName),
    );
    if (namedMatches.length > 0) {
      return namedMatches;
    }
  }

  if (
    Number.isInteger(config?.portIndex) &&
    config.portIndex >= 0 &&
    config.portIndex < permittedPorts.length &&
    (!hasAnalyzerConfigured || config.portIndex !== analyzerConfig?.portIndex)
  ) {
    const indexedPort = permittedPorts[config.portIndex];
    if (
      candidatePorts.includes(indexedPort) &&
      portMatchesSerialConfig(indexedPort, config)
    ) {
      return [indexedPort];
    }
  }

  const hasSpecificUsbIds =
    Number.isInteger(config?.vendorId) || Number.isInteger(config?.productId);
  const isGenericSppConfig = Boolean(
    config?.bluetoothServiceClassId &&
      config.bluetoothServiceClassId.toLowerCase() === BLUETOOTH_SPP_UUID &&
      !hasSpecificUsbIds,
  );
  const isUnidentifiedConfig = Boolean(
    config &&
      !config.bluetoothServiceClassId &&
      config.vendorId === null &&
      config.productId === null,
  );
  const analyzerExcludedByIndex =
    Number.isInteger(analyzerConfig?.portIndex) &&
    analyzerConfig.portIndex >= 0 &&
    analyzerConfig.portIndex < permittedPorts.length &&
    excludedIndices.includes(analyzerConfig.portIndex);
  if (
    (isGenericSppConfig || isUnidentifiedConfig) &&
    (candidatePorts.length > 1 ||
      (hasAnalyzerConfigured && !analyzerExcludedByIndex))
  ) {
    return [];
  }

  const matches = candidatePorts.filter((port) =>
    portMatchesSerialConfig(port, config),
  );

  if (
    matches.length === 0 &&
    !hasAnalyzerConfigured &&
    candidatePorts.length === 1 &&
    config.vendorId === null &&
    config.productId === null &&
    !config.bluetoothServiceClassId
  ) {
    return candidatePorts;
  }

  return matches;
};

const getPermittedPortIndex = async (port) => {
  if (typeof navigator.serial?.getPorts !== "function") return null;
  try {
    const permittedPorts = await navigator.serial.getPorts();
    if (Array.isArray(permittedPorts)) {
      const idx = permittedPorts.indexOf(port);
      if (idx >= 0) return idx;
    }
  } catch (_) {
    // Optional portIndex lookup; UUID/USB matching still applies.
  }
  return null;
};

export const pairBluetoothSerialScale = async (options = {}) => {
  if (!isSerialScaleSupported()) {
    throw new Error(
      "Bluetooth scale pairing requires Chrome or Edge with Web Serial support."
    );
  }

  const port = await requestSerialScalePort();
  pairedScalePort = port;
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const serialSettings = normalizeSerialScaleSettings({
    ...getStoredSerialScaleSettings(),
    ...options,
  });

  const portIndex = await getPermittedPortIndex(port);

  const portDeviceName = getPortDeviceName(port);
  const optionDeviceName = normalizeSerialDeviceName(
    options.scaleName || options.selectedScale || options.deviceName || "",
  );
  const resolvedName =
    portDeviceName || optionDeviceName || "Bluetooth Scale";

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
    deviceName: resolvedName,
    portIndex,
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
  const webSerialOptions = {
    baudRate: serialSettings.baudRate,
    dataBits: serialSettings.dataBits,
    parity: serialSettings.parity,
    stopBits: serialSettings.stopBits === 2 ? 2 : 1,
  };

  let timerId = null;
  let timedOut = false;

  const validateOpenedPort = async () => {
    if (timedOut) {
      await closePortSilently(port);
      return;
    }
    if (!port?.readable || typeof port.readable.getReader !== "function") {
      await closePortSilently(port);
      throw new Error(SCALE_NOT_CONNECTED_MESSAGE);
    }
  };

  const openPromise = Promise.resolve()
    .then(() => port.open(webSerialOptions))
    .then(
      () => validateOpenedPort(),
      async (openError) => {
        const isAlreadyOpen =
          openError?.name === "InvalidStateError" ||
          /already open/i.test(String(openError?.message || ""));
        if (!isAlreadyOpen || timedOut) {
          throw openError;
        }
        await closePortSilently(port);
        if (timedOut) return;
        await port.open(webSerialOptions);
        await validateOpenedPort();
      },
    )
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
  pairedScalePort = port;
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

  if (disconnectPromise) await disconnectPromise;
  const serialSettings = options?.serialSettings
    ? normalizeSerialScaleSettings(options.serialSettings)
    : getStoredSerialScaleSettings();
  if (Number.isFinite(Number(baudRate)) && Number(baudRate) > 0) {
    serialSettings.baudRate = Number(baudRate);
  }

  if (scalePort) {
    return {
      connected: true,
      alreadyConnected: true,
      baudRate: serialSettings.baudRate,
    };
  }

  const port = await requestSerialScalePort();
  pairedScalePort = port;
  const portIndex = await getPermittedPortIndex(port);
  await openSerialScale(port, onWeight, onError, serialSettings, {
    scaleName: options?.scaleName,
    portIndex: portIndex !== null ? portIndex : undefined,
    autoConnect: options?.autoConnect,
    timeoutMs: options?.timeoutMs,
  });
  return {
    connected: true,
    alreadyConnected: false,
    baudRate: serialSettings.baudRate,
  };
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
    const excludedIndices = getExcludedSppPortIndices(config);
    const nonExcludedPorts = permittedPorts.filter(
      (_, idx) => !excludedIndices.includes(idx),
    );
    if (config) {
      const matchingPorts = findMatchingSerialPorts(permittedPorts, config);
      if (matchingPorts.length === 1) {
        port = matchingPorts[0];
      } else if (options?.preferStoredPort && matchingPorts.length > 1) {
        port = matchingPorts[0];
      } else if (
        options?.preferStoredPort &&
        matchingPorts.length === 0 &&
        nonExcludedPorts.length === 1
      ) {
        port = nonExcludedPorts[0];
      }
    } else if (!hasSelectedScaleFilter && nonExcludedPorts.length > 0) {
      const bluetoothPort = nonExcludedPorts.find((permittedPort) => {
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
        (nonExcludedPorts.length === 1 ? nonExcludedPorts[0] : null);
    }
    if (port) {
      const idx = permittedPorts.indexOf(port);
      if (idx >= 0) resolvedPortIndex = idx;
    }
  }

  let openedFromPicker = false;
  if (!port) {
    port = await requestSerialScalePort();
    pairedScalePort = port;
    openedFromPicker = true;
    const idx = await getPermittedPortIndex(port);
    if (idx !== null) resolvedPortIndex = idx;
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
      if (scaleReader) await scaleReader.cancel().catch(() => {});
      if (readTask) await readTask.catch(() => {});
      await closePortSilently(port);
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
