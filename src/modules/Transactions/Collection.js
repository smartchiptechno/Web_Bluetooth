import React, { useState, useEffect, useRef } from "react";
import {
  Container,
  Form,
  Button,
  Row,
  Col,
  Alert,
  InputGroup,
  Card,
} from "react-bootstrap";
import { GiCow, GiBison } from "react-icons/gi";
import "./Collection.scss";

import {
  FaRupeeSign,
  FaGift,
  FaKeyboard,
  FaTint,
  FaUser,
  FaPercent,
  FaPrint,
  FaWeightHanging,
  FaFilePdf,
} from "react-icons/fa";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { FaBottleDroplet } from "react-icons/fa6"; // if using FA6

import {
  useAddRecordMutation,
  useUpdateRecordMutation,
  useGetRecordByCodeDateShiftQuery,
  useGetRecordsByDateShiftQuery,
} from "./recordApiSlice";
import {
  useEditDeviceMutation,
  useGetDeviceByCodeQuery,
  useGetDeviceByIdQuery,
} from "../device/store/deviceEndPoint";
import { UserTypeHook } from "../../shared/hooks/userTypeHook";
import { roles } from "../../shared/utils/appRoles";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { errorToast, successToast } from "../../shared/utils/appToaster";
import { initial } from "lodash";
import {
  autoConnectBluetoothPrinter,
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getBluetoothPrinterState,
  getSavedPrinterCompatibility,
  getStoredDeviceKey,
  isBluetoothPrinterSupported,
  printMilkReceipt,
  saveSelectedBluetoothPrinter,
  subscribeBluetoothPrinter,
} from "../../shared/utils/bluetoothPrinter";
import {
  autoConnectSerialScale,
  connectSerialScale,
  disconnectSerialScale,
  formatScaleWeight,
  getSavedScaleCompatibility,
  getStoredSerialScaleConfig,
  isSerialScaleConnected,
  isSerialScaleSupported,
  normalizeWeighingScaleSettings,
  reconnectSavedSerialScale,
  setSerialScaleAccuracy,
  setSerialScaleSettings,
  setSerialScaleAutoConnect,
  sendScaleCommand,
  subscribeSerialScale,
  toDbWeighingScaleSettings,
} from "../../shared/utils/serialScale";
import {
  autoConnectSerialAnalyzer,
  connectSerialAnalyzer,
  disconnectSerialAnalyzer,
  getStoredSerialAnalyzerConfig,
  isSerialAnalyzerConnected,
  isSerialAnalyzerSupported,
  normalizeAnalyzerSettings,
  setSerialAnalyzerAutoConnect,
  subscribeSerialAnalyzer,
} from "../../shared/utils/serialAnalyzer";

const normalizeMilkType = (milkType) => {
  const normalizedType = String(milkType || "")
    .trim()
    .toUpperCase();
  if (normalizedType === "C" || normalizedType === "COW") return "C";
  if (
    normalizedType === "B" ||
    normalizedType === "BUF" ||
    normalizedType === "BUFFALO"
  ) {
    return "B";
  }
  return "";
};

const formatRecordMode = (mode) => {
  const normalized = String(mode ?? "")
    .trim()
    .toUpperCase();
  if (!normalized) return "—";
  if (normalized === "AUTO" || normalized === "A" || normalized === "1") {
    return "AUTO";
  }
  if (normalized === "MANUAL" || normalized === "M" || normalized === "0") {
    return "MANUAL";
  }
  return normalized;
};

export default function MilkEntryPage() {
  const [printerState, setPrinterState] = useState(() =>
    getBluetoothPrinterState(),
  );
  const printerName = printerState.connected ? printerState.deviceName : "";
  const [printerMatchStatus, setPrinterMatchStatus] = useState("checking");
  const [printerConnectionError, setPrinterConnectionError] = useState("");
  const [isPrinterBusy, setIsPrinterBusy] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const printerPrintLockRef = useRef(false);
  const submitLockRef = useRef(false);
  const lastPrintRef = useRef({ key: "", at: 0 });
  const canEnterQuantityRef = useRef(false);
  const canAcceptAnalyzerReadingRef = useRef(false);
  const scaleAccuracyMlRef = useRef(100);
  const redirectedPairingKeyRef = useRef("");
  const notifiedPrinterPairingKeyRef = useRef("");
  const quantityInputRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const [focusQuantityAfterSnf, setFocusQuantityAfterSnf] = useState(false);
  const [isSnfEntryFinalized, setIsSnfEntryFinalized] = useState(false);
  const [isScaleConnected, setIsScaleConnected] = useState(() =>
    isSerialScaleConnected(),
  );
  const [scaleMatchStatus, setScaleMatchStatus] = useState("checking");
  const [scaleConnectionError, setScaleConnectionError] = useState("");
  const [isScaleBusy, setIsScaleBusy] = useState(false);
  const [isAnalyzerConnected, setIsAnalyzerConnected] = useState(() =>
    isSerialAnalyzerConnected(),
  );
  const [isAnalyzerBusy, setIsAnalyzerBusy] = useState(false);
  const [analyzerConnectionError, setAnalyzerConnectionError] = useState("");
  const [scaleConfig, setScaleConfig] = useState(() =>
    getStoredSerialScaleConfig(),
  );
  const [scaleBaudRate, setScaleBaudRate] = useState("");
  const [tareCommand, setTareCommand] = useState("");
  const [isAutoTareEnabled, setIsAutoTareEnabled] = useState(false);
  const [weightMode, setWeightMode] = useState("MANUAL");
  const [analyzerMode, setAnalyzerMode] = useState("MANUAL");
  const userInfo = useSelector((state) => state.userInfoSlice.userInfo);
  const userType = UserTypeHook();
  const isDairy = userType === roles.DAIRY;
  const isDevice = userType === roles.DEVICE;
  const deviceid = userInfo?.deviceid;
  const dairyCode = userInfo?.dairyCode;

  // Fetch devices for Dairy, or single device for Device user
  const { data: dairyDevices = [], isLoading: isDairyLoading } =
    useGetDeviceByCodeQuery(dairyCode, { skip: !isDairy || !dairyCode });
  const { data: deviceData, isLoading: isDeviceLoading } =
    useGetDeviceByIdQuery(deviceid, { skip: !isDevice });
  const deviceList = isDairy ? dairyDevices : deviceData ? [deviceData] : [];

  const [deviceCode, setDeviceCode] = useState("");
  const { data: selectedDeviceDetails, isFetching: isSelectedDeviceFetching } =
    useGetDeviceByIdQuery(deviceCode, {
      skip: !deviceCode,
      refetchOnMountOrArgChange: true,
    });
  const [commissionRate, setCommissionRate] = useState(0);
  const [sampleDate, setSampleDate] = useState(""); // e.g., "2025-08-07"
  const [sampleShift, setSampleShift] = useState("MORNING"); // or determine dynamically
  const [isEditRecord, setIsEditRecord] = useState(false);

  const initialState = {
    id: "",
    code: "",
    milktype: "",
    fat: "",
    snf: "",
    clr: "",
    water: "",
    rate: "",
    qty: "",
    incentive: "",
    amount: "",
    totalAmount: "",
  };

  const [form, setForm] = useState(initialState);
  const [ratedMilkType, setRatedMilkType] = useState("");
  const [recordSampleTime, setRecordSampleTime] = useState("");

  useEffect(() => {
    let isMounted = true;
    const unsubscribe = subscribeBluetoothPrinter((nextState) => {
      setPrinterState(nextState);
      if (nextState.connected) {
        setPrinterConnectionError("");
      }
    });
    const unsubscribeScale = subscribeSerialScale((scaleState) => {
      if (!isMounted) return;
      setIsScaleConnected(scaleState.connected);
      if (scaleState.connected) {
        setScaleConnectionError("");
      }
      if (
        scaleState.weight !== undefined &&
        isScaleAutoModeRef.current &&
        canEnterQuantityRef.current
      ) {
        const quantity = formatScaleWeight(
          scaleState.weight,
          scaleAccuracyMlRef.current,
        );
        setForm((prev) => ({ ...prev, qty: quantity }));
        setWeightMode("AUTO");
      }
      if (scaleState.error) {
        const message =
          scaleState.error.message ||
          "Weighing scale not connected. Connection to weighing scale was lost.";
        setScaleConnectionError(message);
        errorToast(message);
      }
    });
    const unsubscribeAnalyzer = subscribeSerialAnalyzer((analyzerState) => {
      if (!isMounted) return;
      setIsAnalyzerConnected(analyzerState.connected);
      if (analyzerState.connected) {
        setAnalyzerConnectionError("");
      }
      if (
        analyzerState.fat !== undefined &&
        analyzerState.snf !== undefined &&
        isAnalyzerAutoModeRef.current &&
        canAcceptAnalyzerReadingRef.current
      ) {
        setForm((prev) => ({
          ...prev,
          fat: analyzerState.fat,
          snf: analyzerState.snf,
        }));
        setAnalyzerMode("AUTO");
        setIsSnfEntryFinalized(true);
        setFocusQuantityAfterSnf(true);
      }
      if (analyzerState.error) {
        const message =
          analyzerState.error.message ||
          "Milk analyzer not connected. Connection to milk analyzer was lost.";
        setAnalyzerConnectionError(message);
        errorToast(message);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
      unsubscribeScale();
      unsubscribeAnalyzer();
    };
  }, []);

  const [addRecord] = useAddRecordMutation();
  const [updateRecord] = useUpdateRecordMutation();
  const [editDevice] = useEditDeviceMutation();

  const {
    data: shiftData,
    isSuccess: isShiftSuccess,
    isFetching: isShiftFetching, // <-- Add this
  } = useGetRecordsByDateShiftQuery(
    {
      devicecode: deviceCode,
      date: sampleDate,
      shift: sampleShift,
    },
    { skip: !(deviceCode && sampleDate && sampleShift) }, // skip if no code entered yet
  );

  const [member, setMember] = useState({});

  // Always derive members from deviceList and deviceCode, and merge full device details from DB
  const listDevice = deviceList.find((dev) => dev.deviceid === deviceCode);
  const rawDeviceDetails =
    selectedDeviceDetails?.device ||
    selectedDeviceDetails?.data ||
    selectedDeviceDetails;
  const resolvedDeviceDetails = Array.isArray(rawDeviceDetails)
    ? rawDeviceDetails[0]
    : rawDeviceDetails;
  const selectedDevice = resolvedDeviceDetails
    ? {
        ...(listDevice || {}),
        ...resolvedDeviceDetails,
        weighingScaleSettings:
          resolvedDeviceDetails.weighingScaleSettings ??
          listDevice?.weighingScaleSettings,
        bluetoothPrinterSettings:
          resolvedDeviceDetails.bluetoothPrinterSettings ??
          listDevice?.bluetoothPrinterSettings,
        analyzerSettings:
          resolvedDeviceDetails.analyzerSettings ??
          listDevice?.analyzerSettings,
        milkAnalyzerSettings:
          resolvedDeviceDetails.milkAnalyzerSettings ??
          listDevice?.milkAnalyzerSettings,
      }
    : listDevice;
  const members = selectedDevice?.members || [];
  const selectedScaleSettings = selectedDevice?.weighingScaleSettings;
  const scaleSettingsSummary = normalizeWeighingScaleSettings(
    selectedScaleSettings,
  );
  const parseOptionalBoolean = (value) => {
    if (typeof value === "boolean") return value;
    if (value === "Y" || value === "true") return true;
    if (value === "N" || value === "false") return false;
    return undefined;
  };
  const dbSelectedScale =
    typeof selectedScaleSettings?.selectedScale === "string"
      ? selectedScaleSettings.selectedScale.trim()
      : "";
  const dbBaudRate = selectedScaleSettings?.baudRate;
  const dbDataBits = selectedScaleSettings?.dataBits;
  const dbParity =
    selectedScaleSettings?.parityBit ?? selectedScaleSettings?.parity;
  const dbStopBits =
    selectedScaleSettings?.stopBit ?? selectedScaleSettings?.stopBits;
  const dbAccuracy =
    selectedScaleSettings?.accuracy ?? selectedScaleSettings?.accuracyMl;
  const dbTareCommand =
    typeof selectedScaleSettings?.tareCommand === "string"
      ? selectedScaleSettings.tareCommand
      : "";
  const dbAutoTare = parseOptionalBoolean(selectedScaleSettings?.autoTare);
  const dbAutoConnect = parseOptionalBoolean(
    selectedScaleSettings?.autoConnect,
  );
  const dbPrinterSettings = selectedDevice?.bluetoothPrinterSettings;
  const dbSelectedPrinter =
    typeof dbPrinterSettings?.selectedPrinter === "string"
      ? dbPrinterSettings.selectedPrinter.trim()
      : "";
  const dbPrinterDeviceId =
    typeof dbPrinterSettings?.deviceId === "string"
      ? dbPrinterSettings.deviceId.trim()
      : "";
  const dbPrinterAutoConnect = parseOptionalBoolean(
    dbPrinterSettings?.autoConnect,
  );
  const selectedAnalyzerSettings =
    selectedDevice?.analyzerSettings ?? selectedDevice?.milkAnalyzerSettings;
  const analyzerSettingsSummary = normalizeAnalyzerSettings(
    selectedAnalyzerSettings,
  );
  const dbSelectedAnalyzer =
    typeof selectedAnalyzerSettings?.selectedAnalyzer === "string"
      ? selectedAnalyzerSettings.selectedAnalyzer.trim()
      : "";
  const dbAnalyzerAutoConnect = parseOptionalBoolean(
    selectedAnalyzerSettings?.autoConnect,
  );
  const matchedStoredPrinter = printerState.storedDevices.find(
    (item) =>
      (dbPrinterDeviceId && item.id === dbPrinterDeviceId) ||
      (dbSelectedPrinter &&
        (item.name === dbSelectedPrinter ||
          item.rawName === dbSelectedPrinter)),
  );
  const savedPrinterTarget =
    dbSelectedPrinter || dbPrinterDeviceId
      ? {
          id: dbPrinterDeviceId || matchedStoredPrinter?.id || "",
          name:
            dbSelectedPrinter ||
            matchedStoredPrinter?.name ||
            "Bluetooth Printer",
          rawName: matchedStoredPrinter?.rawName || dbSelectedPrinter || "",
          serviceUuid:
            dbPrinterSettings?.serviceUuid ??
            matchedStoredPrinter?.serviceUuid ??
            null,
          transport: matchedStoredPrinter?.transport,
          autoConnect:
            typeof dbPrinterAutoConnect === "boolean"
              ? dbPrinterAutoConnect
              : matchedStoredPrinter?.autoConnect !== false,
        }
      : printerState.storedDevices[0] || null;
  const savedPrinterLabel = savedPrinterTarget?.name || "";

  useEffect(() => {
    if (!selectedDevice || isSelectedDeviceFetching) return undefined;

    if (selectedScaleSettings) {
      const savedSettings = scaleSettingsSummary;
      scaleAccuracyMlRef.current = savedSettings.accuracyMl;
      setSerialScaleSettings(savedSettings);
      setSerialScaleAccuracy(savedSettings.accuracyMl);
    }

    if (typeof dbAutoConnect === "boolean") {
      setSerialScaleAutoConnect(dbAutoConnect);
      setScaleConfig(getStoredSerialScaleConfig());
    }
    let isMounted = true;
    const syncedDbPrinter =
      dbPrinterSettings &&
      typeof dbPrinterSettings === "object" &&
      (dbSelectedPrinter || dbPrinterDeviceId)
        ? saveSelectedBluetoothPrinter({
            ...dbPrinterSettings,
            autoConnect:
              typeof dbPrinterAutoConnect === "boolean"
                ? dbPrinterAutoConnect
                : matchedStoredPrinter?.autoConnect !== false,
          })
        : null;
    const effectivePrinterTarget =
      syncedDbPrinter ||
      savedPrinterTarget ||
      getBluetoothPrinterState().storedDevices[0] ||
      null;
    const shouldPrinterAutoConnect =
      typeof dbPrinterAutoConnect === "boolean"
        ? dbPrinterAutoConnect
        : effectivePrinterTarget?.autoConnect !== false;

    setTareCommand(dbTareCommand);
    setIsAutoTareEnabled(dbAutoTare === true);
    setScaleBaudRate(
      dbBaudRate !== undefined && dbBaudRate !== null && dbBaudRate !== ""
        ? String(dbBaudRate)
        : "",
    );

    const storedConfig = getStoredSerialScaleConfig();
    const effectiveSelectedScale =
      dbSelectedScale || storedConfig?.scaleName || "";
    const shouldAutoConnect =
      typeof dbAutoConnect === "boolean"
        ? dbAutoConnect
        : storedConfig?.autoConnect === true;

    const storedAnalyzerConfig = getStoredSerialAnalyzerConfig();
    const effectiveSelectedAnalyzer =
      dbSelectedAnalyzer || storedAnalyzerConfig?.selectedAnalyzer || "";
    const effectiveAnalyzerSettings = selectedAnalyzerSettings
      ? analyzerSettingsSummary
      : storedAnalyzerConfig || analyzerSettingsSummary;
    const shouldAutoConnectAnalyzer =
      typeof dbAnalyzerAutoConnect === "boolean"
        ? dbAnalyzerAutoConnect
        : storedAnalyzerConfig?.autoConnect === true;

    if (typeof dbAnalyzerAutoConnect === "boolean") {
      setSerialAnalyzerAutoConnect(dbAnalyzerAutoConnect);
    }

    setPrinterConnectionError("");
    setScaleConnectionError("");
    setAnalyzerConnectionError("");

    const notifyScalePairingNeeded = (reason) => {
      if (!isSerialScaleSupported()) return;
      const message =
        reason === "no_scale_selected"
          ? "No weighing scale saved. Please pair a weighing scale first."
          : `Saved scale "${effectiveSelectedScale}" is not paired with Bluetooth. Please pair your weighing scale first.`;
      setScaleConnectionError(message);
      const alertKey = `${deviceCode}:${reason}:${effectiveSelectedScale}`;
      if (redirectedPairingKeyRef.current === alertKey) return;
      redirectedPairingKeyRef.current = alertKey;
      errorToast(message);
    };

    const BLUETOOTH_RFCOMM_SETTLE_MS = 800;
    const BLUETOOTH_GATT_SETTLE_MS = 200;
    const settleBluetoothRadio = async (
      hasPriorHandshake,
      delayMs = BLUETOOTH_RFCOMM_SETTLE_MS,
    ) => {
      if (!hasPriorHandshake) return;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    };

    const connectScaleStep = async () => {
      try {
        const compatibility = await getSavedScaleCompatibility(
          effectiveSelectedScale,
        );
        if (!isMounted) return false;
        if (!compatibility.compatible) {
          const nextStatus =
            compatibility.reason === "no_scale_selected"
              ? "no_scale_selected"
              : "incompatible";
          setScaleMatchStatus(nextStatus);
          if (isSerialScaleConnected()) {
            disconnectSerialScale()
              .then(() => {
                if (isMounted) setIsScaleConnected(false);
              })
              .catch(() => {});
          }
          if (compatibility.reason !== "unsupported") {
            notifyScalePairingNeeded(compatibility.reason);
          }
          return false;
        }

        redirectedPairingKeyRef.current = "";
        setScaleMatchStatus("compatible");
        if (!shouldAutoConnect) return false;

        setIsScaleBusy(true);
        try {
          const result = await autoConnectSerialScale(undefined, undefined, {
            autoConnect: true,
            selectedScale: effectiveSelectedScale,
            serialSettings: scaleSettingsSummary,
          });
          if (!isMounted) return true;
          if (result?.connected) {
            setIsScaleConnected(true);
            setScaleConnectionError("");
            setScaleConfig(getStoredSerialScaleConfig());
            if (!result.alreadyConnected) {
              successToast(
                `${effectiveSelectedScale || "Weighing scale"} connected automatically.`,
              );
            }
          } else {
            setScaleMatchStatus("incompatible");
            notifyScalePairingNeeded("not_paired");
          }
        } catch (err) {
          if (!isMounted) return true;
          const message =
            err?.message ||
            "Weighing scale not connected. Paired weighing scale is not available or gave no response.";
          setIsScaleConnected(false);
          setScaleConnectionError(message);
          errorToast(message);
        } finally {
          if (isMounted) setIsScaleBusy(false);
        }
        return true;
      } catch {
        if (isMounted) setScaleMatchStatus("incompatible");
        return false;
      }
    };

    const connectAnalyzerStep = async (hasPriorHandshake) => {
      if (!shouldAutoConnectAnalyzer || isSerialAnalyzerConnected()) {
        return false;
      }

      await settleBluetoothRadio(hasPriorHandshake);
      if (!isMounted) return false;

      setIsAnalyzerBusy(true);
      try {
        const result = await autoConnectSerialAnalyzer(undefined, undefined, {
          autoConnect: true,
          selectedAnalyzer: effectiveSelectedAnalyzer,
          serialSettings: effectiveAnalyzerSettings,
          timeoutMs: 12000,
        });
        if (!isMounted) return true;
        if (result?.connected) {
          setIsAnalyzerConnected(true);
          setAnalyzerConnectionError("");
          if (!result.alreadyConnected) {
            successToast(
              `${effectiveSelectedAnalyzer || "Milk analyzer"} connected automatically.`,
            );
          }
        } else if (effectiveSelectedAnalyzer) {
          const message = `Saved milk analyzer "${effectiveSelectedAnalyzer}" is not paired with Bluetooth. Please pair your milk analyzer first.`;
          setIsAnalyzerConnected(false);
          setAnalyzerConnectionError(message);
          errorToast(message);
        }
      } catch (err) {
        if (!isMounted) return true;
        const message =
          err?.message ||
          "Milk analyzer not connected. Paired milk analyzer is not available or gave no response.";
        setIsAnalyzerConnected(false);
        setAnalyzerConnectionError(message);
        errorToast(message);
      } finally {
        if (isMounted) setIsAnalyzerBusy(false);
      }
      return true;
    };

    const connectPrinterStep = async (hasPriorHandshake) => {
      if (!effectivePrinterTarget) {
        setPrinterMatchStatus("no_printer_selected");
        return;
      }
      if (!isBluetoothPrinterSupported()) {
        setPrinterMatchStatus("unsupported");
        return;
      }

      try {
        const compatibility = await getSavedPrinterCompatibility(
          effectivePrinterTarget,
        );
        if (!isMounted) return;
        if (!compatibility.compatible) {
          const nextPrinterStatus =
            compatibility.reason === "no_printer_selected"
              ? "no_printer_selected"
              : compatibility.reason === "unsupported"
                ? "unsupported"
                : "not_paired";
          setPrinterMatchStatus(nextPrinterStatus);
          if (nextPrinterStatus === "not_paired") {
            const msg = `Saved printer "${effectivePrinterTarget.name}" is not paired with Bluetooth. Please pair your Bluetooth printer first.`;
            setPrinterConnectionError(msg);
            const printerAlertKey = `${deviceCode}:${effectivePrinterTarget.id || effectivePrinterTarget.name}`;
            if (notifiedPrinterPairingKeyRef.current !== printerAlertKey) {
              notifiedPrinterPairingKeyRef.current = printerAlertKey;
              errorToast(msg);
            }
          } else if (
            nextPrinterStatus === "unsupported" &&
            shouldPrinterAutoConnect
          ) {
            setPrinterConnectionError(
              `Saved printer "${effectivePrinterTarget.name}" cannot auto-connect after reload unless Chrome Experimental Web Platform features (chrome://flags/#enable-experimental-web-platform-features) are enabled. Click Connect Printer (${effectivePrinterTarget.name}) to connect.`,
            );
          }
          return;
        }

        notifiedPrinterPairingKeyRef.current = "";
        setPrinterMatchStatus("compatible");
        if (
          !shouldPrinterAutoConnect ||
          getBluetoothPrinterState().connected
        ) {
          return;
        }

        await settleBluetoothRadio(
          hasPriorHandshake,
          BLUETOOTH_GATT_SETTLE_MS,
        );
        if (!isMounted) return;

        setIsPrinterBusy(true);
        try {
          const result = await autoConnectBluetoothPrinter({
            selectedPrinter: effectivePrinterTarget.name,
            deviceId: effectivePrinterTarget.id,
            serviceUuid: effectivePrinterTarget.serviceUuid,
            transport: effectivePrinterTarget.transport,
            autoConnect: true,
            timeoutMs: 8000,
          });
          if (!isMounted) return;
          if (result?.connected) {
            setPrinterConnectionError("");
            setPrinterState(getBluetoothPrinterState());
            if (!result.alreadyConnected) {
              successToast(
                `${result.name || effectivePrinterTarget.name} connected automatically.`,
              );
            }
          } else {
            const msg = `Bluetooth printer "${effectivePrinterTarget.name}" is not available or gave no response.`;
            setPrinterConnectionError(msg);
            errorToast(msg);
          }
        } catch (err) {
          if (!isMounted) return;
          const msg =
            err?.message ||
            `Bluetooth printer "${effectivePrinterTarget.name}" is not available or gave no response.`;
          setPrinterConnectionError(msg);
          errorToast(msg);
        } finally {
          if (isMounted) setIsPrinterBusy(false);
        }
      } catch {
        if (isMounted) setPrinterMatchStatus("not_paired");
      }
    };

    // Connect paired Bluetooth peripherals one at a time so RFCOMM/GATT handshakes never contend on the same radio.
    const runHardwareAutoConnect = async () => {
      let hasActiveHandshake = await connectScaleStep();
      if (!isMounted) return;
      const analyzerAttempted = await connectAnalyzerStep(hasActiveHandshake);
      if (!isMounted) return;
      hasActiveHandshake = hasActiveHandshake || analyzerAttempted;
      await connectPrinterStep(hasActiveHandshake);
    };

    runHardwareAutoConnect();

    return () => {
      isMounted = false;
    };
  }, [
    selectedDevice?.deviceid,
    isSelectedDeviceFetching,
    dbBaudRate,
    dbDataBits,
    dbParity,
    dbStopBits,
    dbTareCommand,
    dbAutoTare,
    dbAccuracy,
    dbSelectedScale,
    dbAutoConnect,
    dbSelectedPrinter,
    dbPrinterDeviceId,
    dbPrinterAutoConnect,
    dbSelectedAnalyzer,
    dbAnalyzerAutoConnect,
  ]);

  const serverSettings = selectedDevice?.serverSettings || [];
  const isScaleAutoMode = serverSettings?.weightMode === "1";
  const isAnalyzerAutoMode = serverSettings?.fatMode === "1";
  const isAnalyzerAutoModeRef = useRef(isAnalyzerAutoMode);
  isAnalyzerAutoModeRef.current = isAnalyzerAutoMode;
  canAcceptAnalyzerReadingRef.current = Boolean(
    deviceCode && form.code && form.milktype,
  );
  const selectedMilkType = normalizeMilkType(form.milktype || member.MILKTYPE);
  const isSnfRequired =
    (selectedMilkType === "B" && serverSettings?.useBufSnf === "Y") ||
    (selectedMilkType === "C" && serverSettings?.useCowSnf === "Y");
  const isSnfValueComplete = (value) => {
    const normalizedValue = String(value ?? "").trim();
    return (
      normalizedValue !== "" &&
      !normalizedValue.endsWith(".") &&
      Number.isFinite(Number(normalizedValue))
    );
  };
  const isSnfComplete = !isSnfRequired || isSnfValueComplete(form.snf);
  const isSnfReadyForQuantity =
    !isSnfRequired ||
    (isSnfComplete &&
      (isEditRecord || isAnalyzerAutoMode || isSnfEntryFinalized));
  canEnterQuantityRef.current = isSnfReadyForQuantity;
  const isScaleAutoModeRef = useRef(isScaleAutoMode);
  isScaleAutoModeRef.current = isScaleAutoMode;
  const quantityModeLabel = isScaleAutoMode ? "AUTO" : "MANUAL";

  useEffect(() => {
    if (
      !focusQuantityAfterSnf ||
      !isSnfReadyForQuantity ||
      !form.rate ||
      Number(form.rate) <= 0 ||
      isScaleAutoMode
    ) {
      return;
    }

    quantityInputRef.current?.focus();
    setFocusQuantityAfterSnf(false);
  }, [
    focusQuantityAfterSnf,
    form.rate,
    isScaleAutoMode,
    isSnfReadyForQuantity,
  ]);

  const fatBufTable = selectedDevice?.fatBufTable || [];
  const fatCowTable = selectedDevice?.fatCowTable || [];

  const snfCowTable = selectedDevice?.snfCowTable || {};
  const snfBufTable = selectedDevice?.snfBufTable || {};

  useEffect(() => {
    if (isDevice && deviceid) {
      setDeviceCode(deviceid);
    } else if (location.state?.selectedDeviceId) {
      setDeviceCode(location.state.selectedDeviceId);
    }
  }, [isDevice, deviceid, location.state?.selectedDeviceId]);

  useEffect(() => {
    if (isShiftSuccess && shiftData) {
      console.log("Fetched Shift Data:", shiftData);

      console.log("server settings", serverSettings);
    }
  }, [isShiftSuccess, shiftData]);

  useEffect(() => {
    const today = new Date();
    const formattedDate = today.toLocaleDateString("en-GB"); // DD/MM/YYYY format

    setSampleDate(formattedDate); // "YYYY-MM-DD"

    const hours = today.getHours();
    setSampleShift(hours < 12 ? "MORNING" : "EVENING");
  }, []);

  useEffect(() => {
    const fatNum = parseFloat(form.fat);
    const snfNum = parseFloat(form.snf);
    const milktype = form.milktype;

    if (!fatNum || !milktype) {
      setForm((prev) => ({ ...prev, rate: "" }));
      setRatedMilkType(normalizeMilkType(milktype));
      return;
    }

    const milkTypeCode = normalizeMilkType(milktype);
    if (!milkTypeCode) {
      setForm((prev) => ({ ...prev, rate: "" }));
      setRatedMilkType("");
      return;
    }
    setRatedMilkType(milkTypeCode);

    const isCow = milkTypeCode === "C";
    const mixedMilk = serverSettings?.mixedMilk === "Y";
    const useSnf = isCow
      ? serverSettings?.useCowSnf === "Y"
      : serverSettings?.useBufSnf === "Y";

    const cowTable = useSnf ? snfCowTable : fatCowTable;
    const bufTable = useSnf ? snfBufTable : fatBufTable;

    if (!cowTable || !bufTable) {
      setForm((prev) => ({ ...prev, rate: "" }));
      return;
    }

    const getRange = (table, isObjectFormat = false) => {
      if (isObjectFormat) {
        // When table is object (used for SNF-based rate charts)
        const { fatMin, fatMax, snfMin, snfMax } = getFatSnfRange(table);
        return { fatMin, fatMax, snfMin, snfMax };
      } else {
        // When table is array (used for FAT-only rate charts)
        const fatList = table.map((r) => r.FAT);
        const snfList = table.map((r) => r.SNF ?? 0);
        return {
          fatMin: Math.min(...fatList),
          fatMax: Math.max(...fatList),
          snfMin: Math.min(...snfList),
          snfMax: Math.max(...snfList),
        };
      }
    };

    const cowRange = getRange(cowTable, useSnf);
    const bufRange = getRange(bufTable, useSnf);

    // Default table and range
    let selectedTable = isCow ? cowTable : bufTable;
    let currentRange = isCow ? cowRange : bufRange;

    let withinRange = false;

    if (useSnf) {
      if (!form.snf || isNaN(snfNum)) {
        setForm((prev) => ({ ...prev, rate: "" }));
        return;
      }

      withinRange =
        fatNum >= currentRange.fatMin &&
        fatNum <= currentRange.fatMax &&
        snfNum >= currentRange.snfMin &&
        snfNum <= currentRange.snfMax;
    } else {
      withinRange =
        fatNum >= currentRange.fatMin && fatNum <= currentRange.fatMax;
    }

    // Mixed milk switching
    let selectedMilkTypeCode = milkTypeCode;
    if (mixedMilk && !withinRange) {
      selectedTable = isCow ? bufTable : cowTable;
      currentRange = isCow ? bufRange : cowRange;
      selectedMilkTypeCode = isCow ? "B" : "C";
    }
    setRatedMilkType(selectedMilkTypeCode);

    const clamp = (val, min, max) => Math.min(Math.max(val, min), max);

    const getFatOnlyRate = (table, fatVal) => {
      const fatList = table.map((r) => r.FAT);
      const fatMin = Math.min(...fatList);
      const fatMax = Math.max(...fatList);
      const clampedFat = clamp(fatVal, fatMin, fatMax);
      return table.find((r) => r.FAT === clampedFat)?.RATE ?? null;
    };

    const getClampedRate = (table, fatVal, snfVal) => {
      const { fatMin, fatMax, snfMin, snfMax } = getFatSnfRange(table);
      const clampedFat = clamp(fatVal, fatMin, fatMax);
      const clampedSnf = clamp(snfVal, snfMin, snfMax);
      return getMilkRate(table, clampedFat, clampedSnf);
    };

    // Check low/high fat accept flags
    const isLowFatRejected =
      fatNum < currentRange.fatMin && serverSettings?.lowFatAccept !== "Y";
    const isHighFatRejected =
      fatNum > currentRange.fatMax && serverSettings?.highFatAccept !== "Y";
    const isLowSnfRejected =
      useSnf &&
      snfNum < currentRange.snfMin &&
      serverSettings?.lowFatAccept !== "Y";
    const isHighSnfRejected =
      useSnf &&
      snfNum > currentRange.snfMax &&
      serverSettings?.highFatAccept !== "Y";

    if (
      isLowFatRejected ||
      isHighFatRejected ||
      isLowSnfRejected ||
      isHighSnfRejected
    ) {
      setForm((prev) => ({ ...prev, rate: "0.00" }));
      return;
    }

    let finalRate = useSnf
      ? getClampedRate(selectedTable, fatNum, snfNum)
      : getFatOnlyRate(selectedTable, fatNum);

    setForm((prev) => ({
      ...prev,
      rate: finalRate !== null ? Number(finalRate).toFixed(2) : "",
    }));
  }, [form.fat, form.snf, form.milktype]);

  const getFatSnfRange = (table) => {
    if (!table || Object.keys(table).length === 0) {
      return { fatMin: 0, fatMax: 0, snfMin: 0, snfMax: 0 };
    }
    const fatKeys = Object.keys(table).map(Number);
    const fatMin = Math.min(...fatKeys);
    const fatMax = Math.max(...fatKeys);

    const sampleSnfArr = table[fatMin.toFixed(1)];
    if (!sampleSnfArr || sampleSnfArr.length === 0) {
      return { fatMin, fatMax, snfMin: 0, snfMax: 0 };
    }
    const snfValues = sampleSnfArr.map((item) =>
      parseFloat(Object.keys(item)[0]),
    );
    const snfMin = Math.min(...snfValues);
    const snfMax = Math.max(...snfValues);

    return { fatMin, fatMax, snfMin, snfMax };
  };

  const getMilkRate = (table, fat, snf) => {
    const fatRow = table[fat.toFixed(1)];
    if (!fatRow) return null;

    for (const entry of fatRow) {
      const snfKey = Object.keys(entry)[0];
      if (parseFloat(snfKey) === parseFloat(snf.toFixed(1))) {
        return entry[snfKey];
      }
    }

    return null;
  };

  useEffect(() => {
    if (serverSettings?.commissionType === "Y") {
      if (member.COMMISSIONTYPE === "N") {
        // setCommissionRate(parseFloat(serverSettings?.normalCommission || 0));
        setCommissionRate((prev) =>
          parseFloat(serverSettings?.normalCommission || 0),
        );
      } else {
        const index = parseInt(member.COMMISSIONTYPE) - 1;
        setCommissionRate((prev) =>
          parseFloat(serverSettings?.specialCommission?.[index] || 0),
        );
      }
    } else setCommissionRate(0);
  }, [member]);

  useEffect(() => {
    const { rate, qty } = form;

    const rateNum = parseFloat(rate);
    const qtyNum = parseFloat(qty);
    let incentive = 0;

    if (!isNaN(rateNum) && !isNaN(qtyNum)) {
      const amount = (rateNum * qtyNum).toFixed(2);

      console.log("sudha comm", commissionRate);

      if (qtyNum) {
        incentive = qtyNum * commissionRate;
      }

      setForm((prev) => ({
        ...prev,
        incentive: incentive.toFixed(2),
        amount,
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        amount: "",
      }));
    }
  }, [form.rate, form.qty]);

  const handleChange = (e) => {
    const { name, value } = e.target;

    // Validation logic
    let updatedValue = value;

    if (name === "qty" && isScaleAutoModeRef.current) return;
    if (name === "qty" && !canEnterQuantityRef.current) return;
    if ((name === "fat" || name === "snf") && isAnalyzerAutoMode) return;
    if (name === "qty") setWeightMode("MANUAL");
    if (name === "snf" && isSnfRequired) {
      canEnterQuantityRef.current = false;
      setIsSnfEntryFinalized(false);
      setWeightMode("MANUAL");
    }

    if (name === "code") {
      if (!/^\d{0,4}$/.test(value)) return;
    } else if (name === "fat" || name === "snf" || name === "clr") {
      if (!/^\d{0,2}(\.\d{0,1})?$/.test(value)) return;
    } else if (name === "qty") {
      if (!/^\d{0,3}(\.\d{0,2})?$/.test(value)) return;
    }

    // setForm({ ...form, [name]: updatedValue });
    setForm((prev) => ({
      ...prev,
      [name]: updatedValue,
      // Clear name and milktype while typing in "code"
      ...(name === "code" && { name: "", milktype: "" }),
      ...(name === "snf" && isSnfRequired
        ? { rate: "", qty: "", amount: "", totalAmount: "" }
        : {}),
    }));
  };

  const handleDeviceChange = (e) => {
    const newDeviceCode = e.target.value;
    setDeviceCode(newDeviceCode); // Set device code first
    setForm(initialState); // Then reset form
    setMember({});
    setCommissionRate(0);
    setIsSnfEntryFinalized(false);
    setFocusQuantityAfterSnf(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);

    let newRecord = {};
    let editRecord = {};

    if (!isEditRecord) {
      const today = new Date();

      const formattedDate = today.toLocaleDateString("en-GB"); // DD/MM/YYYY format

      console.log(formattedDate);

      const now = new Date();

      const hours = String(now.getHours()).padStart(2, "0");
      const minutes = String(now.getMinutes()).padStart(2, "0");
      const seconds = String(now.getSeconds()).padStart(2, "0");

      const formattedTime = `${hours}:${minutes}:${seconds}`;

      console.log(formattedTime);
      const timePeriod = hours < 12 ? "MORNING" : "EVENING";

      console.log(timePeriod);

      newRecord = {
        DEVICEID: String(deviceCode),
        CODE: parseInt(form.code),
        MILKTYPE: form.milktype,
        FAT: parseFloat(form.fat),
        SNF: parseFloat(form.snf),
        QTY: parseFloat(form.qty),
        RATE: parseFloat(form.rate),
        SAMPLEDATE: formattedDate,
        SAMPLETIME: formattedTime,
        SHIFT: timePeriod,
        RECORDTYPE: "A",
        ANALYZERMODE: isAnalyzerAutoMode ? "AUTO" : "MANUAL",
        WEIGHTMODE: weightMode,
        CLR: 0.0, // if needed calculate
        WATER: 0.0,
        ANALYZERSAMPLETIME: formattedTime,
        INCENTIVEAMOUNT: parseFloat(form.incentive),
      };
    } else {
      editRecord = {
        id: form.id,
        CODE: parseInt(form.code),
        MILKTYPE: normalizeMilkType(form.milktype) === "C" ? "COW" : "BUF",
        FAT: parseFloat(form.fat),
        SNF: parseFloat(form.snf),
        QTY: parseFloat(form.qty),
        RATE: parseFloat(form.rate),
        RECORDTYPE: "E",
        ANALYZERMODE: analyzerMode,
        WEIGHTMODE: weightMode,
        CLR: form.clr, // if needed calculate
        WATER: form.water,
        INCENTIVEAMOUNT: parseFloat(form.incentive),
      };
    }

    try {
      const currentReceiptIndex = Array.isArray(shiftData)
        ? shiftData.findIndex((record) => record._id === form.id)
        : -1;
      const receiptData = {
        dairyName: userInfo?.dairyName || "SMARTMILK",
        receiptNo: form.id,
        receiptSerialNo: currentReceiptIndex >= 0 ? currentReceiptIndex + 1 : 0,
        deviceCode,
        memberCode: form.code,
        memberName: form.name,
        milkType:
          (ratedMilkType || normalizeMilkType(form.milktype)) === "C"
            ? "COW"
            : "BUF",
        analyzerMode: isEditRecord
          ? analyzerMode
          : isAnalyzerAutoMode
            ? "AUTO"
            : "MANUAL",
        weightMode,
        date: isEditRecord ? sampleDate : newRecord.SAMPLEDATE,
        time: isEditRecord ? recordSampleTime : newRecord.SAMPLETIME,
        shift: isEditRecord ? sampleShift : newRecord.SHIFT,
        fat: form.fat,
        snf: form.snf,
        qty: form.qty,
        rate: form.rate,
        incentive: form.incentive,
        totalAmount:
          (parseFloat(form.qty) || 0) * (parseFloat(form.rate) || 0) +
          (parseFloat(form.incentive) || 0),
        isEdited: isEditRecord,
      };

      if (isEditRecord) {
        // Update existing record
        console.log(editRecord.id);
        await updateRecord({ id: editRecord.id, ...editRecord }).unwrap();
        successToast("Record updated successfully!");
        await sendTareAfterSave();
        await printReceipt(receiptData, { onlyIfConnected: true });
        setForm(initialState);
        setIsEditRecord(false);
        setMember({});
      } else {
        const savedRecord = await addRecord(newRecord).unwrap();
        const savedRecordId =
          savedRecord?._id ||
          savedRecord?.id ||
          savedRecord?.record?._id ||
          savedRecord?.data?._id ||
          savedRecord?.insertedId ||
          savedRecord?.data?.insertedId;
        const dateDigits = newRecord.SAMPLEDATE.replace(/\D/g, "");
        const timeDigits = newRecord.SAMPLETIME.replace(/\D/g, "");
        const deviceDigits = newRecord.DEVICEID.replace(/\D/g, "");
        const fallbackReceiptNo = `C${deviceDigits
          .slice(-3)
          .padStart(3, "0")}${dateDigits.slice(0, 4)}${timeDigits}${String(
          newRecord.CODE,
        )
          .padStart(6, "0")
          .slice(-6)}`;
        successToast("Record added successfully!");
        await sendTareAfterSave();
        await printReceipt(
          {
            ...receiptData,
            receiptNo: savedRecordId || fallbackReceiptNo,
            receiptSerialNo: (shiftData?.length || 0) + 1,
          },
          { onlyIfConnected: true },
        );
        setForm(initialState);
        setMember({});
      }
    } catch (err) {
      errorToast(`Error ${isEditRecord ? "updating" : "adding"} record`);
      setForm(initialState);
      setMember({});
    } finally {
      setIsSnfEntryFinalized(false);
      setFocusQuantityAfterSnf(false);
      submitLockRef.current = false;
      setIsSubmitting(false);
    }

    // alert(`Device: ${deviceCode}\nData: ` + JSON.stringify(form, null, 2));
  };

  const handleEdit = (record) => {
    const editMember = members.find((m) => m.CODE === record.CODE);
    const amount = record.RATE * record.QTY;
    const totalAmount = amount + record.INCENTIVEAMOUNT;

    setIsEditRecord(true);

    setForm((prev) => ({
      ...prev,
      id: record._id,
      code: record.CODE || "",
      name: editMember.MEMBERNAME || "",
      milktype: editMember.MILKTYPE || "",
      fat: record.FAT?.toFixed(1) || "",
      snf: record.SNF?.toFixed(1) || "",
      clr: record.CLR?.toFixed(1) || "",
      rate: record.RATE?.toFixed(2) || "",
      qty: record.QTY?.toFixed(2) || "",
      amount: amount || "",
      incentive: record.INCENTIVEAMOUNT || "",
      totalAmount: totalAmount || "",
    }));
    setWeightMode(record.WEIGHTMODE === "AUTO" ? "AUTO" : "MANUAL");
    setRecordSampleTime(record.SAMPLETIME || "");
    setAnalyzerMode(record.ANALYZERMODE === "AUTO" ? "AUTO" : "MANUAL");
    setIsSnfEntryFinalized(true);
    setMember(editMember);
    console.log("edit Record:", form);
    console.log("server settings", serverSettings);
  };

  const handleReset = () => {
    setIsEditRecord(false);
    setForm(initialState);
    setRecordSampleTime("");
    setWeightMode("MANUAL");
    setAnalyzerMode("MANUAL");
    setIsSnfEntryFinalized(false);
    setFocusQuantityAfterSnf(false);
  };

  const sendTareAfterSave = async () => {
    if (!isAutoTareEnabled || !tareCommand) return;
    try {
      await sendScaleCommand(tareCommand);
    } catch (err) {
      errorToast(
        `Record saved, but the tare command was not sent: ${
          err.message || "scale connection failed"
        }`,
      );
    }
  };

  const persistScaleSettingsToDb = async (
    overrides,
    successMessage,
    extra = {},
  ) => {
    const nextSettings = normalizeWeighingScaleSettings({
      ...scaleSettingsSummary,
      ...overrides,
    });
    const dbScaleSettings = toDbWeighingScaleSettings(nextSettings, {
      autoConnect:
        typeof extra.autoConnect === "boolean"
          ? extra.autoConnect
          : selectedScaleSettings?.autoConnect,
      selectedScale:
        extra.selectedScale || selectedScaleSettings?.selectedScale,
    });

    scaleAccuracyMlRef.current = nextSettings.accuracyMl;
    setSerialScaleSettings(nextSettings);
    setSerialScaleAccuracy(nextSettings.accuracyMl);

    if (!deviceCode) return;

    try {
      const response = await editDevice({
        id: deviceCode,
        weighingScaleSettings: dbScaleSettings,
      }).unwrap();

      const returnedScaleSettings =
        response?.device?.weighingScaleSettings ||
        response?.weighingScaleSettings;

      if (response?.device && returnedScaleSettings === undefined) {
        errorToast(
          "Weighing scale settings were sent, but the server did not persist them.",
        );
        return;
      }

      if (returnedScaleSettings && typeof returnedScaleSettings === "object") {
        const missingKeys = Object.keys(dbScaleSettings).filter(
          (key) => returnedScaleSettings[key] === undefined,
        );
        if (missingKeys.length > 0) {
          errorToast(
            `Backend did not save weighing scale fields: ${missingKeys.join(", ")}`,
          );
          return;
        }
      }

      if (successMessage) {
        successToast(successMessage);
      }
    } catch (err) {
      errorToast(
        err?.data?.error ||
          err?.message ||
          "Could not save weighing scale settings to database",
      );
    }
  };

  const handleScaleConnectionFailure = (err) => {
    const isPickerCancel =
      err?.name === "AbortError" || err?.name === "NotFoundError";
    if (isPickerCancel) {
      errorToast("No weighing scale selected.");
      return;
    }
    const message =
      err?.message ||
      "Weighing scale not connected. Paired weighing scale is not available or gave no response.";
    setScaleConnectionError(message);
    errorToast(message);
  };

  const handleConnectScale = async () => {
    setIsScaleBusy(true);
    setScaleConnectionError("");
    try {
      await connectSerialScale(
        undefined,
        undefined,
        dbBaudRate ? Number(dbBaudRate) : undefined,
        {
          serialSettings: selectedScaleSettings
            ? scaleSettingsSummary
            : undefined,
          scaleName: dbSelectedScale || undefined,
        },
      );
      setIsScaleConnected(true);
      setScaleConnectionError("");
      setScaleMatchStatus("compatible");
      const nextConfig = getStoredSerialScaleConfig();
      setScaleConfig(nextConfig);
      const resolvedScaleName =
        dbSelectedScale ||
        nextConfig?.scaleName ||
        (nextConfig?.bluetoothServiceClassId ? "COM Port" : "");
      if (
        deviceCode &&
        resolvedScaleName &&
        resolvedScaleName !== dbSelectedScale
      ) {
        await persistScaleSettingsToDb({
          selectedScale: resolvedScaleName,
        });
      }
      successToast("Scale connected. Weight readings will fill QTY.");
    } catch (err) {
      handleScaleConnectionFailure(err);
    } finally {
      setIsScaleBusy(false);
    }
  };

  const handleDisconnectScale = async () => {
    setIsScaleBusy(true);
    try {
      await disconnectSerialScale();
      setIsScaleConnected(false);
      setScaleConnectionError("");
      successToast("Weighing scale disconnected");
    } catch (err) {
      errorToast(err.message || "Could not disconnect weighing scale");
    } finally {
      setIsScaleBusy(false);
    }
  };

  const handleReconnectSavedScale = async () => {
    setIsScaleBusy(true);
    setScaleConnectionError("");
    try {
      const result = await reconnectSavedSerialScale(undefined, undefined, {
        selectedScale: dbSelectedScale || undefined,
        serialSettings: selectedScaleSettings
          ? scaleSettingsSummary
          : undefined,
        preferStoredPort: dbAutoConnect === true,
      });
      setIsScaleConnected(true);
      setScaleConnectionError("");
      setScaleMatchStatus("compatible");
      if (!dbBaudRate) {
        setScaleBaudRate(String(result.baudRate));
      }
      setScaleConfig(getStoredSerialScaleConfig());
      successToast(`${dbSelectedScale || "Weighing scale"} connected.`);
    } catch (err) {
      handleScaleConnectionFailure(err);
    } finally {
      setIsScaleBusy(false);
    }
  };

  const handleConnectAnalyzer = async () => {
    const analyzerName =
      dbSelectedAnalyzer ||
      getStoredSerialAnalyzerConfig()?.selectedAnalyzer ||
      "";
    setIsAnalyzerBusy(true);
    setAnalyzerConnectionError("");
    try {
      await connectSerialAnalyzer(undefined, undefined, {
        selectedAnalyzer: analyzerName || undefined,
        serialSettings: selectedAnalyzerSettings
          ? analyzerSettingsSummary
          : undefined,
      });
      setIsAnalyzerConnected(true);
      setAnalyzerConnectionError("");
      successToast(
        `${analyzerName || "Milk analyzer"} connected. Waiting for FAT & SNF readings.`,
      );
    } catch (err) {
      const isPickerCancel =
        err?.name === "AbortError" || err?.name === "NotFoundError";
      if (isPickerCancel) {
        errorToast("No milk analyzer selected.");
      } else {
        const message =
          err?.message ||
          "Milk analyzer not connected. Paired milk analyzer is not available or gave no response.";
        setAnalyzerConnectionError(message);
        errorToast(message);
      }
    } finally {
      setIsAnalyzerBusy(false);
    }
  };

  const handleDisconnectAnalyzer = async () => {
    setIsAnalyzerBusy(true);
    try {
      await disconnectSerialAnalyzer();
      setIsAnalyzerConnected(false);
      setAnalyzerConnectionError("");
      successToast("Milk analyzer disconnected");
    } catch (err) {
      errorToast(err.message || "Could not disconnect milk analyzer");
    } finally {
      setIsAnalyzerBusy(false);
    }
  };

  const handleConnectPrinter = async (
    savedDevice = null,
    forcePicker = false,
  ) => {
    const activePrinterState = getBluetoothPrinterState();
    if (!savedDevice && !forcePicker && activePrinterState.connected) {
      setPrinterState(activePrinterState);
      return;
    }

    const targetPrinter =
      savedDevice ||
      (!forcePicker && printerMatchStatus === "compatible"
        ? savedPrinterTarget
        : null);
    const resolvedAutoConnect =
      typeof dbPrinterAutoConnect === "boolean" &&
      (!targetPrinter ||
        !dbSelectedPrinter ||
        targetPrinter.name === dbSelectedPrinter)
        ? dbPrinterAutoConnect
        : targetPrinter?.autoConnect;

    setIsPrinterBusy(true);
    setPrinterConnectionError("");
    try {
      const name = await connectBluetoothPrinter(
        targetPrinter
          ? {
              deviceId: targetPrinter.id,
              deviceName: targetPrinter.rawName || targetPrinter.name || "",
              serviceUuid: targetPrinter.serviceUuid,
              transport: targetPrinter.transport,
              forcePicker,
              autoConnect: resolvedAutoConnect,
            }
          : {
              deviceName: "",
              serviceUuid: null,
              transport: null,
              forcePicker,
              autoConnect:
                typeof dbPrinterAutoConnect === "boolean"
                  ? dbPrinterAutoConnect
                  : true,
            },
      );
      setPrinterMatchStatus("compatible");
      setPrinterConnectionError("");
      successToast(`Printer connected: ${name}`);
    } catch (err) {
      const msg = err.message || "Could not connect to Bluetooth printer";
      setPrinterConnectionError(msg);
      errorToast(msg);
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const handleDisconnectPrinter = async () => {
    setIsPrinterBusy(true);
    setPrinterConnectionError("");
    try {
      await disconnectBluetoothPrinter();
      successToast("Bluetooth printer disconnected");
    } catch (err) {
      errorToast(err.message || "Could not disconnect printer");
    } finally {
      setIsPrinterBusy(false);
    }
  };

  const printReceipt = async (
    receiptData,
    { onlyIfConnected = false } = {},
  ) => {
    if (printerPrintLockRef.current) return;

    const initialPrinterState = getBluetoothPrinterState();
    if (onlyIfConnected && !initialPrinterState.connected) {
      return;
    }

    const printKey = [
      receiptData.receiptNo,
      receiptData.memberCode,
      receiptData.qty,
      receiptData.rate,
      receiptData.date,
      receiptData.shift,
    ].join("|");
    const now = Date.now();
    if (
      !receiptData.isDuplicateReceipt &&
      lastPrintRef.current.key === printKey &&
      now - lastPrintRef.current.at < 2000
    ) {
      return;
    }

    printerPrintLockRef.current = true;
    lastPrintRef.current = { key: printKey, at: now };
    setIsPrinterBusy(true);
    setPrinterConnectionError("");
    try {
      let activePrinterState = getBluetoothPrinterState();
      if (onlyIfConnected && !activePrinterState.connected) {
        return;
      }
      if (!activePrinterState.connected) {
        const savedPrinter =
          savedPrinterTarget || activePrinterState.storedDevices[0];
        if (savedPrinter) {
          await connectBluetoothPrinter({
            deviceId: savedPrinter.id,
            deviceName: savedPrinter.rawName || savedPrinter.name || "",
            serviceUuid: savedPrinter.serviceUuid,
            transport: savedPrinter.transport,
            autoConnect: savedPrinter.autoConnect,
          });
        } else {
          await autoConnectBluetoothPrinter();
        }
        activePrinterState = getBluetoothPrinterState();
        setPrinterState(activePrinterState);
      }

      if (!activePrinterState.connected) {
        throw new Error(
          "Printer connection was lost. Reconnect the saved printer and try again.",
        );
      }

      await printMilkReceipt(receiptData);
    } catch (err) {
      errorToast(err.message || "Could not print receipt");
    } finally {
      printerPrintLockRef.current = false;
      setIsPrinterBusy(false);
    }
  };

  const handleCodeBlur = () => {
    if (!form.code) return; // <-- Add this line
    const enteredCode = Number(form.code);

    // Check if this code is already loaded
    if (member?.CODE !== enteredCode) {
      setForm(initialState); // Clear form first if different member code
      setMember({});
      setIsSnfEntryFinalized(false);
      setFocusQuantityAfterSnf(false);
    }

    const foundMember = members.find((m) => m.CODE === enteredCode);

    if (foundMember) {
      setForm((prev) => ({
        ...prev,
        code: enteredCode,
        name: foundMember.MEMBERNAME,
        milktype: foundMember.MILKTYPE === "C" ? "COW" : "BUF",
      }));
      setMember(foundMember);
    } else {
      setForm(initialState);
      setMember({});
      setIsSnfEntryFinalized(false);
      setFocusQuantityAfterSnf(false);
      errorToast(`Code ${form.code} not found`);
    }
  };

  const summarizeShiftRecords = (records = []) => {
    const totals = records.reduce(
      (acc, rec) => {
        const qty = Number(rec.QTY || 0);
        const rate = Number(rec.RATE || 0);
        const incentive = Number(rec.INCENTIVEAMOUNT || 0);
        const fat = Number(rec.FAT || 0);
        const snf = Number(rec.SNF || 0);
        acc.count += 1;
        acc.totalQty += qty;
        acc.totalAmount += qty * rate + incentive;
        acc.weightedFat += qty * fat;
        acc.weightedSnf += qty * snf;
        acc.sumFat += fat;
        acc.sumSnf += snf;
        return acc;
      },
      {
        count: 0,
        totalQty: 0,
        totalAmount: 0,
        weightedFat: 0,
        weightedSnf: 0,
        sumFat: 0,
        sumSnf: 0,
      },
    );
    const avgFat =
      totals.totalQty > 0
        ? totals.weightedFat / totals.totalQty
        : totals.count > 0
          ? totals.sumFat / totals.count
          : 0;
    const avgSnf =
      totals.totalQty > 0
        ? totals.weightedSnf / totals.totalQty
        : totals.count > 0
          ? totals.sumSnf / totals.count
          : 0;

    return {
      count: totals.count,
      totalQty: totals.totalQty,
      totalAmount: totals.totalAmount,
      avgFat,
      avgSnf,
    };
  };

  const shiftRecords = shiftData || [];
  const shiftSummary = summarizeShiftRecords(shiftRecords);
  const cowSummary = summarizeShiftRecords(
    shiftRecords.filter((rec) => normalizeMilkType(rec.MILKTYPE) === "C"),
  );
  const bufSummary = summarizeShiftRecords(
    shiftRecords.filter((rec) => normalizeMilkType(rec.MILKTYPE) === "B"),
  );

  const handleExportShiftPdf = () => {
    if (!shiftRecords.length) {
      errorToast("No records available to export.");
      return;
    }

    const doc = new jsPDF({ orientation: "landscape" });
    const dairyTitle = userInfo?.dairyName || "SMARTMILK";
    let currentY = 12;

    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text(`${dairyTitle} - Detailed Shift Collection`, 14, currentY);
    currentY += 7;

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(
      `Device: ${deviceCode || "-"} | Date: ${sampleDate || "-"} | Shift: ${sampleShift || "-"}`,
      14,
      currentY,
    );
    currentY += 6;

    const tableRows = shiftRecords.map((record, index) => {
      const qty = Number(record.QTY || 0);
      const rate = Number(record.RATE || 0);
      const incentive = Number(record.INCENTIVEAMOUNT || 0);
      const amount = qty * rate;
      const total = amount + incentive;
      return [
        index + 1,
        String(record.CODE ?? "").padStart(4, "0"),
        record.MILKTYPE || "",
        Number(record.FAT || 0).toFixed(1),
        formatRecordMode(record.ANALYZERMODE),
        Number(record.SNF || 0).toFixed(1),
        record.CLR ?? 0,
        qty.toFixed(2),
        formatRecordMode(record.WEIGHTMODE),
        rate.toFixed(2),
        amount.toFixed(2),
        incentive.toFixed(2),
        total.toFixed(2),
      ];
    });

    autoTable(doc, {
      startY: currentY,
      head: [
        [
          "#",
          "Code",
          "Milk",
          "FAT %",
          "FAT Mode",
          "SNF %",
          "CLR",
          "Qty (L)",
          "Qty Mode",
          "Rate",
          "Amount",
          "Incentive",
          "Total",
        ],
      ],
      body: tableRows,
      styles: { fontSize: 8 },
      theme: "grid",
    });

    const summaryStartY = (doc.lastAutoTable?.finalY || currentY) + 8;
    autoTable(doc, {
      startY: summaryStartY,
      head: [
        [
          "Summary",
          "Samples",
          "Avg FAT (%)",
          "Avg SNF (%)",
          "Total Qty (L)",
          "Total Amount (Rs.)",
        ],
      ],
      body: [
        [
          "COW",
          cowSummary.count,
          cowSummary.avgFat.toFixed(1),
          cowSummary.avgSnf.toFixed(1),
          cowSummary.totalQty.toFixed(2),
          cowSummary.totalAmount.toFixed(2),
        ],
        [
          "BUF",
          bufSummary.count,
          bufSummary.avgFat.toFixed(1),
          bufSummary.avgSnf.toFixed(1),
          bufSummary.totalQty.toFixed(2),
          bufSummary.totalAmount.toFixed(2),
        ],
        [
          "TOTAL",
          shiftSummary.count,
          shiftSummary.avgFat.toFixed(1),
          shiftSummary.avgSnf.toFixed(1),
          shiftSummary.totalQty.toFixed(2),
          shiftSummary.totalAmount.toFixed(2),
        ],
      ],
      styles: { fontSize: 9 },
      theme: "striped",
    });

    const safeDate = String(sampleDate || "shift").replace(/[\\/]/g, "-");
    doc.save(
      `Shift_Records_${deviceCode || "device"}_${safeDate}_${sampleShift || "SHIFT"}.pdf`,
    );
  };

  return (
    <Container fluid className="device-page">
      <Card className="mx-auto collection-entry-card">
        <Card.Header className="card-header-gradient d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div className="d-flex align-items-center gap-2">
            <span className="collection-title-badge">
              <FaBottleDroplet />
            </span>
            <div>
              <h4 className="mb-0 fw-semibold">Milk Entry Form</h4>
              {/* <div className="collection-header-subtitle">
                Live Weighing &amp; Receipt Collection Console
              </div> */}
            </div>
          </div>
          <div className="collection-header-meta">
            {deviceCode && (
              <span className="collection-meta-pill">
                Device: <strong>{deviceCode}</strong>
              </span>
            )}
            {sampleDate && (
              <span className="collection-meta-pill">
                Date: <strong>{sampleDate}</strong>
              </span>
            )}
            {sampleShift && (
              <span className="collection-meta-pill">
                Shift: <strong>{sampleShift}</strong>
              </span>
            )}
          </div>
        </Card.Header>
        <Card.Body className="collection-entry-body">
          <div className="collection-device-controls d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
            <span className="collection-toolbar-title">
              <span
                className={`collection-status-dot ${
                  isScaleConnected || isAnalyzerConnected || printerName
                    ? "connected"
                    : "offline"
                }`}
              />
              Hardware Connections
            </span>
            <div className="d-flex flex-wrap align-items-center gap-2">
              {isSerialAnalyzerSupported() && (
                <Button
                  type="button"
                  size="sm"
                  variant={
                    isAnalyzerConnected ? "outline-secondary" : "outline-primary"
                  }
                  disabled={isAnalyzerBusy}
                  onClick={
                    isAnalyzerConnected
                      ? handleDisconnectAnalyzer
                      : handleConnectAnalyzer
                  }
                >
                  <FaTint className="me-1" />
                  {isAnalyzerBusy
                    ? "Connecting..."
                    : isAnalyzerConnected
                      ? `Disconnect Analyzer${
                          dbSelectedAnalyzer ||
                          getStoredSerialAnalyzerConfig()?.selectedAnalyzer
                            ? ` (${dbSelectedAnalyzer || getStoredSerialAnalyzerConfig()?.selectedAnalyzer})`
                            : ""
                        }`
                      : dbSelectedAnalyzer ||
                          getStoredSerialAnalyzerConfig()?.selectedAnalyzer
                        ? `Connect Analyzer (${dbSelectedAnalyzer || getStoredSerialAnalyzerConfig()?.selectedAnalyzer})`
                        : "Connect Analyzer"}
                </Button>
              )}
              {isSerialScaleSupported() ? (
                <Button
                  type="button"
                  size="sm"
                  variant={
                    isScaleConnected ? "outline-secondary" : "outline-primary"
                  }
                  disabled={isScaleBusy}
                  onClick={
                    isScaleConnected
                      ? handleDisconnectScale
                      : scaleMatchStatus === "compatible"
                        ? handleReconnectSavedScale
                        : handleConnectScale
                  }
                >
                  <FaWeightHanging className="me-1" />
                  {isScaleBusy
                    ? "Connecting..."
                    : isScaleConnected
                      ? `Disconnect Scale${
                          dbSelectedScale ||
                          getStoredSerialScaleConfig()?.scaleName
                            ? ` (${dbSelectedScale || getStoredSerialScaleConfig()?.scaleName})`
                            : ""
                        }`
                      : dbSelectedScale ||
                          getStoredSerialScaleConfig()?.scaleName
                        ? `Connect Weighing Scale (${dbSelectedScale || getStoredSerialScaleConfig()?.scaleName})`
                        : "Connect Weighing Scale"}
                </Button>
              ) : (
                <small className="text-muted align-self-center">
                  Scale connection requires Chrome or Edge.
                </small>
              )}
              {isBluetoothPrinterSupported() &&
                (printerName ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline-secondary"
                    disabled={isPrinterBusy}
                    onClick={handleDisconnectPrinter}
                  >
                    <FaPrint className="me-1" />
                    Disconnect ({printerName})
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline-primary"
                    disabled={
                      isPrinterBusy || printerState.status === "reconnecting"
                    }
                    onClick={() =>
                      handleConnectPrinter(
                        null,
                        Boolean(
                          savedPrinterLabel &&
                          printerMatchStatus === "not_paired",
                        ),
                      )
                    }
                  >
                    <FaPrint className="me-1" />
                    {isPrinterBusy
                      ? "Connecting..."
                      : printerState.status === "reconnecting"
                        ? "Auto-connecting..."
                        : savedPrinterLabel
                          ? `Connect Printer (${savedPrinterLabel})`
                          : "Connect Printer"}
                  </Button>
                ))}
            </div>
          </div>
          {isBluetoothPrinterSupported() &&
            !printerState.connected &&
            printerConnectionError && (
              <Alert
                variant="danger"
                className="collection-connect-alert py-2 px-3 mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2"
              >
                <span className="fw-semibold">{printerConnectionError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline-danger"
                  className="py-1 px-3 fw-semibold"
                  disabled={
                    isPrinterBusy || printerState.status === "reconnecting"
                  }
                  onClick={() =>
                    handleConnectPrinter(
                      savedPrinterTarget,
                      Boolean(
                        savedPrinterLabel && printerMatchStatus === "not_paired",
                      ),
                    )
                  }
                >
                  Retry Printer
                </Button>
              </Alert>
            )}
          {isBluetoothPrinterSupported() &&
            !printerState.connected &&
            printerState.storedDevices
              .filter(
                (savedDevice) =>
                  savedDevice.autoConnect === false ||
                  (dbPrinterAutoConnect === false &&
                    dbPrinterSettings?.selectedPrinter === savedDevice.name),
              )
              .map((savedDevice) => (
                <Alert
                  key={`printer-prompt-${getStoredDeviceKey(savedDevice)}`}
                  variant="warning"
                  className="collection-connect-alert py-2 px-3 mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2"
                >
                  <span className="fw-semibold">
                    Auto-connect is off. Please connect {savedDevice.name}.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline-dark"
                    className="py-1 px-3 fw-semibold"
                    disabled={
                      isPrinterBusy || printerState.status === "reconnecting"
                    }
                    onClick={() =>
                      handleConnectPrinter(
                        savedDevice,
                        printerMatchStatus === "not_paired",
                      )
                    }
                  >
                    Connect {savedDevice.name}
                  </Button>
                </Alert>
              ))}
          {isSerialAnalyzerSupported() &&
            !isAnalyzerConnected &&
            analyzerConnectionError && (
              <Alert
                variant="danger"
                className="collection-connect-alert py-2 px-3 mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2"
              >
                <span className="fw-semibold">{analyzerConnectionError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline-danger"
                  className="py-1 px-3 fw-semibold"
                  disabled={isAnalyzerBusy}
                  onClick={handleConnectAnalyzer}
                >
                  Retry Analyzer
                </Button>
              </Alert>
            )}
          {isSerialScaleSupported() &&
            !isScaleConnected &&
            scaleConnectionError && (
              <Alert
                variant="danger"
                className="collection-connect-alert py-2 px-3 mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2"
              >
                <span className="fw-semibold">{scaleConnectionError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline-danger"
                  className="py-1 px-3 fw-semibold"
                  disabled={isScaleBusy}
                  onClick={
                    scaleMatchStatus === "compatible"
                      ? handleReconnectSavedScale
                      : handleConnectScale
                  }
                >
                  Retry Connect
                </Button>
              </Alert>
            )}
          {isSerialScaleSupported() &&
            !isScaleConnected &&
            scaleMatchStatus === "compatible" &&
            dbAutoConnect === false &&
            dbSelectedScale && (
              <Alert
                variant="warning"
                className="collection-connect-alert py-2 px-3 mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2"
              >
                <span className="fw-semibold">
                  Auto-connect is off. Please connect {dbSelectedScale}.
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline-dark"
                  className="py-1 px-3 fw-semibold"
                  disabled={isScaleBusy}
                  onClick={handleReconnectSavedScale}
                >
                  Connect {dbSelectedScale}
                </Button>
              </Alert>
            )}
          <div className="collection-saved-row d-flex flex-wrap justify-content-center align-items-center gap-2 mb-3">
            <small className="text-muted fw-semibold">
              Weighing Scale Settings:
            </small>
            {!deviceCode ? (
              <small className="text-muted">
                Select a device to load weighing scale settings from DB.
              </small>
            ) : isSelectedDeviceFetching && !selectedScaleSettings ? (
              <small className="text-muted">
                Loading weighing scale settings...
              </small>
            ) : !selectedScaleSettings ? (
              <small className="text-muted">
                No weighing scale settings saved in DB for this device.
              </small>
            ) : (
              <div className="d-inline-flex flex-wrap align-items-center gap-2 border rounded px-2 py-1 bg-white">
                <div className="collection-scale-spec-list">
                  <span className="collection-spec-chip">
                    Scale: <strong>{dbSelectedScale || "—"}</strong>
                  </span>
                  <span className="collection-spec-chip">
                    Baud: <strong>{dbBaudRate ?? "—"}</strong>
                  </span>
                  <span className="collection-spec-chip">
                    Data: <strong>{dbDataBits ?? "—"}</strong>
                  </span>
                  <span className="collection-spec-chip">
                    Parity: <strong>{dbParity ?? "—"}</strong>
                  </span>
                  <span className="collection-spec-chip">
                    Stop: <strong>{dbStopBits ?? "—"}</strong>
                  </span>
                  <span className="collection-spec-chip">
                    Accuracy:{" "}
                    <strong>
                      {dbAccuracy !== undefined &&
                      dbAccuracy !== null &&
                      dbAccuracy !== ""
                        ? `${dbAccuracy} mL`
                        : "—"}
                    </strong>
                  </span>
                  <span className="collection-spec-chip">
                    Tare: <strong>{dbTareCommand || "—"}</strong>
                  </span>
                  <span className="collection-spec-chip">
                    Auto Tare:{" "}
                    <strong>
                      {typeof dbAutoTare === "boolean"
                        ? dbAutoTare
                          ? "On"
                          : "Off"
                        : "—"}
                    </strong>
                  </span>
                  <span className="collection-spec-chip">
                    Auto Connect:{" "}
                    <strong>
                      {typeof dbAutoConnect === "boolean"
                        ? dbAutoConnect
                          ? "On"
                          : "Off"
                        : "—"}
                    </strong>
                  </span>
                </div>
                {isSerialScaleSupported() && !isScaleConnected && (
                  <>
                    {scaleMatchStatus === "no_scale_selected" ? (
                      <>
                        <small className="text-warning fw-semibold">
                          No weighing scale selected. Please select a scale from
                          the list to pair.
                        </small>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline-primary"
                          className="py-0 px-2"
                          disabled={isScaleBusy}
                          onClick={handleConnectScale}
                        >
                          Select Scale from List
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline-warning"
                          className="py-0 px-2"
                          onClick={() =>
                            navigate("/settings", {
                              state: {
                                activeTab: "weighing-scale",
                                returnTo: "/collection",
                                selectedDeviceId: deviceCode,
                                reason: "no_scale_selected",
                              },
                            })
                          }
                        >
                          Go to Scale Settings
                        </Button>
                      </>
                    ) : scaleMatchStatus === "incompatible" ? (
                      <>
                        <small className="text-warning fw-semibold">
                          Saved scale "{dbSelectedScale}" is not paired or not
                          compatible with available Bluetooth devices. Please
                          select from the list to pair.
                        </small>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline-primary"
                          className="py-0 px-2"
                          disabled={isScaleBusy}
                          onClick={handleConnectScale}
                        >
                          Select from List
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline-warning"
                          className="py-0 px-2"
                          onClick={() =>
                            navigate("/settings", {
                              state: {
                                activeTab: "weighing-scale",
                                returnTo: "/collection",
                                selectedDeviceId: deviceCode,
                                reason: "incompatible_name",
                                savedScaleName: dbSelectedScale,
                              },
                            })
                          }
                        >
                          Go to Scale Settings
                        </Button>
                      </>
                    ) : null}
                  </>
                )}
              </div>
            )}
          </div>
          {isDairy && (
            <div className="collection-device-picker d-flex flex-row align-items-center gap-3 mb-3">
              <Form.Label
                className="fw-bold mb-0 text-secondary"
                style={{
                  minWidth: 72,
                  fontSize: "0.82rem",
                  textTransform: "uppercase",
                }}
              >
                Device
              </Form.Label>
              <Form.Select
                value={deviceCode}
                onChange={isDairy && handleDeviceChange}
                disabled={isDairyLoading}
                style={{ flex: 1 }}
              >
                <option value="">All Devices</option>
                {deviceList.map((dev) => (
                  <option key={dev.deviceid} value={dev.deviceid}>
                    {dev.deviceid}
                  </option>
                ))}
              </Form.Select>
              {isDairyLoading && (
                <div className="text-center text-secondary small">
                  Loading devices...
                </div>
              )}
            </div>
          )}
          {!deviceCode ? (
            <Alert variant="info" className="mb-0">
              Please select a device to do milk collection
            </Alert>
          ) : members?.length === 0 ? (
            <Alert variant="warning" className="mb-0">
              No members added for this device.
            </Alert>
          ) : (
            <Form onSubmit={handleSubmit}>
              <Card className="collection-record-card mb-2">
                <Card.Body>
                  <div className="collection-form-section-title">
                    Member Details
                  </div>
                  <Row className="mb-3 g-3">
                    <Col xs={12} sm={6} md={3} className="collection-field-col">
                      <Form.Group>
                        <Form.Label className="mb-1 fw-bold d-block">
                          Code
                        </Form.Label>
                        <InputGroup className="code-group">
                          <InputGroup.Text className="code-toggle-color">
                            <FaUser />
                          </InputGroup.Text>
                          <Form.Control
                            className="base-code-input base-code-input-sm"
                            type="text"
                            name="code"
                            value={form.code}
                            onChange={handleChange}
                            disabled={isEditRecord}
                            onBlur={() => {
                              if (form.code) handleCodeBlur();
                            }}
                            required
                          />
                        </InputGroup>
                      </Form.Group>
                    </Col>

                    {form.milktype && (
                      <Col
                        xs={12}
                        sm={6}
                        md={3}
                        className="collection-field-col"
                      >
                        <Form.Group className="w-100">
                          <Form.Label className="mb-1 fw-bold d-block">
                            Milk Type
                          </Form.Label>

                          <InputGroup className="code-group">
                            <InputGroup.Text className="code-toggle-color">
                              <FaTint />
                            </InputGroup.Text>
                            <Form.Control
                              className="base-code-input base-code-input-sm text-muted"
                              type="text"
                              name="milktype"
                              value={form.milktype}
                              readOnly
                              disabled
                            />
                          </InputGroup>
                        </Form.Group>
                      </Col>
                    )}
                    {form.name && (
                      <Col xs={12} md={6} className="collection-field-col">
                        <Form.Group>
                          <Form.Label className="mb-1 fw-bold d-block">
                            Name
                          </Form.Label>
                          <InputGroup className="code-group">
                            <InputGroup.Text className="code-toggle-color">
                              <FaUser />
                            </InputGroup.Text>
                            <Form.Control
                              className="base-code-input text-muted member-name-input"
                              type="text"
                              name="name"
                              value={form.name}
                              readOnly
                              disabled
                            />
                          </InputGroup>
                        </Form.Group>
                      </Col>
                    )}
                  </Row>

                  {form.code && form.milktype && (
                    <>
                      <div className="collection-form-section-title">
                        Milk Analysis & Rate
                      </div>
                      <Row className="mb-3 g-3">
                        <Col
                          xs={12}
                          sm={6}
                          md={3}
                          className="collection-field-col"
                        >
                          <Form.Group>
                            <Form.Label className="mb-1 fw-bold d-block">
                              FAT
                            </Form.Label>
                            <InputGroup className="code-group">
                              <Form.Control
                                className="base-fat-input base-code-input-sm"
                                type="text"
                                name="fat"
                                value={form.fat}
                                onChange={handleChange}
                                onBlur={(e) => {
                                  const num = parseFloat(
                                    e.target.value || 0,
                                  ).toFixed(1);
                                  setForm((prev) => ({ ...prev, fat: num }));
                                }}
                                disabled={!deviceCode || isAnalyzerAutoMode}
                              />
                              <InputGroup.Text className="code-toggle-color">
                                <FaPercent />
                              </InputGroup.Text>
                            </InputGroup>
                            {isAnalyzerAutoMode && (
                              <Form.Text
                                className={
                                  isAnalyzerConnected
                                    ? "text-success"
                                    : "text-muted"
                                }
                              >
                                {isAnalyzerConnected
                                  ? "Analyzer connected (AUTO): waiting for data."
                                  : "AUTO mode: waiting for analyzer data."}
                              </Form.Text>
                            )}
                          </Form.Group>
                        </Col>
                        {isSnfRequired && (
                          <Col
                            xs={12}
                            sm={6}
                            md={3}
                            className="collection-field-col"
                          >
                            <Form.Group>
                              <Form.Label className="mb-1 fw-bold d-block">
                                SNF
                              </Form.Label>
                              <InputGroup className="code-group">
                                <Form.Control
                                  className="base-fat-input base-code-input-sm"
                                  type="text"
                                  name="snf"
                                  value={form.snf}
                                  onChange={handleChange}
                                  onBlur={(e) => {
                                    const value = e.target.value.trim();
                                    if (
                                      !value ||
                                      !Number.isFinite(Number(value))
                                    ) {
                                      return;
                                    }
                                    const num = parseFloat(value).toFixed(1);
                                    setIsSnfEntryFinalized(true);
                                    setFocusQuantityAfterSnf(true);
                                    setForm((prev) => ({
                                      ...prev,
                                      snf: num,
                                      ...(prev.snf !== num && {
                                        rate: "",
                                        qty: "",
                                        amount: "",
                                        totalAmount: "",
                                      }),
                                    }));
                                  }}
                                  disabled={!deviceCode || isAnalyzerAutoMode}
                                />
                                <InputGroup.Text className="code-toggle-color">
                                  <FaPercent />
                                </InputGroup.Text>
                              </InputGroup>
                              {!isSnfReadyForQuantity && (
                                <Form.Text className="text-muted">
                                  {isAnalyzerAutoMode
                                    ? "Waiting for analyzer data before quantity can be entered."
                                    : "Finish SNF entry and leave the field before quantity appears."}
                                </Form.Text>
                              )}
                            </Form.Group>
                          </Col>
                        )}
                        {form.fat && form.rate && (
                          <Col
                            xs={12}
                            sm={6}
                            md={3}
                            className="collection-field-col"
                          >
                            <Form.Group>
                              <Form.Label className="mb-1 fw-bold d-block">
                                RATE
                              </Form.Label>
                              <InputGroup className="code-group">
                                <InputGroup.Text className="code-toggle-color">
                                  <FaRupeeSign />
                                </InputGroup.Text>
                                <Form.Control
                                  className="base-code-input base-code-input-sm"
                                  type="text"
                                  name="rate"
                                  value={form.rate}
                                  readOnly
                                  disabled
                                />
                              </InputGroup>
                            </Form.Group>
                          </Col>
                        )}
                        {form.clr && (
                          <Col
                            xs={12}
                            sm={6}
                            md={3}
                            className="collection-field-col"
                          >
                            <Form.Group>
                              <Form.Label className="mb-1 fw-bold d-block">
                                CLR
                              </Form.Label>
                              <InputGroup className="code-group">
                                <Form.Control
                                  className="base-fat-input base-code-input-sm"
                                  type="text"
                                  name="clr"
                                  value={form.clr}
                                  readOnly
                                />
                                <InputGroup.Text className="code-toggle-color">
                                  %
                                </InputGroup.Text>
                              </InputGroup>
                            </Form.Group>
                          </Col>
                        )}
                      </Row>
                    </>
                  )}

                  {form.code && form.rate && isSnfReadyForQuantity && (
                    <>
                      <div className="collection-form-section-title">
                        Quantity & Settlement
                      </div>
                      <Row className="align-items-start mb-2 g-3">
                        <Col
                          xs={12}
                          sm={6}
                          md={commissionRate > 0 ? 3 : 4}
                          className="collection-field-col"
                        >
                          <Form.Group>
                            <Form.Label className="mb-1 fw-bold d-block">
                              QTY ({quantityModeLabel})
                            </Form.Label>
                            <InputGroup className="code-group">
                              <InputGroup.Text className="code-toggle-color">
                                <FaBottleDroplet />
                              </InputGroup.Text>
                              <Form.Control
                                className="base-code-input base-code-input-sm"
                                type="text"
                                name="qty"
                                ref={quantityInputRef}
                                value={form.qty}
                                onBlur={(e) => {
                                  if (isScaleAutoModeRef.current) return;
                                  const num = parseFloat(
                                    e.target.value || 0,
                                  ).toFixed(2);

                                  setForm((prev) => ({ ...prev, qty: num }));
                                }}
                                onChange={handleChange}
                                disabled={
                                  !deviceCode ||
                                  isScaleAutoMode ||
                                  !isSnfReadyForQuantity
                                }
                                readOnly={isScaleAutoMode}
                              />
                            </InputGroup>
                            {isScaleAutoMode && !isScaleConnected && (
                              <Form.Text className="text-danger">
                                Please connect the weighing scale to read the
                                quantity automatically.
                              </Form.Text>
                            )}
                          </Form.Group>
                        </Col>

                        {form.qty && (
                          <Col
                            xs={12}
                            sm={6}
                            md={3}
                            className="collection-field-col"
                          >
                            <Form.Group controlId="formAmount">
                              <Form.Label className="mb-1 fw-bold d-block">
                                AMOUNT
                              </Form.Label>
                              <InputGroup className="code-group">
                                <InputGroup.Text className="code-toggle-color">
                                  <FaRupeeSign />
                                </InputGroup.Text>
                                <Form.Control
                                  className="base-code-input base-code-input-sm text-muted"
                                  type="text"
                                  name="amount"
                                  value={form.amount}
                                  readOnly
                                  disabled
                                />
                              </InputGroup>
                            </Form.Group>
                          </Col>
                        )}

                        {serverSettings?.commissionType === "Y" && form.qty && (
                          <Col
                            xs={12}
                            sm={6}
                            md={3}
                            className="collection-field-col"
                          >
                            <Form.Group controlId="formIncentive">
                              <Form.Label className="mb-1 fw-bold d-block">
                                {`Incentive (${commissionRate.toFixed(2)}/Ltr)`}
                              </Form.Label>
                              <InputGroup className="code-group">
                                <InputGroup.Text className="code-toggle-color">
                                  <FaGift />
                                </InputGroup.Text>
                                <Form.Control
                                  className="base-code-input base-code-input-sm text-muted"
                                  type="text"
                                  name="incentive"
                                  value={form.incentive}
                                  readOnly
                                  disabled
                                />
                              </InputGroup>
                            </Form.Group>
                          </Col>
                        )}

                        {parseFloat(form.incentive) > 0 && (
                          <Col
                            xs={12}
                            sm={6}
                            md={3}
                            className="collection-field-col"
                          >
                            <Form.Group controlId="formTotalAmount">
                              <Form.Label className="mb-1 fw-bold d-block">
                                Grand Total
                              </Form.Label>
                              <InputGroup className="code-group collection-total-group">
                                <InputGroup.Text className="code-toggle-color">
                                  <FaRupeeSign />
                                </InputGroup.Text>
                                <Form.Control
                                  className="base-code-input base-code-input-sm collection-total-input"
                                  type="text"
                                  name="totalAmount"
                                  value={(
                                    (parseFloat(form.incentive) || 0) +
                                    (parseFloat(form.amount) || 0)
                                  ).toFixed(2)}
                                  readOnly
                                  disabled
                                />
                              </InputGroup>
                            </Form.Group>
                          </Col>
                        )}
                      </Row>
                    </>
                  )}
                </Card.Body>
                <Card.Footer>
                  <div className="d-flex justify-content-end gap-2">
                    <Button
                      type="button"
                      variant="outline-secondary"
                      className="collection-reset-btn"
                      onClick={handleReset}
                    >
                      Reset
                    </Button>
                    <Button
                      className="collection-submit-btn"
                      type="submit"
                      variant="primary"
                      disabled={!form.code || form.amount <= 0 || isSubmitting}
                    >
                      {isEditRecord ? "Edit Record" : "Add Record"}
                    </Button>
                  </div>
                </Card.Footer>
              </Card>
            </Form>
          )}
        </Card.Body>
      </Card>
      {deviceCode && isShiftFetching && (
        <div className="text-center m-4">
          <span className="spinner-border spinner-border-sm me-2" />
          Loading collections...
        </div>
      )}

      {deviceCode &&
        !isShiftFetching &&
        isShiftSuccess &&
        shiftData?.length > 0 && (
          <Card className="collection-table-card mt-4">
            <Card.Header className="card-header-gradient d-flex flex-wrap justify-content-between align-items-center gap-2">
              <div className="d-flex align-items-center gap-2 fw-semibold">
                <span className="collection-title-badge">
                  <FaTint />
                </span>
                <div>
                  <div>Detailed Shift Data</div>
                  <div className="collection-header-subtitle">
                    Device {deviceCode} • {sampleDate} ({sampleShift})
                  </div>
                </div>
              </div>
              <div className="collection-header-meta">
                <span className="collection-meta-pill">
                  Samples: <strong>{shiftSummary.count}</strong>
                </span>

                <span className="collection-meta-pill">
                  Avg FAT: <strong>{shiftSummary.avgFat.toFixed(1)} %</strong>
                </span>
                <span className="collection-meta-pill">
                  Avg SNF: <strong>{shiftSummary.avgSnf.toFixed(1)} %</strong>
                </span>
                <span className="collection-meta-pill">
                  Total Qty:{" "}
                  <strong>{shiftSummary.totalQty.toFixed(2)} L</strong>
                </span>
                <span className="collection-meta-pill collection-meta-pill-highlight">
                  Total Amount:{" "}
                  <strong>Rs. {shiftSummary.totalAmount.toFixed(2)}</strong>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="light"
                  className="collection-pdf-btn"
                  onClick={handleExportShiftPdf}
                  disabled={!shiftRecords.length}
                  aria-label="Print Shift Records PDF"
                >
                  <FaFilePdf className="text-danger" />
                  Print PDF
                </Button>
              </div>
            </Card.Header>
            <Card.Body className="p-0">
              <div className="collection-breakdown-bar">
                <div className="collection-breakdown-card cow">
                  <span className="collection-milk-pill">COW</span>
                  <div className="collection-breakdown-metrics">
                    <div className="collection-breakdown-metrics-row">
                      <span className="collection-spec-chip">
                        Samples: <strong>{cowSummary.count}</strong>
                      </span>
                      <span className="collection-spec-chip">
                        Avg FAT:{" "}
                        <strong>{cowSummary.avgFat.toFixed(1)} %</strong>
                      </span>
                      <span className="collection-spec-chip">
                        Avg SNF:{" "}
                        <strong>{cowSummary.avgSnf.toFixed(1)} %</strong>
                      </span>
                      <span className="collection-spec-chip">
                        Qty: <strong>{cowSummary.totalQty.toFixed(2)} L</strong>
                      </span>
                    </div>
                    <div className="collection-breakdown-metrics-row">
                      <span className="collection-spec-chip">
                        Total Amount:{" "}
                        <strong className="collection-amount-strong">
                          Rs. {cowSummary.totalAmount.toFixed(2)}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="collection-breakdown-card buf">
                  <span className="collection-milk-pill buf">BUF</span>
                  <div className="collection-breakdown-metrics">
                    <div className="collection-breakdown-metrics-row">
                      <span className="collection-spec-chip">
                        Samples: <strong>{bufSummary.count}</strong>
                      </span>
                      <span className="collection-spec-chip">
                        Avg FAT:{" "}
                        <strong>{bufSummary.avgFat.toFixed(1)} %</strong>
                      </span>
                      <span className="collection-spec-chip">
                        Avg SNF:{" "}
                        <strong>{bufSummary.avgSnf.toFixed(1)} %</strong>
                      </span>
                      <span className="collection-spec-chip">
                        Qty: <strong>{bufSummary.totalQty.toFixed(2)} L</strong>
                      </span>
                    </div>
                    <div className="collection-breakdown-metrics-row">
                      <span className="collection-spec-chip">
                        Total Amount:{" "}
                        <strong className="collection-amount-strong">
                          Rs. {bufSummary.totalAmount.toFixed(2)}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className="collection-table-wrap table-responsive">
                <table className="collection-transactions-table table table-bordered table-hover align-middle text-center">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>CODE</th>
                      <th>MILK</th>
                      <th>FAT %</th>
                      <th>SNF %</th>
                      <th>CLR</th>
                      <th>Quantity</th>
                      <th>Rate</th>
                      <th>Amount</th>
                      <th>Incentive</th>
                      <th>Total Amount</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shiftData?.map((record, index) => {
                      const fatMode = formatRecordMode(record.ANALYZERMODE);
                      const qtyMode = formatRecordMode(record.WEIGHTMODE);
                      return (
                        <tr
                          key={record._id}
                          className={
                            record.RECORDTYPE === "E" ? "table-danger" : ""
                          }
                        >
                          <td>{index + 1}</td>
                          <td className="fw-semibold">{record.CODE}</td>
                          <td>
                            <span
                              className={`collection-milk-pill ${
                                normalizeMilkType(record.MILKTYPE) === "B"
                                  ? "buf"
                                  : ""
                              }`}
                            >
                              {record.MILKTYPE}
                            </span>
                          </td>
                          <td>
                            <div className="collection-metric-cell">
                              <span>{record.FAT.toFixed(1)}</span>
                              <span
                                className={`collection-mode-pill ${
                                  fatMode === "AUTO"
                                    ? "auto"
                                    : fatMode === "MANUAL"
                                      ? "manual"
                                      : ""
                                }`}
                                title={`FAT Mode: ${fatMode}`}
                                aria-label={`FAT Mode: ${fatMode}`}
                              >
                                {fatMode}
                              </span>
                            </div>
                          </td>
                          <td>{record.SNF.toFixed(1)}</td>
                          <td>{record.CLR}</td>
                          <td>
                            <div className="collection-metric-cell">
                              <span>{record.QTY.toFixed(2)}</span>
                              <span
                                className={`collection-mode-pill ${
                                  qtyMode === "AUTO"
                                    ? "auto"
                                    : qtyMode === "MANUAL"
                                      ? "manual"
                                      : ""
                                }`}
                                title={`Qty Mode: ${qtyMode}`}
                                aria-label={`Qty Mode: ${qtyMode}`}
                              >
                                {qtyMode}
                              </span>
                            </div>
                          </td>
                          <td>{record.RATE.toFixed(2)}</td>
                          <td>{(record.QTY * record.RATE).toFixed(2)}</td>
                          <td>{record.INCENTIVEAMOUNT.toFixed(2)}</td>
                          <td className="collection-amount-strong">
                            {(
                              record.QTY * record.RATE +
                              record.INCENTIVEAMOUNT
                            ).toFixed(2)}
                          </td>
                          <td className="collection-actions-cell">
                            {printerName && (
                              <button
                                type="button"
                                disabled={isPrinterBusy || isEditRecord}
                                className="btn btn-sm btn-success"
                                onClick={() =>
                                  printReceipt({
                                    dairyName:
                                      userInfo?.dairyName || "SMARTMILK",
                                    receiptNo: record._id,
                                    receiptSerialNo: index + 1,
                                    deviceCode,
                                    memberCode: record.CODE,
                                    memberName:
                                      members.find(
                                        (member) =>
                                          Number(member.CODE) ===
                                          Number(record.CODE),
                                      )?.MEMBERNAME || "",
                                    milkType: record.MILKTYPE,
                                    analyzerMode: record.ANALYZERMODE,
                                    weightMode: record.WEIGHTMODE,
                                    date: record.SAMPLEDATE || sampleDate,
                                    time: record.SAMPLETIME || "",
                                    shift: record.SHIFT || sampleShift,
                                    fat: record.FAT,
                                    snf: record.SNF,
                                    qty: record.QTY,
                                    rate: record.RATE,
                                    incentive: record.INCENTIVEAMOUNT,
                                    totalAmount:
                                      record.QTY * record.RATE +
                                      record.INCENTIVEAMOUNT,
                                    isEdited: record.RECORDTYPE === "E",
                                    isDuplicateReceipt: true,
                                  })
                                }
                              >
                                Print
                              </button>
                            )}
                            <button
                              onClick={() => handleEdit(record)}
                              disabled={isEditRecord}
                              className="btn btn-sm btn-primary"
                            >
                              Edit
                            </button>
                            <button
                              disabled={isEditRecord}
                              className="btn btn-sm btn-danger"
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card.Body>
          </Card>
        )}

      {deviceCode &&
        !isShiftFetching &&
        isShiftSuccess &&
        shiftData?.length === 0 && (
          <Alert
            variant="info"
            className="mx-auto mt-3"
            style={{ maxWidth: 1240 }}
          >
            No collections done for this device, date, and shift.
          </Alert>
        )}
    </Container>
  );
}
