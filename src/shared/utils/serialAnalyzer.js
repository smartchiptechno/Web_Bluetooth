import {
  AppConstants,
  getItemFromLocalStorage,
  setItemToLocalStorage,
} from "./localStorage";
import {
  BLUETOOTH_SPP_UUID,
  getPortDeviceName,
  isPortUsedByScale,
  normalizeSerialDeviceName,
  portDeviceNameMatches,
} from "./serialScale";

const DEFAULT_ANALYZER_SERIAL_SETTINGS = {
  baudRate: 9600,
  dataBits: 8,
  parity: "none",
  stopBits: 1,
};

const VALID_STOP_BITS = [1, 1.5, 2];
export const ANALYZER_FRAME_LENGTH = 31;
export const EKO_ULTRA_FRAME_LENGTH = 25;
export const EKO_ULTRA_IDLE_RESET_MS = 250;
const DEFAULT_CONNECT_TIMEOUT_MS = 8000;
export const ANALYZER_NOT_CONNECTED_MESSAGE =
  "Milk analyzer not connected. Device is not responding.";

let analyzerPort = null;
let analyzerReader = null;
let analyzerReadTask = null;
let pairedAnalyzerPort = null;
let activeAnalyzerType = "";
let disconnectRequested = false;
let autoConnectPromise = null;
let disconnectPromise = null;
const listeners = new Set();

export const isEkoUltraAnalyzer = (analyzerType) => {
  const normalized = String(analyzerType ?? "").trim().toLowerCase();
  return (
    normalized === "u" ||
    normalized === "eko ultra" ||
    normalized === "eko_ultra" ||
    normalized === "ekoultra"
  );
};

export const isUltraProAnalyzer = (analyzerType) => {
  const normalized = String(analyzerType ?? "").trim().toLowerCase();
  return (
    normalized === "p" ||
    normalized === "ultra pro" ||
    normalized === "ultra_pro" ||
    normalized === "ultrapro"
  );
};

export const isLactoAnalyzer = (analyzerType) => {
  const normalized = String(analyzerType ?? "").trim().toLowerCase();
  return (
    normalized === "l" ||
    normalized === "lacto" ||
    normalized === "lacto scan" ||
    normalized === "lacto_scan" ||
    normalized === "lactoscan"
  );
};

export const isKsheeraAnalyzer = (analyzerType) => {
  const normalized = String(analyzerType ?? "").trim().toLowerCase();
  return normalized === "k" || normalized === "ksheera";
};

export const formatAnalyzerModelName = (analyzerType) => {
  const raw = String(analyzerType ?? "").trim();
  if (!raw) return "";
  if (isEkoUltraAnalyzer(raw)) return "EKO Ultra";
  if (isUltraProAnalyzer(raw)) return "Ultra Pro";
  if (isLactoAnalyzer(raw)) return "Lacto Scan";
  if (isKsheeraAnalyzer(raw)) return "Ksheera";
  const normalized = raw.toLowerCase();
  if (normalized === "e" || normalized === "essae") return "Essae";
  if (
    normalized === "m" ||
    normalized === "milkester" ||
    normalized === "milk tester"
  ) {
    return "Milkester";
  }
  return raw;
};

export const setSerialAnalyzerType = (analyzerType) => {
  activeAnalyzerType = String(analyzerType ?? "").trim();
  return activeAnalyzerType;
};

const notifyAnalyzerListeners = (event = {}) => {
  const state = {
    connected: Boolean(analyzerPort),
    ...event,
  };
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch (_) {
      // Isolate subscriber errors so analyzer updates reach every listener.
    }
  });
};

export const isSerialAnalyzerConnected = () => Boolean(analyzerPort);

export const subscribeSerialAnalyzer = (listener) => {
  if (typeof listener !== "function") return () => {};
  listeners.add(listener);
  listener({ connected: isSerialAnalyzerConnected() });
  return () => {
    listeners.delete(listener);
  };
};

export const normalizeSerialAnalyzerSettings = (settings = {}) => {
  const safeSettings =
    settings && typeof settings === "object" ? settings : {};
  const baudRate = parseInt(String(safeSettings.baudRate ?? ""), 10);
  const dataBits = Number(safeSettings.dataBits);
  const rawStopBits = Number(safeSettings.stopBits ?? safeSettings.stopBit);
  const parity = safeSettings.parity ?? safeSettings.parityBit;

  return {
    baudRate:
      Number.isFinite(baudRate) && baudRate > 0
        ? baudRate
        : DEFAULT_ANALYZER_SERIAL_SETTINGS.baudRate,
    dataBits: dataBits === 7 || dataBits === 8 ? dataBits : 8,
    parity: ["none", "even", "odd"].includes(parity) ? parity : "none",
    stopBits: VALID_STOP_BITS.includes(rawStopBits) ? rawStopBits : 1,
  };
};

export const normalizeAnalyzerSettings = (settings = {}) => {
  const safeSettings =
    settings && typeof settings === "object" ? settings : {};
  return {
    ...normalizeSerialAnalyzerSettings(safeSettings),
    selectedAnalyzer:
      typeof safeSettings.selectedAnalyzer === "string"
        ? safeSettings.selectedAnalyzer.trim()
        : "",
    autoConnect:
      safeSettings.autoConnect === true || safeSettings.autoConnect === "Y",
  };
};

export const setSerialAnalyzerSettings = (settings = {}) => {
  const currentConfig = getStoredSerialAnalyzerConfig() || {};
  const normalized = normalizeAnalyzerSettings({
    ...currentConfig,
    ...settings,
  });
  setItemToLocalStorage(AppConstants.serialAnalyzer, {
    ...currentConfig,
    ...normalized,
  });
  return normalized;
};

export const setSerialAnalyzerAutoConnect = (autoConnect) => {
  const config = getStoredSerialAnalyzerConfig();
  if (!config) return;

  setItemToLocalStorage(AppConstants.serialAnalyzer, {
    ...config,
    autoConnect: Boolean(autoConnect),
  });
};

export const toDbAnalyzerSettings = (settings = {}, extra = {}) => {
  const normalized = normalizeAnalyzerSettings(settings);
  const selectedAnalyzer =
    typeof extra.selectedAnalyzer === "string"
      ? normalizeSerialDeviceName(extra.selectedAnalyzer)
      : normalizeSerialDeviceName(normalized.selectedAnalyzer);
  const autoConnect =
    typeof extra.autoConnect === "boolean"
      ? extra.autoConnect
      : normalized.autoConnect;

  return {
    baudRate: normalized.baudRate,
    dataBits: normalized.dataBits,
    parityBit: normalized.parity,
    stopBit: normalized.stopBits,
    selectedAnalyzer,
    autoConnect,
  };
};

export const getStoredSerialAnalyzerConfig = () => {
  const raw = getItemFromLocalStorage(AppConstants.serialAnalyzer);
  if (!raw || typeof raw !== "object") return null;
  return {
    ...normalizeAnalyzerSettings(raw),
    vendorId: Number.isInteger(raw.vendorId) ? raw.vendorId : null,
    productId: Number.isInteger(raw.productId) ? raw.productId : null,
    bluetoothServiceClassId:
      typeof raw.bluetoothServiceClassId === "string" &&
      raw.bluetoothServiceClassId.trim()
        ? raw.bluetoothServiceClassId.trim()
        : null,
    portIndex: Number.isInteger(raw.portIndex) ? raw.portIndex : null,
  };
};

const saveSerialAnalyzerConfig = (port, settings, overrides = {}) => {
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const currentConfig = getStoredSerialAnalyzerConfig();
  const serialSettings = normalizeSerialAnalyzerSettings(settings);
  const bluetoothServiceClassId =
    typeof info.bluetoothServiceClassId === "string" &&
    info.bluetoothServiceClassId.trim()
      ? info.bluetoothServiceClassId.trim()
      : null;
  const portDeviceName = getPortDeviceName(port);
  const overrideAnalyzer = normalizeSerialDeviceName(overrides.selectedAnalyzer);

  setItemToLocalStorage(AppConstants.serialAnalyzer, {
    vendorId: Number.isInteger(info.usbVendorId) ? info.usbVendorId : null,
    productId: Number.isInteger(info.usbProductId) ? info.usbProductId : null,
    bluetoothServiceClassId,
    selectedAnalyzer:
      overrideAnalyzer || portDeviceName || currentConfig?.selectedAnalyzer || "",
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
          : false,
  });
};

export const isSerialAnalyzerSupported = () =>
  typeof navigator !== "undefined" &&
  "serial" in navigator &&
  typeof navigator.serial.requestPort === "function";

const requestSerialAnalyzerPort = async () => {
  try {
    return await navigator.serial.requestPort({
      allowedBluetoothServiceClassIds: [BLUETOOTH_SPP_UUID],
    });
  } catch (error) {
    if (error?.name === "TypeError") {
      return await navigator.serial.requestPort();
    }
    throw error;
  }
};

const closePortSilently = async (port) => {
  if (typeof port?.close !== "function") return;
  try {
    await port.close();
  } catch (_) {
    // Ignore cleanup close errors when connection fails or times out.
  }
};

const TRANSIENT_OPEN_RETRY_DELAYS_MS = [600, 700, 900, 1100, 1300];
const NON_RETRYABLE_OPEN_ERRORS = new Set([
  "NotFoundError",
  "NotAllowedError",
  "SecurityError",
]);

const isRetryableSerialOpenError = (error) =>
  !NON_RETRYABLE_OPEN_ERRORS.has(error?.name);

const openPortWithTimeout = async (
  port,
  serialSettings,
  timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS
) => {
  const effectiveTimeoutMs =
    Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
      ? Number(timeoutMs)
      : DEFAULT_CONNECT_TIMEOUT_MS;
  const startedAt = Date.now();
  // Web Serial API only accepts 1 or 2 for stopBits.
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
      throw new Error(ANALYZER_NOT_CONNECTED_MESSAGE);
    }
  };

  const attemptOpenWithRetries = async () => {
    for (let retryIndex = 0; ; retryIndex += 1) {
      try {
        await port.open(webSerialOptions);
        await validateOpenedPort();
        return;
      } catch (openError) {
        if (timedOut || !isRetryableSerialOpenError(openError)) {
          throw openError;
        }

        const message = String(openError?.message || "");
        const isAlreadyOpen =
          openError?.name === "InvalidStateError" || /already open/i.test(message);
        if (
          (isAlreadyOpen && retryIndex >= 1) ||
          retryIndex >= TRANSIENT_OPEN_RETRY_DELAYS_MS.length
        ) {
          throw openError;
        }
        const delayMs = isAlreadyOpen
          ? 0
          : TRANSIENT_OPEN_RETRY_DELAYS_MS[retryIndex];

        const remainingMs = effectiveTimeoutMs - (Date.now() - startedAt);
        if (!isAlreadyOpen && remainingMs <= delayMs + 100) {
          throw openError;
        }

        await closePortSilently(port);
        if (timedOut) return;
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          if (timedOut) return;
        }
      }
    }
  };

  const openPromise = attemptOpenWithRetries().catch((error) => {
    if (timedOut) return;
    console.warn(
      "[MilkAnalyzer] Failed to open serial port:",
      error?.name || "Error",
      error?.message || error,
    );
    if (error?.message?.startsWith("Milk analyzer not connected")) {
      throw error;
    }
    throw new Error(ANALYZER_NOT_CONNECTED_MESSAGE);
  });

  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      timedOut = true;
      reject(new Error(ANALYZER_NOT_CONNECTED_MESSAGE));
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

const portMatchesAnalyzerConfig = (port, config) => {
  if (!config) return false;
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

const getScaleConfigSnapshot = (options = {}) => {
  const scaleConfig = getItemFromLocalStorage(AppConstants.serialScale);
  const scaleSettings = getItemFromLocalStorage(AppConstants.serialScaleSettings);
  const optionSelectedScale =
    typeof options === "object" && options !== null
      ? options.selectedScale || ""
      : "";
  const normalizedSelectedScale = normalizeSerialDeviceName(
    optionSelectedScale ||
      scaleConfig?.scaleName ||
      scaleSettings?.selectedScale ||
      "",
  );
  const hasScaleConfigured = Boolean(
    normalizedSelectedScale ||
      Number.isInteger(scaleConfig?.portIndex) ||
      scaleConfig?.bluetoothServiceClassId ||
      Number.isInteger(scaleConfig?.vendorId) ||
      Number.isInteger(scaleConfig?.productId),
  );
  return {
    scaleConfig,
    normalizedSelectedScale,
    hasScaleConfigured,
  };
};

const getExcludedAnalyzerPortIndices = (config, options = {}) => {
  const excluded = new Set();
  const storedDevices = getItemFromLocalStorage(AppConstants.bluetoothDevices);
  if (Array.isArray(storedDevices)) {
    storedDevices.forEach((item) => {
      if (
        item &&
        (item.transport === "spp" ||
          String(item.serviceUuid || "").toLowerCase() === BLUETOOTH_SPP_UUID) &&
        Number.isInteger(item.portIndex)
      ) {
        excluded.add(item.portIndex);
      }
    });
  }
  const { scaleConfig } = getScaleConfigSnapshot(options);
  if (Number.isInteger(scaleConfig?.portIndex) && scaleConfig.portIndex >= 0) {
    excluded.add(scaleConfig.portIndex);
  }
  if (
    Number.isInteger(config?.portIndex) &&
    config.portIndex !== scaleConfig?.portIndex
  ) {
    excluded.delete(config.portIndex);
  }
  return Array.from(excluded);
};

const resolvePermittedAnalyzerCandidates = async (config, options = {}) => {
  if (typeof navigator.serial?.getPorts !== "function") {
    return pairedAnalyzerPort ? [pairedAnalyzerPort] : [];
  }

  const permittedPorts = await navigator.serial.getPorts();
  if (!Array.isArray(permittedPorts) || permittedPorts.length === 0) {
    return [];
  }

  const selectedAnalyzer =
    typeof options === "string"
      ? options
      : options?.selectedAnalyzer || "";
  const { scaleConfig, normalizedSelectedScale, hasScaleConfigured } =
    getScaleConfigSnapshot(options);
  const normalizedSelected = normalizeSerialDeviceName(selectedAnalyzer);
  const excludedIndices = getExcludedAnalyzerPortIndices(config, options);
  const candidatePorts = permittedPorts.filter((port, idx) => {
    if (excludedIndices.includes(idx) || isPortUsedByScale(port)) {
      return false;
    }
    const portDeviceName = getPortDeviceName(port);
    if (portDeviceName && portDeviceNameMatches(portDeviceName, normalizedSelectedScale)) {
      return false;
    }
    const configAnalyzerName = normalizeSerialDeviceName(
      config?.selectedAnalyzer || "",
    );
    if (
      portDeviceName &&
      (normalizedSelected || configAnalyzerName) &&
      !portDeviceNameMatches(portDeviceName, normalizedSelected) &&
      !portDeviceNameMatches(portDeviceName, configAnalyzerName)
    ) {
      return false;
    }
    return true;
  });
  const prioritized = [];
  const pushUnique = (port) => {
    if (port && !prioritized.includes(port)) {
      prioritized.push(port);
    }
  };

  if (pairedAnalyzerPort && candidatePorts.includes(pairedAnalyzerPort)) {
    pushUnique(pairedAnalyzerPort);
  }

  if (normalizedSelected) {
    candidatePorts
      .filter((port) =>
        portDeviceNameMatches(getPortDeviceName(port), normalizedSelected),
      )
      .forEach(pushUnique);
  }

  const canUseConfiguredPortIndex =
    Number.isInteger(config?.portIndex) &&
    config.portIndex >= 0 &&
    config.portIndex < permittedPorts.length &&
    (!hasScaleConfigured || config.portIndex !== scaleConfig?.portIndex);

  if (canUseConfiguredPortIndex) {
    const indexedPort = permittedPorts[config.portIndex];
    if (
      candidatePorts.includes(indexedPort) &&
      portMatchesAnalyzerConfig(indexedPort, config)
    ) {
      pushUnique(indexedPort);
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
  const canFallbackByPortProfile =
    Boolean(config) &&
    ((!isGenericSppConfig && !isUnidentifiedConfig) ||
      (!hasScaleConfigured && candidatePorts.length === 1));

  const matches = canFallbackByPortProfile
    ? candidatePorts.filter((port) => portMatchesAnalyzerConfig(port, config))
    : [];
  matches.forEach(pushUnique);

  if (
    prioritized.length === 0 &&
    !config &&
    !hasScaleConfigured &&
    candidatePorts.length === 1
  ) {
    pushUnique(candidatePorts[0]);
  }
  return prioritized;
};

const resolvePermittedAnalyzerPort = async (config, options = {}) => {
  const candidates = await resolvePermittedAnalyzerCandidates(config, options);
  return candidates[0] || null;
};

export const pairBluetoothSerialAnalyzer = async (options = {}) => {
  if (!isSerialAnalyzerSupported()) {
    throw new Error(
      "Milk analyzer serial pairing requires Chrome or Edge with Web Serial support."
    );
  }

  const port = await requestSerialAnalyzerPort();
  pairedAnalyzerPort = port;
  const info = typeof port?.getInfo === "function" ? port.getInfo() : {};
  const serialSettings = normalizeSerialAnalyzerSettings(options);

  let portIndex = null;
  if (typeof navigator.serial?.getPorts === "function") {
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

  const portDeviceName = getPortDeviceName(port);
  const optionDeviceName = normalizeSerialDeviceName(
    options.analyzerName || options.selectedAnalyzer || options.deviceName || "",
  );
  const resolvedName =
    portDeviceName || optionDeviceName || "Bluetooth Analyzer";

  saveSerialAnalyzerConfig(port, serialSettings, {
    selectedAnalyzer: resolvedName,
    portIndex,
    autoConnect:
      typeof options.autoConnect === "boolean" ? options.autoConnect : undefined,
  });

  return {
    analyzerName: resolvedName,
    deviceName: resolvedName,
    portIndex,
    bluetoothServiceClassId: info.bluetoothServiceClassId || null,
    vendorId: Number.isInteger(info.usbVendorId) ? info.usbVendorId : null,
    productId: Number.isInteger(info.usbProductId) ? info.usbProductId : null,
  };
};

export const extractAnalyzerFrames = (bufferInput = "") => {
  let buffer = String(bufferInput ?? "");
  const frames = [];

  while (true) {
    const startIdx = buffer.indexOf("(");
    if (startIdx === -1) {
      buffer = "";
      break;
    }
    if (startIdx > 0) {
      buffer = buffer.slice(startIdx);
    }

    const endIdx = buffer.indexOf(")", 1);
    if (endIdx === -1) {
      if (buffer.length > 128) {
        const lastOpen = buffer.lastIndexOf("(");
        buffer = lastOpen >= 0 ? buffer.slice(lastOpen) : "";
      }
      break;
    }

    const candidate = buffer.slice(0, endIdx + 1);
    const nestedOpen = candidate.lastIndexOf("(");
    const frame = nestedOpen > 0 ? candidate.slice(nestedOpen) : candidate;
    buffer = buffer.slice(endIdx + 1);

    if (
      frame.length === ANALYZER_FRAME_LENGTH &&
      frame.startsWith("(") &&
      frame.endsWith(")")
    ) {
      frames.push(frame);
    }
  }

  return { frames, remainder: buffer };
};

const parseAnalyzerMetric = (rawSlice) => {
  const trimmed = String(rawSlice ?? "").trim();
  if (!trimmed) return null;

  let value;
  if (/^\d{4}$/.test(trimmed)) {
    value = Number(trimmed) / 100;
  } else {
    value = Number(trimmed);
  }

  if (!Number.isFinite(value) || value < 0 || value > 99.9) {
    return null;
  }
  return value.toFixed(1);
};

const formatOneDecimalMetric = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.includes(".") ? text.replace(/^(\d+\.\d)\d*$/, "$1") : text;
};

const parseUltraProMetric = (rawSlice) => {
  const trimmed = String(rawSlice ?? "").trim();
  if (!/^\d{4}$/.test(trimmed)) {
    return null;
  }

  return `${trimmed.slice(0, 2)}.${trimmed.slice(2, 4)}`;
};

export const parseUltraProFrame = (frame) => {
  if (
    typeof frame !== "string" ||
    frame.length !== ANALYZER_FRAME_LENGTH ||
    !frame.startsWith("(") ||
    !frame.endsWith(")")
  ) {
    return null;
  }

  const fat = formatOneDecimalMetric(parseUltraProMetric(frame.slice(1, 5)));
  const snf = formatOneDecimalMetric(parseUltraProMetric(frame.slice(5, 9)));
  if (fat === null || snf === null) {
    return null;
  }

  const clr = parseUltraProMetric(frame.slice(9, 13));
  const water = parseUltraProMetric(frame.slice(13, 17));

  return {
    fat,
    snf,
    clr: clr ?? "",
    water: water ?? "",
    raw: frame,
  };
};

export const parseAnalyzerFrame = (frame, analyzerType = activeAnalyzerType) => {
  if (isKsheeraAnalyzer(analyzerType) && String(frame ?? "").startsWith("$")) {
    return parseKsheeraFrame(frame);
  }
  if (isLactoAnalyzer(analyzerType) && String(frame ?? "").startsWith("#")) {
    return parseLactoFrame(frame);
  }
  if (isUltraProAnalyzer(analyzerType)) {
    return parseUltraProFrame(frame);
  }

  if (
    typeof frame !== "string" ||
    frame.length !== ANALYZER_FRAME_LENGTH ||
    !frame.startsWith("(") ||
    !frame.endsWith(")")
  ) {
    return null;
  }

  const fat = parseAnalyzerMetric(frame.slice(1, 5));
  const snf = parseAnalyzerMetric(frame.slice(5, 9));
  if (fat === null || snf === null) {
    return null;
  }

  return { fat, snf, raw: frame };
};

const parseLactoMetric = (rawSlice) => {
  const trimmed = String(rawSlice ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    return null;
  }
  return trimmed;
};

export const parseLactoFrame = (frameInput) => {
  if (typeof frameInput !== "string") return null;
  const frame = frameInput.replace(/\r?\n$/, "");
  if (!frame.startsWith("#") || frame.length < 13) {
    return null;
  }

  const fat = formatOneDecimalMetric(parseLactoMetric(frame.slice(1, 7)));
  const snf = formatOneDecimalMetric(parseLactoMetric(frame.slice(7, 13)));
  if (fat === null || snf === null) {
    return null;
  }

  const clr = frame.length >= 14 ? parseLactoMetric(frame.slice(13, 19)) : null;
  const water =
    frame.length >= 44 ? parseLactoMetric(frame.slice(43, 49)) : null;

  return {
    fat,
    snf,
    clr: clr ?? "",
    water: water ?? "",
    raw: frame,
  };
};

export const extractLactoFrames = (bufferInput = "") => {
  let buffer = String(bufferInput ?? "");
  const frames = [];

  while (true) {
    const hashIdx = buffer.indexOf("#");
    const parenIdx = buffer.indexOf("(");

    if (hashIdx === -1 && parenIdx === -1) {
      buffer = "";
      break;
    }

    if (hashIdx !== -1 && (parenIdx === -1 || hashIdx < parenIdx)) {
      if (hashIdx > 0) {
        buffer = buffer.slice(hashIdx);
      }
      const crlfIdx = buffer.indexOf("\r\n", 1);
      if (crlfIdx === -1) {
        if (buffer.length > 512) {
          const lastHash = buffer.lastIndexOf("#");
          buffer = lastHash >= 0 ? buffer.slice(lastHash) : "";
        }
        break;
      }

      const frame = buffer.slice(0, crlfIdx);
      buffer = buffer.slice(crlfIdx + 2);
      frames.push(frame);
      continue;
    }

    if (parenIdx > 0) {
      buffer = buffer.slice(parenIdx);
    }
    const endIdx = buffer.indexOf(")", 1);
    if (endIdx === -1) {
      if (buffer.length > 128) {
        const lastOpen = buffer.lastIndexOf("(");
        buffer = lastOpen >= 0 ? buffer.slice(lastOpen) : "";
      }
      break;
    }

    const candidate = buffer.slice(0, endIdx + 1);
    const nestedOpen = candidate.lastIndexOf("(");
    const frame = nestedOpen > 0 ? candidate.slice(nestedOpen) : candidate;
    buffer = buffer.slice(endIdx + 1);

    if (
      frame.length === ANALYZER_FRAME_LENGTH &&
      frame.startsWith("(") &&
      frame.endsWith(")")
    ) {
      frames.push(frame);
    }
  }

  return { frames, remainder: buffer };
};

export const extractKsheeraFrames = (bufferInput = "") => {
  let buffer = String(bufferInput ?? "");
  const frames = [];

  while (true) {
    const startIdx = buffer.indexOf("$");
    if (startIdx === -1) {
      buffer = "";
      break;
    }
    if (startIdx > 0) {
      buffer = buffer.slice(startIdx);
    }

    const crlfIdx = buffer.indexOf("\r\n", 1);
    if (crlfIdx === -1) {
      if (buffer.length > 512) {
        const lastStart = buffer.lastIndexOf("$");
        buffer = lastStart >= 0 ? buffer.slice(lastStart) : "";
      }
      break;
    }

    const frame = buffer.slice(0, crlfIdx);
    buffer = buffer.slice(crlfIdx + 2);
    frames.push(frame);
  }

  return { frames, remainder: buffer };
};

export const parseKsheeraFrame = (frameInput) => {
  if (typeof frameInput !== "string") return null;
  const frame = frameInput.replace(/\r?\n$/, "");
  if (!frame.startsWith("$")) {
    return null;
  }

  const tokens = frame.slice(1).split("!").filter(Boolean);
  let fat = null;
  let snf = null;
  let clr = null;
  let water = null;

  for (const token of tokens) {
    if (token.startsWith("F") && fat === null) {
      fat = formatOneDecimalMetric(parseLactoMetric(token.slice(1)));
    } else if (token.startsWith("S") && snf === null) {
      snf = formatOneDecimalMetric(parseLactoMetric(token.slice(1)));
    } else if (token.startsWith("C") && clr === null) {
      clr = parseLactoMetric(token.slice(1));
    } else if (token.startsWith("W") && water === null) {
      water = parseLactoMetric(token.slice(1));
    }
  }

  if (fat === null || snf === null) {
    return null;
  }

  return {
    fat,
    snf,
    clr: clr ?? "",
    water: water ?? "",
    raw: frame,
  };
};

const toUint8Array = (chunk) => {
  if (!chunk) return new Uint8Array(0);
  if (chunk instanceof Uint8Array) return chunk;
  if (ArrayBuffer.isView(chunk)) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  if (chunk instanceof ArrayBuffer) {
    return new Uint8Array(chunk);
  }
  return Uint8Array.from(chunk);
};

const concatUint8Arrays = (first, second) => {
  if (!first || first.length === 0) return second;
  if (!second || second.length === 0) return first;
  const combined = new Uint8Array(first.length + second.length);
  combined.set(first, 0);
  combined.set(second, first.length);
  return combined;
};

export const formatEkoUltraFrameHex = (frameBytes) =>
  Array.from(toUint8Array(frameBytes), (byte) =>
    `0x${Number(byte).toString(16).padStart(2, "0")}`,
  ).join(", ");

export const parseEkoUltraMetric = (highByte, lowByte) => {
  const high = Number(highByte);
  const low = Number(lowByte);
  if (
    !Number.isInteger(high) ||
    !Number.isInteger(low) ||
    high < 0 ||
    high > 255 ||
    low < 0 ||
    low > 255
  ) {
    return null;
  }

  const intHex = high.toString(16).padStart(2, "0");
  const fracHex = low.toString(16).padStart(2, "0");
  if (!/^\d{2}$/.test(intHex) || !/^\d{2}$/.test(fracHex)) {
    return null;
  }

  return `${intHex}.${fracHex[0]}`;
};

export const extractEkoUltraFrames = (bufferInput) => {
  let buffer = toUint8Array(bufferInput);
  const frames = [];

  while (buffer.length >= EKO_ULTRA_FRAME_LENGTH) {
    frames.push(buffer.slice(0, EKO_ULTRA_FRAME_LENGTH));
    buffer = buffer.slice(EKO_ULTRA_FRAME_LENGTH);
  }

  return { frames, remainder: buffer };
};

export const parseEkoUltraFrame = (frameBytes) => {
  const bytes = toUint8Array(frameBytes);
  if (bytes.length !== EKO_ULTRA_FRAME_LENGTH) {
    return null;
  }

  const fat = parseEkoUltraMetric(bytes[0], bytes[1]);
  const snf = parseEkoUltraMetric(bytes[2], bytes[3]);
  if (fat === null || snf === null) {
    return null;
  }
  // Reject ASCII printable streams (e.g. weighing scale text where ' ' is 0x20 -> 20.x and digits are 0x30-0x39 -> 30.x-39.x).
  if (Number(fat) >= 20 || Number(snf) >= 20) {
    return null;
  }

  const clr = parseEkoUltraMetric(bytes[4], bytes[5]);
  const water = parseEkoUltraMetric(bytes[6], bytes[7]);

  return {
    fat,
    snf,
    clr: clr ?? "",
    water: water ?? "",
    raw: formatEkoUltraFrameHex(bytes),
  };
};

const startAnalyzerReadLoop = (port, onData, onError) => {
  const reader = port.readable.getReader();
  analyzerReader = reader;

  analyzerReadTask = (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    let byteBuffer = new Uint8Array(0);
    let burstBuffer = new Uint8Array(0);
    let lastEkoChunkAt = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || value.length === 0) continue;

        if (isEkoUltraAnalyzer(activeAnalyzerType)) {
          buffer = "";
          const now = Date.now();
          if (
            lastEkoChunkAt > 0 &&
            now - lastEkoChunkAt > EKO_ULTRA_IDLE_RESET_MS
          ) {
            byteBuffer = new Uint8Array(0);
            burstBuffer = new Uint8Array(0);
          }
          lastEkoChunkAt = now;

          const incomingBytes = toUint8Array(value);
          byteBuffer = concatUint8Arrays(byteBuffer, incomingBytes);
          burstBuffer = concatUint8Arrays(burstBuffer, incomingBytes);
          const { frames, remainder } = extractEkoUltraFrames(byteBuffer);
          byteBuffer = remainder;

          if (frames.length === 0) {
            const burstHex = formatEkoUltraFrameHex(burstBuffer);
            onData?.(burstHex, null);
            notifyAnalyzerListeners({
              connected: true,
              burstHex,
              byteCount: burstBuffer.length,
            });
            continue;
          }

          for (const frameBytes of frames) {
            const parsed = parseEkoUltraFrame(frameBytes);
            const frameHex = formatEkoUltraFrameHex(frameBytes);
            const displayHex =
              burstBuffer.length > EKO_ULTRA_FRAME_LENGTH
                ? formatEkoUltraFrameHex(burstBuffer)
                : frameHex;
            onData?.(displayHex, parsed);
            notifyAnalyzerListeners({
              connected: true,
              frame: frameHex,
              chunk: frameHex,
              burstHex: displayHex,
              byteCount:
                burstBuffer.length > EKO_ULTRA_FRAME_LENGTH
                  ? burstBuffer.length
                  : EKO_ULTRA_FRAME_LENGTH,
              ...(parsed
                ? {
                    fat: parsed.fat,
                    snf: parsed.snf,
                    clr: parsed.clr,
                    water: parsed.water,
                  }
                : {}),
            });
          }
          if (remainder.length === 0) {
            burstBuffer = new Uint8Array(0);
          }
          continue;
        }

        byteBuffer = new Uint8Array(0);
        burstBuffer = new Uint8Array(0);
        lastEkoChunkAt = 0;
        const chunk = decoder.decode(value, { stream: true });
        if (!chunk) continue;
        buffer += chunk;
        const { frames, remainder } = isKsheeraAnalyzer(activeAnalyzerType)
          ? extractKsheeraFrames(buffer)
          : isLactoAnalyzer(activeAnalyzerType)
            ? extractLactoFrames(buffer)
            : extractAnalyzerFrames(buffer);
        buffer = remainder;
        for (const frame of frames) {
          const parsed = parseAnalyzerFrame(frame);
          onData?.(frame, parsed);
          notifyAnalyzerListeners({
            connected: true,
            frame,
            chunk: frame,
            ...(parsed
              ? {
                  fat: parsed.fat,
                  snf: parsed.snf,
                  ...(parsed.clr !== undefined ? { clr: parsed.clr } : {}),
                  ...(parsed.water !== undefined ? { water: parsed.water } : {}),
                }
              : {}),
          });
        }
      }
    } catch (error) {
      if (!disconnectRequested) {
        onError?.(error);
        notifyAnalyzerListeners({ connected: false, error });
      }
    } finally {
      reader.releaseLock();
      if (analyzerReader === reader) analyzerReader = null;

      if (!disconnectRequested && analyzerPort === port) {
        analyzerPort = null;
        notifyAnalyzerListeners({ connected: false });
        await closePortSilently(port);
      }
    }
  })();
};

export const autoConnectSerialAnalyzer = async (
  onData,
  onError,
  options = {}
) => {
  if (
    !isSerialAnalyzerSupported() ||
    typeof navigator.serial?.getPorts !== "function"
  ) {
    return null;
  }

  if (options?.autoConnect === false) return null;

  const storedConfig = getStoredSerialAnalyzerConfig();
  const shouldAutoConnect =
    typeof options?.autoConnect === "boolean"
      ? options.autoConnect
      : Boolean(storedConfig?.autoConnect);
  if (!shouldAutoConnect) return null;

  if (options?.analyzerType !== undefined) {
    setSerialAnalyzerType(options.analyzerType);
  }
  if (disconnectPromise) await disconnectPromise;
  if (analyzerPort) {
    return {
      connected: true,
      alreadyConnected: true,
    };
  }

  if (autoConnectPromise) return autoConnectPromise;

  autoConnectPromise = (async () => {
    const candidatePorts = await resolvePermittedAnalyzerCandidates(
      storedConfig,
      {
        selectedAnalyzer:
          options?.selectedAnalyzer || storedConfig?.selectedAnalyzer || "",
        selectedScale: options?.selectedScale || "",
      },
    );
    if (candidatePorts.length === 0) return null;

    const serialSettings = normalizeSerialAnalyzerSettings(
      options?.serialSettings || options || storedConfig || {}
    );
    const totalTimeoutMs =
      Number.isFinite(Number(options?.timeoutMs)) && Number(options.timeoutMs) > 0
        ? Number(options.timeoutMs)
        : DEFAULT_CONNECT_TIMEOUT_MS;
    const perCandidateTimeoutMs =
      candidatePorts.length > 1
        ? Math.max(2500, Math.floor(totalTimeoutMs / candidatePorts.length))
        : totalTimeoutMs;
    let openedPort = null;
    let lastOpenError = null;
    for (const candidatePort of candidatePorts) {
      try {
        await openPortWithTimeout(
          candidatePort,
          serialSettings,
          perCandidateTimeoutMs,
        );
        openedPort = candidatePort;
        break;
      } catch (err) {
        lastOpenError = err;
      }
    }
    if (!openedPort) {
      throw lastOpenError || new Error(ANALYZER_NOT_CONNECTED_MESSAGE);
    }

    let resolvedPortIndex = null;
    try {
      const permittedPorts = await navigator.serial.getPorts();
      if (Array.isArray(permittedPorts)) {
        const idx = permittedPorts.indexOf(openedPort);
        if (idx >= 0) resolvedPortIndex = idx;
      }
    } catch (_) {
      // Optional portIndex lookup.
    }

    analyzerPort = openedPort;
    pairedAnalyzerPort = openedPort;
    disconnectRequested = false;
    saveSerialAnalyzerConfig(openedPort, serialSettings, {
      selectedAnalyzer:
        typeof options?.selectedAnalyzer === "string" &&
        options.selectedAnalyzer.trim()
          ? options.selectedAnalyzer.trim()
          : undefined,
      portIndex: resolvedPortIndex ?? undefined,
      autoConnect: true,
    });
    notifyAnalyzerListeners({ connected: true });
    startAnalyzerReadLoop(openedPort, onData, onError);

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

export const connectSerialAnalyzer = async (
  onData,
  onError,
  options = {}
) => {
  if (!isSerialAnalyzerSupported()) {
    throw new Error(
      "Milk analyzer connection requires Chrome or Edge with Web Serial support."
    );
  }

  if (options?.analyzerType !== undefined) {
    setSerialAnalyzerType(options.analyzerType);
  }
  if (disconnectPromise) await disconnectPromise;
  if (analyzerPort) {
    return {
      connected: true,
      alreadyConnected: true,
    };
  }

  const storedConfig = getStoredSerialAnalyzerConfig();
  const serialSettings = normalizeSerialAnalyzerSettings(
    options?.serialSettings || options || storedConfig || {}
  );

  let port = options?.forcePicker
    ? null
    : await resolvePermittedAnalyzerPort(
        storedConfig,
        {
          selectedAnalyzer:
            options?.selectedAnalyzer || storedConfig?.selectedAnalyzer || "",
          selectedScale: options?.selectedScale || "",
        },
      );

  if (!port) {
    port = await requestSerialAnalyzerPort();
    pairedAnalyzerPort = port;
  }

  let resolvedPortIndex = null;
  if (typeof navigator.serial?.getPorts === "function") {
    try {
      const permittedPorts = await navigator.serial.getPorts();
      if (Array.isArray(permittedPorts)) {
        const idx = permittedPorts.indexOf(port);
        if (idx >= 0) resolvedPortIndex = idx;
      }
    } catch (_) {
      // Optional portIndex lookup.
    }
  }

  await openPortWithTimeout(port, serialSettings, options?.timeoutMs);

  analyzerPort = port;
  disconnectRequested = false;
  saveSerialAnalyzerConfig(port, serialSettings, {
    selectedAnalyzer:
      typeof options?.selectedAnalyzer === "string" &&
      options.selectedAnalyzer.trim()
        ? options.selectedAnalyzer.trim()
        : undefined,
    portIndex: resolvedPortIndex ?? undefined,
  });
  notifyAnalyzerListeners({ connected: true });
  startAnalyzerReadLoop(port, onData, onError);

  return {
    connected: true,
    alreadyConnected: false,
    baudRate: serialSettings.baudRate,
  };
};

export const disconnectSerialAnalyzer = async () => {
  if (disconnectPromise) return disconnectPromise;
  const port = analyzerPort;
  if (!port) return;

  disconnectRequested = true;
  disconnectPromise = (async () => {
    try {
      if (analyzerReader) await analyzerReader.cancel().catch(() => {});
      if (analyzerReadTask) await analyzerReadTask.catch(() => {});
      await closePortSilently(port);
    } finally {
      analyzerReader = null;
      analyzerReadTask = null;
      analyzerPort = null;
      notifyAnalyzerListeners({ connected: false });
    }
  })().finally(() => {
    disconnectPromise = null;
  });

  return disconnectPromise;
};
