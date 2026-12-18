import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Alert,
  Form,
  Row,
  Col,
  Container,
  Button,
  Spinner,
  Card,
  Nav,
  Tab,
  Badge,
  ButtonGroup,
  ToggleButton,
  InputGroup,
} from "react-bootstrap";
import { PageTitle } from "../../../../shared/components/PageTitle/PageTitle";
import { successToast, errorToast } from "../../../../shared/utils/appToaster";
import "./SettingsPage.scss";
import { UserTypeHook } from "../../../../shared/hooks/userTypeHook";
import { useSelector } from "react-redux";
import {
  useGetDeviceByCodeQuery,
  useGetDeviceByIdQuery,
  useEditDeviceMutation,
} from "../../../device/store/deviceEndPoint";
import { roles } from "../../../../shared/utils/appRoles";
import {
  disconnectSerialScale,
  getStoredSerialScaleConfig,
  isSerialScaleConnected,
  isSerialScaleSupported,
  normalizeWeighingScaleSettings,
  pairBluetoothSerialScale,
  setSerialScaleAccuracy,
  setSerialScaleAutoConnect,
  setSerialScaleSettings,
  toDbWeighingScaleSettings,
} from "../../../../shared/utils/serialScale";
import {
  connectSerialAnalyzer,
  disconnectSerialAnalyzer,
  getStoredSerialAnalyzerConfig,
  isSerialAnalyzerConnected,
  isSerialAnalyzerSupported,
  normalizeAnalyzerSettings,
  pairBluetoothSerialAnalyzer,
  setSerialAnalyzerSettings,
  setSerialAnalyzerType,
  subscribeSerialAnalyzer,
  toDbAnalyzerSettings,
} from "../../../../shared/utils/serialAnalyzer";
import {
  connectBluetoothPrinter,
  disconnectBluetoothPrinter,
  getBluetoothPrinterState,
  getStoredBluetoothDevices,
  getStoredBluetoothPrinterKey,
  isWebBluetoothPrinterSupported,
  normalizeBluetoothPrinterSettings,
  removeStoredBluetoothDevice,
  saveSelectedBluetoothPrinter,
  subscribeBluetoothPrinter,
  toDbBluetoothPrinterSettings,
} from "../../../../shared/utils/bluetoothPrinter";
import {
  FaServer,
  FaCog,
  FaCalculator,
  FaShieldAlt,
  FaSync,
  FaLock,
  FaTint,
  FaWeightHanging,
  FaChartLine,
  FaUsers,
  FaTable,
  FaExchangeAlt,
  FaClock,
  FaLayerGroup,
  FaSave,
  FaBuilding,
  FaDesktop,
  FaBluetooth,
  FaPrint,
  FaTrashAlt,
} from "react-icons/fa";

const SettingsPage = () => {
  const userType = UserTypeHook();
  const userInfo = useSelector((state) => state.userInfoSlice.userInfo);
  const location = useLocation();
  const navigate = useNavigate();
  const isDairy = userType === roles.DAIRY;
  const isDevice = userType === roles.DEVICE;
  const deviceid = userInfo?.deviceid;
  const dairyCode = userInfo?.dairyCode;

  // Get pre-selected device and redirect context from navigation state
  const preSelectedDevice = location.state?.selectedDeviceId;
  const returnTo = location.state?.returnTo;
  const scaleRedirectReason = location.state?.reason;
  const scaleSavedName = location.state?.savedScaleName;
  const requestedTab = location.state?.activeTab;
  const [activeTab, setActiveTab] = useState(requestedTab || "general");
  // Remove preSelectedDairy logic, always use dairyCode for Dairy users

  const [selectedDairyCode, setSelectedDairyCode] = useState(
    isDairy ? dairyCode : "",
  );
  const [selectedDeviceId, setSelectedDeviceId] = useState(
    preSelectedDevice || (isDevice ? deviceid : ""),
  );
  const [originalSettings, setOriginalSettings] = useState({});
  const [settings, setSettings] = useState({});
  const [originalScaleSerialSettings, setOriginalScaleSerialSettings] =
    useState(() => normalizeWeighingScaleSettings());
  const [analyzerMode, setAnalyzerMode] = useState("AUTO");
  const [scaleSerialSettings, setScaleSerialSettingsState] = useState(() =>
    normalizeWeighingScaleSettings(),
  );
  const [storedScaleConfig, setStoredScaleConfig] = useState(() =>
    getStoredSerialScaleConfig(),
  );
  const [isPairingScale, setIsPairingScale] = useState(false);
  const [originalAnalyzerSerialSettings, setOriginalAnalyzerSerialSettings] =
    useState(() => normalizeAnalyzerSettings());
  const [analyzerSerialSettings, setAnalyzerSerialSettingsState] = useState(
    () => normalizeAnalyzerSettings(),
  );
  const [isPairingAnalyzer, setIsPairingAnalyzer] = useState(false);
  const [isAnalyzerConnected, setIsAnalyzerConnected] = useState(() =>
    isSerialAnalyzerConnected(),
  );
  const [isConnectingAnalyzer, setIsConnectingAnalyzer] = useState(false);
  const [analyzerRawData, setAnalyzerRawData] = useState("");
  const [analyzerByteCount, setAnalyzerByteCount] = useState(0);
  const [analyzerParsedPreview, setAnalyzerParsedPreview] = useState(null);
  const [printerState, setPrinterState] = useState(() =>
    getBluetoothPrinterState(),
  );
  const [originalPrinterSettings, setOriginalPrinterSettings] = useState(() =>
    normalizeBluetoothPrinterSettings(),
  );
  const [printerSettings, setPrinterSettings] = useState(() =>
    normalizeBluetoothPrinterSettings(),
  );
  const [showAllPrinterDevices, setShowAllPrinterDevices] = useState(false);
  const [isPairingPrinter, setIsPairingPrinter] = useState(false);

  const idToFetch = isDevice ? deviceid : selectedDeviceId;
  const { data: dairyDevices = [] } = useGetDeviceByCodeQuery(dairyCode, {
    skip: !isDairy || !dairyCode,
  });

  const deviceList = isDairy ? dairyDevices : [];

  const {
    data: deviceData,
    isLoading,
    isError,
    refetch,
  } = useGetDeviceByIdQuery(idToFetch, {
    skip: !idToFetch,
  });

  const [editDevice] = useEditDeviceMutation();

  const isValidCommission = (value) =>
    /^\d{1,2}(\.\d{0,2})?$/.test(value) && parseFloat(value) <= 99.99;

  const formatCommission = (value) => {
    const num = parseFloat(value);
    if (isNaN(num) || num < 0 || num > 99.99) return "00.00";
    return num.toFixed(2).padStart(5, "0");
  };

  useEffect(() => {
    if (!deviceData) return;

    const server = deviceData.serverSettings || {};
    const mapped = {
      serverControl: server.serverControl === "Y",
      weightMode: server.weightMode === "1" ? "AUTO" : "MANUAL",
      fatMode: server.fatMode === "1" ? "AUTO" : "MANUAL",
      analyzer:
        server.analyzer === "U"
          ? "EKO Ultra"
          : server.analyzer === "P"
            ? "Ultra Pro"
            : server.analyzer === "L"
              ? "Lacto Scan"
              : server.analyzer === "K"
                ? "Ksheera"
                : server.analyzer === "E"
                  ? "Essae"
                  : "Milk Tester",
      useCowSnf: server.useCowSnf === "Y",
      useBufSnf: server.useBufSnf === "Y",
      highFatAccept: server.highFatAccept === "Y",
      lowFatAccept: server.lowFatAccept === "Y",
      dpuMemberList: server.dpuMemberList === "Y",
      dpuRateTables: server.dpuRateTables === "Y",
      dpuCollectionModeControl: server.dpuCollectionModeControl === "Y",
      autoTransfer: server.autoTransfer === "Y",
      autoShiftClose: server.autoShiftClose === "Y",
      mixedMilk: server.mixedMilk === "Y",
      machineLock: server.machineLock === "Y",
      commissionType: server.commissionType === "Y",
      normalCommission: server.normalCommission || "00.00",
      specialCommission: Array.isArray(server.specialCommission)
        ? [...server.specialCommission, ...Array(9).fill("00.00")].slice(0, 9)
        : Array(9).fill(server.specialCommission || "00.00"),
      clrBasedTable: server.clrBasedTable === "Y",
    };
    setSettings(mapped);
    setOriginalSettings(mapped);
    const savedScaleSettings = normalizeWeighingScaleSettings(
      deviceData.weighingScaleSettings,
    );
    setScaleSerialSettingsState(savedScaleSettings);
    setOriginalScaleSerialSettings(savedScaleSettings);
    const savedAnalyzerSettings = normalizeAnalyzerSettings(
      deviceData.analyzerSettings ||
        deviceData.milkAnalyzerSettings ||
        getStoredSerialAnalyzerConfig(),
    );
    setAnalyzerSerialSettingsState(savedAnalyzerSettings);
    setOriginalAnalyzerSerialSettings(savedAnalyzerSettings);
    const savedPrinterSettings = normalizeBluetoothPrinterSettings(
      deviceData.bluetoothPrinterSettings,
      getStoredBluetoothDevices(),
    );
    setPrinterSettings(savedPrinterSettings);
    setOriginalPrinterSettings(savedPrinterSettings);
    setAnalyzerMode("AUTO"); // default to AUTO on load
  }, [deviceData]);

  useEffect(() => {
    let isMounted = true;
    const unsubscribe = subscribeBluetoothPrinter((nextState) => {
      if (!isMounted) return;
      setPrinterState(nextState);
    });
    const unsubscribeAnalyzer = subscribeSerialAnalyzer((nextState) => {
      if (!isMounted) return;
      setIsAnalyzerConnected(nextState.connected);
      const frame = nextState.burstHex || nextState.frame || nextState.chunk;
      if (frame) {
        setAnalyzerRawData(frame);
        setAnalyzerByteCount(nextState.byteCount || 0);
        if (nextState.fat !== undefined && nextState.snf !== undefined) {
          setAnalyzerParsedPreview({
            fat: nextState.fat,
            snf: nextState.snf,
            clr: nextState.clr,
            water: nextState.water,
          });
        } else {
          setAnalyzerParsedPreview(null);
        }
      } else if (nextState.fat !== undefined && nextState.snf !== undefined) {
        setAnalyzerParsedPreview({
          fat: nextState.fat,
          snf: nextState.snf,
          clr: nextState.clr,
          water: nextState.water,
        });
      }
      if (nextState.error) {
        errorToast(
          nextState.error.message || "Connection to milk analyzer was lost",
        );
      }
    });
    return () => {
      isMounted = false;
      unsubscribe();
      unsubscribeAnalyzer();
    };
  }, []);

  // Handle pre-selected device and target tab from navigation state
  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  useEffect(() => {
    if (preSelectedDevice && !returnTo) {
      // Show success message when coming from devices page
      successToast(`Device ${preSelectedDevice} selected for configuration`);
    }
  }, [preSelectedDevice, returnTo]);

  useEffect(() => {
    setSerialAnalyzerType(settings.analyzer);
  }, [settings.analyzer]);

  const handleChange = (field, value) => {
    setSettings((prev) => ({ ...prev, [field]: value }));
  };

  const handleScaleSerialSettingChange = (field, value) => {
    const nextSettings = { ...scaleSerialSettings, [field]: value };
    setScaleSerialSettingsState(normalizeWeighingScaleSettings(nextSettings));
  };

  const handlePairBluetoothScale = async () => {
    setIsPairingScale(true);
    try {
      if (isSerialScaleConnected()) {
        await disconnectSerialScale();
      }
      const paired = await pairBluetoothSerialScale({
        ...scaleSerialSettings,
        scaleName: scaleSerialSettings.selectedScale || "",
      });
      setStoredScaleConfig(getStoredSerialScaleConfig());
      setScaleSerialSettingsState((prev) =>
        normalizeWeighingScaleSettings({
          ...prev,
          selectedScale: paired.scaleName,
        }),
      );
      successToast(
        `Paired Bluetooth scale (${paired.scaleName}). Click Save Settings to update DB.`,
      );
    } catch (err) {
      errorToast(
        err.message || "Could not pair Bluetooth weighing scale",
      );
    } finally {
      setIsPairingScale(false);
    }
  };

  const handleAnalyzerSerialSettingChange = (field, value) => {
    const nextSettings = { ...analyzerSerialSettings, [field]: value };
    setAnalyzerSerialSettingsState(normalizeAnalyzerSettings(nextSettings));
  };

  const handlePairBluetoothAnalyzer = async () => {
    setIsPairingAnalyzer(true);
    try {
      if (isSerialAnalyzerConnected()) {
        await disconnectSerialAnalyzer();
      }
      const paired = await pairBluetoothSerialAnalyzer({
        baudRate: analyzerSerialSettings.baudRate,
        dataBits: analyzerSerialSettings.dataBits,
        parity: analyzerSerialSettings.parity,
        stopBits: analyzerSerialSettings.stopBits,
        autoConnect: analyzerSerialSettings.autoConnect,
        analyzerName: analyzerSerialSettings.selectedAnalyzer || "",
      });
      setAnalyzerSerialSettingsState((prev) =>
        normalizeAnalyzerSettings({
          ...prev,
          selectedAnalyzer: paired.analyzerName,
        }),
      );
      successToast(
        `Paired Bluetooth analyzer (${paired.analyzerName}). Click Save Settings to update DB.`,
      );
    } catch (err) {
      errorToast(
        err.message || "Could not pair Bluetooth milk analyzer",
      );
    } finally {
      setIsPairingAnalyzer(false);
    }
  };

  const handleConnectAnalyzer = async () => {
    setIsConnectingAnalyzer(true);
    try {
      await connectSerialAnalyzer(undefined, undefined, {
        serialSettings: analyzerSerialSettings,
        selectedAnalyzer: analyzerSerialSettings.selectedAnalyzer || "",
        selectedScale: scaleSerialSettings.selectedScale || undefined,
        analyzerType: settings.analyzer,
      });
      setIsAnalyzerConnected(true);
      successToast("Milk analyzer connected. Waiting for data...");
    } catch (err) {
      const isPickerCancel =
        err?.name === "AbortError" || err?.name === "NotFoundError";
      errorToast(
        isPickerCancel
          ? "No milk analyzer selected."
          : err.message || "Could not connect to milk analyzer",
      );
    } finally {
      setIsConnectingAnalyzer(false);
    }
  };

  const handleDisconnectAnalyzer = async () => {
    setIsConnectingAnalyzer(true);
    try {
      await disconnectSerialAnalyzer();
      setIsAnalyzerConnected(false);
      successToast("Milk analyzer disconnected");
    } catch (err) {
      errorToast(err.message || "Could not disconnect milk analyzer");
    } finally {
      setIsConnectingAnalyzer(false);
    }
  };

  const handlePrinterSettingChange = (field, value) => {
    setPrinterSettings((prev) => ({ ...prev, [field]: value }));
  };

  const handleSelectPairedPrinter = (selectedKey) => {
    if (!selectedKey) {
      setPrinterSettings((prev) => ({
        ...prev,
        selectedPrinter: "",
        deviceId: "",
        serviceUuid: null,
      }));
      return;
    }

    const matched = printerState.storedDevices.find(
      (item) => getStoredBluetoothPrinterKey(item) === selectedKey,
    );
    if (matched) {
      setPrinterSettings({
        selectedPrinter: matched.name || matched.rawName || selectedKey,
        deviceId: matched.id || "",
        serviceUuid: matched.serviceUuid ?? null,
        autoConnect: matched.autoConnect !== false,
      });
    } else {
      setPrinterSettings((prev) => ({
        ...prev,
        selectedPrinter: selectedKey,
        deviceId: "",
      }));
    }
  };

  const applyPairedPrinterState = (name, fallbackUuid = null) => {
    const nextState = getBluetoothPrinterState();
    setPrinterState(nextState);
    const latestStored =
      nextState.storedDevices.find(
        (item) =>
          (nextState.deviceId && item.id === nextState.deviceId) ||
          item.name === name,
      ) || nextState.storedDevices[0];
    setPrinterSettings({
      selectedPrinter: latestStored?.name || name || "Bluetooth Printer",
      deviceId: latestStored?.id || nextState.deviceId || "",
      serviceUuid: latestStored?.serviceUuid ?? fallbackUuid,
      autoConnect:
        typeof latestStored?.autoConnect === "boolean"
          ? latestStored.autoConnect
          : printerSettings.autoConnect,
    });
    successToast(
      `Paired Bluetooth printer (${name}). Click Save Settings to save.`,
    );
  };

  const handlePairBluetoothPrinter = async () => {
    setIsPairingPrinter(true);
    try {
      const name = await connectBluetoothPrinter({
        autoConnect: printerSettings.autoConnect,
        allowAllDevices: showAllPrinterDevices,
      });
      applyPairedPrinterState(name, null);
    } catch (err) {
      errorToast(err.message || "Could not pair Bluetooth printer");
    } finally {
      setIsPairingPrinter(false);
    }
  };

  const handleForgetPairedPrinter = async (savedDevice) => {
    setIsPairingPrinter(true);
    try {
      const key = getStoredBluetoothPrinterKey(savedDevice);
      await removeStoredBluetoothDevice(key);
      const nextState = getBluetoothPrinterState();
      setPrinterState(nextState);
      if (
        (printerSettings.deviceId &&
          printerSettings.deviceId === savedDevice.id) ||
        printerSettings.selectedPrinter === savedDevice.name
      ) {
        const nextPrimary = nextState.storedDevices[0];
        setPrinterSettings(
          nextPrimary
            ? normalizeBluetoothPrinterSettings(null, nextState.storedDevices)
            : {
                selectedPrinter: "",
                deviceId: "",
                serviceUuid: null,
                autoConnect: true,
              },
        );
      }
      successToast(`Removed paired printer: ${savedDevice.name}`);
    } catch (err) {
      errorToast(err.message || "Could not remove paired Bluetooth printer");
    } finally {
      setIsPairingPrinter(false);
    }
  };

  const handleSpecialCommissionChange = (index, value) => {
    setSettings((prev) => {
      const updated = [...(prev.specialCommission || [])];
      updated[index] = value;
      return { ...prev, specialCommission: updated };
    });
  };

  const areSettingsEqual = (a, b) => {
    return JSON.stringify(a) === JSON.stringify(b);
  };

  const hasUnsavedChanges =
    !areSettingsEqual(settings, originalSettings) ||
    !areSettingsEqual(scaleSerialSettings, originalScaleSerialSettings) ||
    !areSettingsEqual(analyzerSerialSettings, originalAnalyzerSerialSettings) ||
    !areSettingsEqual(printerSettings, originalPrinterSettings);

  const handleSave = async () => {
    const specialCommissions = settings.specialCommission || [];
    const hasInvalidSpecial = specialCommissions.some(
      (val) => !isValidCommission(val),
    );
    if (!isValidCommission(settings.normalCommission) || hasInvalidSpecial) {
      return errorToast(
        "Please enter valid commission values (00.00 to 99.99)",
      );
    }

    const normalizedScaleSettings =
      normalizeWeighingScaleSettings(scaleSerialSettings);
    const dbScaleSettings = toDbWeighingScaleSettings(normalizedScaleSettings);
    const normalizedAnalyzerSettings = normalizeAnalyzerSettings(
      analyzerSerialSettings,
    );
    const dbAnalyzerSettings = toDbAnalyzerSettings(normalizedAnalyzerSettings);
    const dbPrinterSettings = toDbBluetoothPrinterSettings(printerSettings);

    const payload = {
      serverSettings: {
        serverControl: settings.serverControl ? "Y" : "N",
        weightMode: settings.weightMode === "AUTO" ? "1" : "0",
        fatMode: settings.fatMode === "AUTO" ? "1" : "0",
        analyzer:
          settings.analyzer === "EKO Ultra"
            ? "U"
            : settings.analyzer === "Ultra Pro"
              ? "P"
              : settings.analyzer === "Lacto Scan"
                ? "L"
                : settings.analyzer === "Ksheera"
                  ? "K"
                  : settings.analyzer === "Essae"
                    ? "E"
                    : "M",
        useCowSnf: settings.useCowSnf ? "Y" : "N",
        useBufSnf: settings.useBufSnf ? "Y" : "N",
        highFatAccept: settings.highFatAccept ? "Y" : "N",
        lowFatAccept: settings.lowFatAccept ? "Y" : "N",
        dpuMemberList: settings.dpuMemberList ? "Y" : "N",
        dpuRateTables: settings.dpuRateTables ? "Y" : "N",
        dpuCollectionModeControl: settings.dpuCollectionModeControl ? "Y" : "N",
        autoTransfer: settings.autoTransfer ? "Y" : "N",
        autoShiftClose: settings.autoShiftClose ? "Y" : "N",
        mixedMilk: settings.mixedMilk ? "Y" : "N",
        machineLock: settings.machineLock ? "Y" : "N",
        commissionType: settings.commissionType ? "Y" : "N",
        normalCommission: formatCommission(settings.normalCommission),
        specialCommission: specialCommissions
          .filter((val) => val.trim() !== "")
          .map(formatCommission),
        clrBasedTable: settings.clrBasedTable ? "Y" : "N",
      },
      weighingScaleSettings: dbScaleSettings,
      analyzerSettings: dbAnalyzerSettings,
      bluetoothPrinterSettings: dbPrinterSettings,
    };

    try {
      const response = await editDevice({ id: idToFetch, ...payload }).unwrap();
      const returnedScaleSettings =
        response?.device?.weighingScaleSettings ||
        response?.weighingScaleSettings;

      if (response?.device && returnedScaleSettings === undefined) {
        errorToast(
          "Device settings saved, but the backend did not persist weighing scale settings.",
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

      const returnedAnalyzerSettings =
        response?.device?.analyzerSettings ||
        response?.analyzerSettings ||
        response?.device?.milkAnalyzerSettings ||
        response?.milkAnalyzerSettings;
      if (
        returnedAnalyzerSettings &&
        typeof returnedAnalyzerSettings === "object"
      ) {
        const missingAnalyzerKeys = Object.keys(dbAnalyzerSettings).filter(
          (key) => returnedAnalyzerSettings[key] === undefined,
        );
        if (missingAnalyzerKeys.length > 0) {
          errorToast(
            `Backend did not save analyzer fields: ${missingAnalyzerKeys.join(", ")}`,
          );
          return;
        }
      }

      const persistedScaleSettings = normalizeWeighingScaleSettings(
        returnedScaleSettings || normalizedScaleSettings,
      );
      const persistedAnalyzerSettings = normalizeAnalyzerSettings(
        returnedAnalyzerSettings || normalizedAnalyzerSettings,
      );
      const returnedPrinterSettings =
        response?.device?.bluetoothPrinterSettings ||
        response?.bluetoothPrinterSettings;
      const persistedPrinterSettings = normalizeBluetoothPrinterSettings(
        returnedPrinterSettings || dbPrinterSettings,
        getStoredBluetoothDevices(),
      );
      saveSelectedBluetoothPrinter(persistedPrinterSettings);
      setPrinterState(getBluetoothPrinterState());
      setOriginalPrinterSettings(persistedPrinterSettings);
      setPrinterSettings(persistedPrinterSettings);
      setOriginalSettings(settings);
      setScaleSerialSettingsState(persistedScaleSettings);
      setOriginalScaleSerialSettings(persistedScaleSettings);
      setSerialScaleSettings(persistedScaleSettings);
      setSerialScaleAccuracy(persistedScaleSettings.accuracyMl);
      setSerialScaleAutoConnect(persistedScaleSettings.autoConnect);
      setStoredScaleConfig(getStoredSerialScaleConfig());
      setAnalyzerSerialSettingsState(persistedAnalyzerSettings);
      setOriginalAnalyzerSerialSettings(persistedAnalyzerSettings);
      setSerialAnalyzerSettings(persistedAnalyzerSettings);
      successToast("Settings saved successfully!");
      refetch();
      if (returnTo) {
        if (location.state?.activeTab === "bluetooth-printer") {
          if (persistedPrinterSettings.selectedPrinter) {
            navigate(returnTo, {
              state: {
                selectedDeviceId: idToFetch,
                fromPrinterSetup: true,
              },
            });
          } else {
            errorToast(
              "Please pair or select a Bluetooth printer before returning to Collection.",
            );
          }
        } else if (persistedScaleSettings.selectedScale) {
          navigate(returnTo, {
            state: {
              selectedDeviceId: idToFetch,
              fromScaleSetup: true,
            },
          });
        } else {
          errorToast(
            "Please pair or select a weighing scale before returning to Collection.",
          );
        }
      }
    } catch (err) {
      console.error("Error saving settings:", err);
      errorToast(
        err?.data?.error || err?.message || "Could not save device settings",
      );
    }
  };

  const PillSwitch = ({
    id,
    ariaLabel,
    checked,
    onChange,
    switchLabel,
    className = "",
  }) => (
    <div
      className={`setting-switch setting-switch-pill ${
        checked ? "is-checked" : ""
      } ${className}`.trim()}
    >
      <input
        type="checkbox"
        id={id}
        checked={checked}
        onChange={onChange}
        className="setting-switch-pill-input"
        aria-label={ariaLabel}
      />
      <span className="setting-switch-pill-track" aria-hidden="true">
        <span className="setting-switch-pill-text">{switchLabel}</span>
        <span className="setting-switch-pill-thumb" />
      </span>
    </div>
  );

  const SwitchControl = ({
    id,
    label,
    checked,
    onChange,
    icon: Icon,
    description,
    switchLabel,
  }) => (
    <div className="setting-switch-item">
      <div className="setting-switch-content">
        <div className="setting-switch-icon">
          <Icon />
        </div>
        <div className="setting-switch-text">
          <div className="setting-switch-label">{label}</div>
          {description && (
            <div className="setting-switch-description">{description}</div>
          )}
        </div>
      </div>
      {switchLabel ? (
        <PillSwitch
          id={id}
          ariaLabel={label}
          checked={checked}
          onChange={onChange}
          switchLabel={switchLabel}
        />
      ) : (
        <Form.Check
          type="switch"
          id={id}
          checked={checked}
          onChange={onChange}
          className="setting-switch"
          aria-label={label}
        />
      )}
    </div>
  );

  useEffect(() => {
    if (isDevice && deviceid) {
      setSelectedDeviceId(deviceid);
    }
  }, [isDevice, deviceid]);

  return (
    <div className="settings-page">
      <Container fluid className="settings-container">
        {/* Device Selection Card - Only show when no device is selected */}
        {isDairy && !selectedDeviceId && (
          <Card className="device-selection-card mb-2">
            <Card.Header className="device-selection-header">
              <FaDesktop className="me-2" />
              <span>Device Selection</span>
            </Card.Header>
            <Card.Body>
              <Row>
                <Col md={12}>
                  <Form.Group className="mb-3">
                    <Form.Label className="form-label-modern">
                      <FaDesktop className="me-2" />
                      Select Device
                    </Form.Label>
                    <Form.Select
                      value={selectedDeviceId}
                      onChange={(e) => setSelectedDeviceId(e.target.value)}
                      className="form-select-modern"
                    >
                      <option value="">-- Select Device --</option>
                      {deviceList?.map((dev) => (
                        <option key={dev.deviceid} value={dev.deviceid}>
                          {dev.deviceid}
                        </option>
                      ))}
                    </Form.Select>
                  </Form.Group>
                </Col>
              </Row>
            </Card.Body>
          </Card>
        )}

        {/* Loading and Error States */}
        {isLoading && (
          <Card className="loading-card">
            <Card.Body className="text-center py-5">
              <Spinner animation="border" variant="primary" size="lg" />
              <div className="mt-3">Loading settings...</div>
            </Card.Body>
          </Card>
        )}

        {isError && (
          <Card className="error-card">
            <Card.Body className="text-center py-5">
              <div className="text-danger">Error loading settings.</div>
            </Card.Body>
          </Card>
        )}

        {/* Settings Tabs */}
        {!isLoading && deviceData && selectedDeviceId && (
          <Card className="settings-main-card">
            <Card.Header className="settings-header">
              <div className="d-flex align-items-center justify-content-between settings-header-content">
                <div className="d-flex align-items-center">
                  <FaCog className="me-1" />
                  <span style={{ fontSize: "1.2em", fontWeight: "700" }}>
                    Device Configuration
                  </span>
                </div>
                <div className="d-flex align-items-center flex-wrap gap-2 settings-header-badges">
                  {selectedDeviceId && (
                    <Badge bg="primary" className="device-id-badge">
                      {selectedDeviceId}
                    </Badge>
                  )}
                  {selectedDeviceId && isDairy && (
                    <Badge
                      className="device-id-badge change-device-badge"
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedDeviceId("")}
                    >
                      <FaDesktop className="me-1" />
                      Change Device
                    </Badge>
                  )}
                </div>
              </div>
            </Card.Header>

            <Card.Body
              className="p-0"
              style={{
                background: "linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%)",
              }}
            >
              <Tab.Container
                id="settings-tabs"
                activeKey={activeTab}
                onSelect={(key) => {
                  if (key) setActiveTab(key);
                }}
              >
                <Row className="g-0">
                  <Col md={3} className="settings-sidebar">
                    <Nav variant="pills" className="flex-column settings-nav">
                      <Nav.Item>
                        <Nav.Link
                          eventKey="general"
                          className="settings-nav-link"
                        >
                          <FaCog className="me-2" />
                          General Settings
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="analyzer-settings"
                          className="settings-nav-link"
                        >
                          <FaTint className="me-2" />
                          Milk Analysis
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="weighing-scale"
                          className="settings-nav-link"
                        >
                          <FaWeightHanging className="me-2" />
                          Weighing Scale Bluetooth
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="milk-analyzer"
                          className="settings-nav-link"
                        >
                          <FaChartLine className="me-2" />
                          Milk Analyzer Bluetooth
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="bluetooth-printer"
                          className="settings-nav-link"
                        >
                          <FaPrint className="me-2" />
                          Bluetooth Printer
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link eventKey="dpu" className="settings-nav-link">
                          <FaUsers className="me-2" />
                          DPU Settings
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="automation"
                          className="settings-nav-link"
                        >
                          <FaSync className="me-2" />
                          Automation
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="commission"
                          className="settings-nav-link"
                        >
                          <FaCalculator className="me-2" />
                          Commission
                        </Nav.Link>
                      </Nav.Item>
                      <Nav.Item>
                        <Nav.Link
                          eventKey="security"
                          className="settings-nav-link"
                        >
                          <FaShieldAlt className="me-2" />
                          Security
                        </Nav.Link>
                      </Nav.Item>
                    </Nav>
                  </Col>

                  <Col md={9} className="settings-content">
                    <Tab.Content className="settings-tab-content">
                      {/* General Settings Tab */}
                      <Tab.Pane
                        eventKey="general"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaCog className="me-2" />
                            General Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure basic device settings and controls
                          </p>
                        </div>
                        <div className="settings-section">
                          <SwitchControl
                            id="general-server-control-switch"
                            label="Server Control"
                            switchLabel={settings.serverControl ? "ON" : "OFF"}
                            checked={settings.serverControl}
                            onChange={(e) =>
                              handleChange("serverControl", e.target.checked)
                            }
                            icon={FaServer}
                            description="Enable server-based control for this device"
                          />
                          <SwitchControl
                            id="general-machine-lock-switch"
                            label="Machine Lock"
                            switchLabel={
                              settings.machineLock ? "LOCK" : "UNLOCK"
                            }
                            checked={settings.machineLock}
                            onChange={(e) =>
                              handleChange("machineLock", e.target.checked)
                            }
                            icon={FaLock}
                            description="Lock the machine to prevent unauthorized access"
                          />
                          {/* <SwitchControl
                            label="Mixed Milk"
                            checked={settings.mixedMilk}
                            onChange={(e) => handleChange("mixedMilk", e.target.checked)}
                            icon={FaLayerGroup}
                            description="Allow processing of mixed milk types"
                          /> */}
                        </div>
                      </Tab.Pane>

                      {/* Milk Analysis Tab */}
                      <Tab.Pane
                        eventKey="analyzer-settings"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaTint className="me-2" />
                            Milk Analysis Settings
                          </h5>
                          <p style={{ marginLeft: "26px" }}>
                            Configure milk analysis parameters and modes
                          </p>
                        </div>
                        <div className="settings-section">
                          {/* 1. Milk Analyzer - Card UI */}
                          <Card className="milk-analyzer-card mb-4">
                            <Card.Header className="d-flex align-items-center">
                              <FaChartLine className="me-2" />
                              <span>Milk Analyzer</span>
                            </Card.Header>
                            <Card.Body>
                              <ButtonGroup className="w-100">
                                {[
                                  {
                                    value: "EKO Ultra",
                                    label: "EKO Ultra",
                                    icon: <FaChartLine />,
                                  },
                                  {
                                    value: "Ultra Pro",
                                    label: "Ultra Pro",
                                    icon: <FaChartLine />,
                                  },
                                  {
                                    value: "Lacto Scan",
                                    label: "Lacto Scan",
                                    icon: <FaChartLine />,
                                  },
                                  {
                                    value: "Ksheera",
                                    label: "Ksheera",
                                    icon: <FaChartLine />,
                                  },
                                  {
                                    value: "Essae",
                                    label: "Essae",
                                    icon: <FaChartLine />,
                                  },
                                  {
                                    value: "Milk Tester",
                                    label: "Milk Tester",
                                    icon: <FaChartLine />,
                                  },
                                ].map((analyzer, idx) => (
                                  <ToggleButton
                                    key={analyzer.value}
                                    id={`milk-analyzer-${idx}`}
                                    type="radio"
                                    variant={
                                      settings.analyzer === analyzer.value
                                        ? "primary"
                                        : "outline-primary"
                                    }
                                    name="milk-analyzer"
                                    value={analyzer.value}
                                    checked={
                                      settings.analyzer === analyzer.value
                                    }
                                    onChange={() =>
                                      handleChange("analyzer", analyzer.value)
                                    }
                                    className="milk-analyzer-btn"
                                  >
                                    {analyzer.icon} {analyzer.label}
                                  </ToggleButton>
                                ))}
                              </ButtonGroup>
                            </Card.Body>
                          </Card>
                          {/* 2. Weight Mode & Analyzer Mode (side by side) */}
                          <Card className="milk-analysis-options-card">
                            <Card.Body>
                              <Row>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-weight-mode-switch"
                                    label="Weight Mode"
                                    switchLabel={
                                      settings.weightMode === "AUTO"
                                        ? "AUTO"
                                        : "MANUAL"
                                    }
                                    checked={settings.weightMode === "AUTO"}
                                    onChange={(e) =>
                                      handleChange(
                                        "weightMode",
                                        e.target.checked ? "AUTO" : "MANUAL",
                                      )
                                    }
                                    icon={FaWeightHanging}
                                    description="Select AUTO or MANUAL weight mode"
                                  />
                                </Col>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-analyzer-mode-switch"
                                    label="Analyzer Mode"
                                    switchLabel={
                                      settings.fatMode === "AUTO"
                                        ? "AUTO"
                                        : "MANUAL"
                                    }
                                    checked={settings.fatMode === "AUTO"}
                                    onChange={(e) =>
                                      handleChange(
                                        "fatMode",
                                        e.target.checked ? "AUTO" : "MANUAL",
                                      )
                                    }
                                    icon={FaChartLine}
                                    description="Select AUTO or MANUAL analyzer mode"
                                  />
                                </Col>
                              </Row>
                              {/* 3. CLR Based Table & Mixed Milk (side by side) */}
                              <Row>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-clr-table-switch"
                                    label="CLR Based Table"
                                    switchLabel={
                                      settings.clrBasedTable
                                        ? "ENABLE"
                                        : "DISABLE"
                                    }
                                    checked={settings.clrBasedTable}
                                    onChange={(e) =>
                                      handleChange(
                                        "clrBasedTable",
                                        e.target.checked,
                                      )
                                    }
                                    icon={FaTable}
                                    description="Enable CLR based rate table for milk analysis"
                                  />
                                </Col>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-mixed-milk-switch"
                                    label="Mixed Milk"
                                    switchLabel={
                                      settings.mixedMilk ? "ENABLE" : "DISABLE"
                                    }
                                    checked={settings.mixedMilk}
                                    onChange={(e) =>
                                      handleChange(
                                        "mixedMilk",
                                        e.target.checked,
                                      )
                                    }
                                    icon={FaLayerGroup}
                                    description="Allow processing of mixed milk types"
                                  />
                                </Col>
                              </Row>
                              <Row>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-use-cow-snf-switch"
                                    label={
                                      settings.clrBasedTable
                                        ? "Use Cow CLR"
                                        : "Use Cow SNF"
                                    }
                                    switchLabel={
                                      settings.useCowSnf ? "ENABLE" : "DISABLE"
                                    }
                                    checked={settings.useCowSnf}
                                    onChange={(e) =>
                                      handleChange(
                                        "useCowSnf",
                                        e.target.checked,
                                      )
                                    }
                                    icon={FaTint}
                                    description={
                                      settings.clrBasedTable
                                        ? "Enable CLR calculation for cow milk"
                                        : "Enable SNF calculation for cow milk"
                                    }
                                  />
                                </Col>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-use-buf-snf-switch"
                                    label={
                                      settings.clrBasedTable
                                        ? "Use Buf CLR"
                                        : "Use Buf SNF"
                                    }
                                    switchLabel={
                                      settings.useBufSnf ? "ENABLE" : "DISABLE"
                                    }
                                    checked={settings.useBufSnf}
                                    onChange={(e) =>
                                      handleChange(
                                        "useBufSnf",
                                        e.target.checked,
                                      )
                                    }
                                    icon={FaTint}
                                    description={
                                      settings.clrBasedTable
                                        ? "Enable CLR calculation for buffalo milk"
                                        : "Enable SNF calculation for buffalo milk"
                                    }
                                  />
                                </Col>
                              </Row>
                              <Row>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-high-fat-switch"
                                    label="High FAT"
                                    switchLabel={
                                      settings.highFatAccept
                                        ? "ACCEPT"
                                        : "REJECT"
                                    }
                                    checked={settings.highFatAccept}
                                    onChange={(e) =>
                                      handleChange(
                                        "highFatAccept",
                                        e.target.checked,
                                      )
                                    }
                                    icon={FaTint}
                                    description="Accept or reject milk with high fat content"
                                  />
                                </Col>
                                <Col md={6}>
                                  <SwitchControl
                                    id="milk-analysis-low-fat-switch"
                                    label="Low FAT"
                                    switchLabel={
                                      settings.lowFatAccept
                                        ? "ACCEPT"
                                        : "REJECT"
                                    }
                                    checked={settings.lowFatAccept}
                                    onChange={(e) =>
                                      handleChange(
                                        "lowFatAccept",
                                        e.target.checked,
                                      )
                                    }
                                    icon={FaTint}
                                    description="Accept or reject milk with low fat content"
                                  />
                                </Col>
                              </Row>
                            </Card.Body>
                          </Card>
                        </div>
                      </Tab.Pane>

                      {/* Weighing Scale Tab */}
                      <Tab.Pane
                        eventKey="weighing-scale"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaWeightHanging className="me-2" />
                            Weighing Scale Bluetooth Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure the serial connection for your weighing
                            scale
                          </p>
                        </div>
                        <div className="settings-section">
                          {returnTo === "/collection" && (
                            <Alert variant="warning" className="mb-3">
                              {scaleRedirectReason === "no_scale_selected"
                                ? "No weighing scale is saved in DB. Pair your Bluetooth weighing scale and click Save Settings to continue to Collection."
                                : `Saved scale "${scaleSavedName || "Bluetooth Scale"}" needs Bluetooth pairing. Click Pair Bluetooth and then Save Settings to return to Collection.`}
                            </Alert>
                          )}
                          <Card className="scale-serial-settings-card">
                            <Card.Header>Serial Port Configuration</Card.Header>
                            <Card.Body>
                              <Row className="g-3">
                                <Col md={8} sm={12}>
                                  <Form.Group controlId="scale-settings-selected-scale">
                                    <Form.Label>
                                      Weighing Scale Bluetooth Name
                                    </Form.Label>
                                    <InputGroup>
                                      <Form.Control
                                        type="text"
                                        aria-label="Weighing Scale Selection"
                                        placeholder="Enter or pair Bluetooth device name (e.g. HC-05)"
                                        value={
                                          scaleSerialSettings.selectedScale
                                        }
                                        onChange={(event) =>
                                          handleScaleSerialSettingChange(
                                            "selectedScale",
                                            event.target.value,
                                          )
                                        }
                                        onBlur={(event) =>
                                          handleScaleSerialSettingChange(
                                            "selectedScale",
                                            event.target.value.trim(),
                                          )
                                        }
                                      />
                                      <Button
                                        type="button"
                                        variant="outline-primary"
                                        disabled={
                                          isPairingScale ||
                                          !isSerialScaleSupported()
                                        }
                                        onClick={handlePairBluetoothScale}
                                      >
                                        <FaBluetooth className="me-1" />
                                        {isPairingScale
                                          ? "Pairing..."
                                          : "Pair Bluetooth"}
                                      </Button>
                                    </InputGroup>
                                    {isWebBluetoothPrinterSupported() && (
                                      <Form.Check
                                        type="checkbox"
                                        id="printer-settings-show-all-devices"
                                        className="mt-2"
                                        label="Show all Bluetooth devices (if printer is not listed)"
                                        checked={showAllPrinterDevices}
                                        onChange={(event) =>
                                          setShowAllPrinterDevices(
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    )}
                                    <Form.Text className="text-muted">
                                      {isSerialScaleSupported()
                                        ? "Pair your Bluetooth weighing scale or enter its Bluetooth device name."
                                        : "Bluetooth serial pairing requires Chrome or Edge."}
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-auto-connect">
                                    <Form.Label>Auto Connect</Form.Label>
                                    <div className="setting-switch-inline-wrap">
                                      <PillSwitch
                                        id="scale-settings-auto-connect-switch"
                                        ariaLabel="Weighing Scale Auto Connect"
                                        switchLabel={
                                          scaleSerialSettings.autoConnect
                                            ? "ON"
                                            : "OFF"
                                        }
                                        checked={
                                          scaleSerialSettings.autoConnect
                                        }
                                        onChange={(event) =>
                                          handleScaleSerialSettingChange(
                                            "autoConnect",
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    </div>
                                    <Form.Text className="text-muted">
                                      Automatically connect the selected
                                      weighing scale.
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-baud-rate">
                                    <Form.Label>Baud Rate</Form.Label>
                                    <Form.Select
                                      value={scaleSerialSettings.baudRate}
                                      onChange={(event) =>
                                        handleScaleSerialSettingChange(
                                          "baudRate",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      {Array.from(
                                        new Set(
                                          [
                                            1200,
                                            2400,
                                            4800,
                                            9600,
                                            19200,
                                            38400,
                                            57600,
                                            115200,
                                            analyzerSerialSettings.baudRate,
                                          ].filter(Boolean),
                                        ),
                                      )
                                        .sort((a, b) => a - b)
                                        .map((baudRate) => (
                                          <option
                                            key={baudRate}
                                            value={baudRate}
                                          >
                                            {baudRate}
                                          </option>
                                        ))}
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-data-bits">
                                    <Form.Label>Data Bits</Form.Label>
                                    <Form.Select
                                      value={scaleSerialSettings.dataBits}
                                      onChange={(event) =>
                                        handleScaleSerialSettingChange(
                                          "dataBits",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      <option value={7}>7</option>
                                      <option value={8}>8</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-parity">
                                    <Form.Label>Parity Bit</Form.Label>
                                    <Form.Select
                                      value={scaleSerialSettings.parity}
                                      onChange={(event) =>
                                        handleScaleSerialSettingChange(
                                          "parity",
                                          event.target.value,
                                        )
                                      }
                                    >
                                      <option value="none">None</option>
                                      <option value="even">Even</option>
                                      <option value="odd">Odd</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-stop-bits">
                                    <Form.Label>Stop Bits</Form.Label>
                                    <Form.Select
                                      value={scaleSerialSettings.stopBits}
                                      onChange={(event) =>
                                        handleScaleSerialSettingChange(
                                          "stopBits",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      <option value={1}>1</option>
                                      <option value={2}>2</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-accuracy">
                                    <Form.Label>Accuracy</Form.Label>
                                    <Form.Select
                                      value={scaleSerialSettings.accuracyMl}
                                      onChange={(event) =>
                                        handleScaleSerialSettingChange(
                                          "accuracyMl",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      <option value={10}>10 mL</option>
                                      <option value={100}>100 mL</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-tare-command">
                                    <Form.Label>Tare Command</Form.Label>
                                    <Form.Control
                                      type="text"
                                      value={scaleSerialSettings.tareCommand}
                                      maxLength={1}
                                      aria-label="Single-character tare command"
                                      onChange={(event) => {
                                        const value = event.target.value;
                                        if (
                                          value === "" ||
                                          /^[a-z]$/i.test(value)
                                        ) {
                                          handleScaleSerialSettingChange(
                                            "tareCommand",
                                            value,
                                          );
                                        }
                                      }}
                                    />
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="scale-settings-auto-tare">
                                    <Form.Label>Auto Tare</Form.Label>
                                    <div className="setting-switch-inline-wrap">
                                      <PillSwitch
                                        id="scale-settings-auto-tare"
                                        ariaLabel="Auto Tare"
                                        switchLabel={
                                          scaleSerialSettings.autoTare
                                            ? "ON"
                                            : "OFF"
                                        }
                                        checked={scaleSerialSettings.autoTare}
                                        onChange={(event) =>
                                          handleScaleSerialSettingChange(
                                            "autoTare",
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    </div>
                                    <Form.Text className="text-muted">
                                      Send the tare command after saving an
                                      entry.
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                              </Row>
                              <small className="scale-serial-settings-note">
                                These options are saved for this device and take
                                effect the next time its weighing scale
                                connects.
                              </small>
                            </Card.Body>
                          </Card>
                        </div>
                      </Tab.Pane>

                      {/* Milk Analyzer Tab */}
                      <Tab.Pane
                        eventKey="milk-analyzer"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaChartLine className="me-2" />
                            Milk Analyzer Bluetooth Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure the serial connection for your milk
                            analyzer
                          </p>
                        </div>
                        <div className="settings-section">
                          {returnTo === "/collection" &&
                            requestedTab === "bluetooth-printer" && (
                              <Alert variant="warning" className="mb-3">
                                {location.state?.savedPrinterName
                                  ? `Saved printer "${location.state.savedPrinterName}" needs Bluetooth pairing. Click Pair Printer and then Save Settings to return to Collection.`
                                  : "No Bluetooth printer is saved. Pair your Bluetooth printer and click Save Settings to continue to Collection."}
                              </Alert>
                            )}
                          <Card className="scale-serial-settings-card">
                            <Card.Header>Serial Port Configuration</Card.Header>
                            <Card.Body>
                              <Row className="g-3">
                                <Col md={8} sm={12}>
                                  <Form.Group controlId="analyzer-settings-selected-analyzer">
                                    <Form.Label>
                                      Milk Analyzer Bluetooth Name
                                    </Form.Label>
                                    <InputGroup>
                                      <Form.Control
                                        type="text"
                                        aria-label="Milk Analyzer Selection"
                                        placeholder="Enter or pair Bluetooth device name (e.g. LactoScan-BT)"
                                        value={
                                          analyzerSerialSettings.selectedAnalyzer
                                        }
                                        onChange={(event) =>
                                          handleAnalyzerSerialSettingChange(
                                            "selectedAnalyzer",
                                            event.target.value,
                                          )
                                        }
                                        onBlur={(event) =>
                                          handleAnalyzerSerialSettingChange(
                                            "selectedAnalyzer",
                                            event.target.value.trim(),
                                          )
                                        }
                                      />
                                      <Button
                                        type="button"
                                        variant="outline-primary"
                                        disabled={
                                          isPairingAnalyzer ||
                                          !isSerialAnalyzerSupported()
                                        }
                                        onClick={handlePairBluetoothAnalyzer}
                                      >
                                        <FaBluetooth className="me-1" />
                                        {isPairingAnalyzer
                                          ? "Pairing..."
                                          : "Pair Analyzer"}
                                      </Button>
                                    </InputGroup>
                                    {isWebBluetoothPrinterSupported() && (
                                      <Form.Check
                                        type="checkbox"
                                        id="printer-settings-show-all-devices"
                                        className="mt-2"
                                        label="Show all Bluetooth devices (if printer is not listed)"
                                        checked={showAllPrinterDevices}
                                        onChange={(event) =>
                                          setShowAllPrinterDevices(
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    )}
                                    <Form.Text className="text-muted">
                                      {isSerialAnalyzerSupported()
                                        ? "Pair your Bluetooth milk analyzer or enter its Bluetooth device name."
                                        : "Bluetooth serial pairing requires Chrome or Edge."}
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="analyzer-settings-auto-connect">
                                    <Form.Label>Auto Connect</Form.Label>
                                    <div className="setting-switch-inline-wrap">
                                      <PillSwitch
                                        id="analyzer-settings-auto-connect-switch"
                                        ariaLabel="Milk Analyzer Auto Connect"
                                        switchLabel={
                                          analyzerSerialSettings.autoConnect
                                            ? "ON"
                                            : "OFF"
                                        }
                                        checked={
                                          analyzerSerialSettings.autoConnect
                                        }
                                        onChange={(event) =>
                                          handleAnalyzerSerialSettingChange(
                                            "autoConnect",
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    </div>
                                    <Form.Text className="text-muted">
                                      Automatically connect the selected milk
                                      analyzer.
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="analyzer-settings-baud-rate">
                                    <Form.Label>Serial Speed (Baud)</Form.Label>
                                    <Form.Select
                                      value={analyzerSerialSettings.baudRate}
                                      onChange={(event) =>
                                        handleAnalyzerSerialSettingChange(
                                          "baudRate",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      {Array.from(
                                        new Set(
                                          [
                                            1200,
                                            2400,
                                            4800,
                                            9600,
                                            19200,
                                            38400,
                                            57600,
                                            115200,
                                            analyzerSerialSettings.baudRate,
                                          ].filter(Boolean),
                                        ),
                                      )
                                        .sort((a, b) => a - b)
                                        .map((baudRate) => (
                                          <option
                                            key={baudRate}
                                            value={baudRate}
                                          >
                                            {baudRate}
                                          </option>
                                        ))}
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="analyzer-settings-data-bits">
                                    <Form.Label>Data Length</Form.Label>
                                    <Form.Select
                                      value={analyzerSerialSettings.dataBits}
                                      onChange={(event) =>
                                        handleAnalyzerSerialSettingChange(
                                          "dataBits",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      <option value={7}>7</option>
                                      <option value={8}>8</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="analyzer-settings-parity">
                                    <Form.Label>Parity Check</Form.Label>
                                    <Form.Select
                                      value={analyzerSerialSettings.parity}
                                      onChange={(event) =>
                                        handleAnalyzerSerialSettingChange(
                                          "parity",
                                          event.target.value,
                                        )
                                      }
                                    >
                                      <option value="none">None</option>
                                      <option value="even">Even</option>
                                      <option value="odd">Odd</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="analyzer-settings-stop-bits">
                                    <Form.Label>Stop Bit</Form.Label>
                                    <Form.Select
                                      value={analyzerSerialSettings.stopBits}
                                      onChange={(event) =>
                                        handleAnalyzerSerialSettingChange(
                                          "stopBits",
                                          Number(event.target.value),
                                        )
                                      }
                                    >
                                      <option value={1}>1</option>
                                      <option value={1.5}>1.5</option>
                                      <option value={2}>2</option>
                                    </Form.Select>
                                  </Form.Group>
                                </Col>
                                <Col xs={12}>
                                  <Form.Group controlId="analyzer-settings-raw-data">
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                      <Form.Label className="mb-0">
                                        {settings.analyzer === "EKO Ultra"
                                          ? "Analyzer Received Data (25-byte hex)"
                                          : settings.analyzer === "Lacto Scan"
                                            ? "Analyzer Received Data (#...\\r\\n)"
                                            : settings.analyzer === "Ksheera"
                                              ? "Analyzer Received Data ($...\\r\\n)"
                                              : "Analyzer Received Data (31-char)"}
                                      </Form.Label>
                                      <div className="d-flex align-items-center gap-2">
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={
                                            isAnalyzerConnected
                                              ? "outline-secondary"
                                              : "outline-primary"
                                          }
                                          disabled={
                                            isConnectingAnalyzer ||
                                            !isSerialAnalyzerSupported()
                                          }
                                          onClick={
                                            isAnalyzerConnected
                                              ? handleDisconnectAnalyzer
                                              : handleConnectAnalyzer
                                          }
                                        >
                                          {isConnectingAnalyzer
                                            ? "Connecting..."
                                            : isAnalyzerConnected
                                              ? "Disconnect Analyzer"
                                              : "Connect & Read"}
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline-secondary"
                                          disabled={!analyzerRawData}
                                          onClick={() => {
                                            setAnalyzerRawData("");
                                            setAnalyzerByteCount(0);
                                            setAnalyzerParsedPreview(null);
                                          }}
                                        >
                                          Clear
                                        </Button>
                                      </div>
                                    </div>
                                    <Form.Control
                                      as="textarea"
                                      rows={3}
                                      readOnly
                                      aria-label="Analyzer Received Data"
                                      placeholder={
                                        isAnalyzerConnected
                                          ? settings.analyzer === "EKO Ultra"
                                            ? "Connected. Waiting for 25-byte hex EKO Ultra data..."
                                            : settings.analyzer === "Lacto Scan"
                                              ? "Connected. Waiting for Lacto (#...\\r\\n) analyzer data..."
                                              : settings.analyzer === "Ksheera"
                                                ? "Connected. Waiting for Ksheera ($...\\r\\n) analyzer data..."
                                                : "Connected. Waiting for 31-char (...) analyzer data..."
                                          : settings.analyzer === "EKO Ultra"
                                            ? "Click Connect & Read to see incoming 25-byte hex data from your EKO Ultra analyzer..."
                                            : settings.analyzer === "Lacto Scan"
                                              ? "Click Connect & Read to see incoming Lacto (#...\\r\\n) data from your Bluetooth milk analyzer..."
                                              : settings.analyzer === "Ksheera"
                                                ? "Click Connect & Read to see incoming Ksheera ($...\\r\\n) data from your Bluetooth milk analyzer..."
                                                : "Click Connect & Read to see incoming 31-char (...) data from your Bluetooth milk analyzer..."
                                      }
                                      value={analyzerRawData}
                                    />
                                    {analyzerByteCount > 0 && (
                                      <Form.Text className="text-muted d-block">
                                        {`Bytes received: ${analyzerByteCount}`}
                                      </Form.Text>
                                    )}
                                    {analyzerParsedPreview && (
                                      <Form.Text className="text-success fw-semibold">
                                        {`Parsed -> FAT: ${analyzerParsedPreview.fat}% | SNF: ${analyzerParsedPreview.snf}%${
                                          analyzerParsedPreview.clr
                                            ? ` | CLR: ${analyzerParsedPreview.clr}`
                                            : ""
                                        }${
                                          analyzerParsedPreview.water
                                            ? ` | WATER: ${analyzerParsedPreview.water}%`
                                            : ""
                                        }`}
                                      </Form.Text>
                                    )}
                                  </Form.Group>
                                </Col>
                              </Row>
                              <small className="scale-serial-settings-note">
                                These options are saved for this device and take
                                effect the next time its milk analyzer connects.
                              </small>
                            </Card.Body>
                          </Card>
                        </div>
                      </Tab.Pane>

                      {/* Bluetooth Printer Tab */}
                      <Tab.Pane
                        eventKey="bluetooth-printer"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaPrint className="me-2" />
                            Bluetooth Printer Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Select and save your paired Bluetooth printer and
                            auto-connect preference
                          </p>
                        </div>
                        <div className="settings-section">
                          {returnTo === "/collection" &&
                            requestedTab === "bluetooth-printer" && (
                              <Alert variant="warning" className="mb-3">
                                {location.state?.savedPrinterName
                                  ? `Saved printer "${location.state.savedPrinterName}" needs Bluetooth pairing. Click Pair Printer and then Save Settings to return to Collection.`
                                  : "No Bluetooth printer is saved. Pair your Bluetooth printer and click Save Settings to continue to Collection."}
                              </Alert>
                            )}
                          <Card className="scale-serial-settings-card">
                            <Card.Header>
                              Bluetooth Printer Configuration
                            </Card.Header>
                            <Card.Body>
                              <Row className="g-3">
                                <Col md={8} sm={12}>
                                  <Form.Group controlId="printer-settings-selected-printer">
                                    <Form.Label>
                                      Bluetooth Printer Selection
                                    </Form.Label>
                                    <InputGroup>
                                      <Form.Control
                                        type="text"
                                        readOnly
                                        aria-label="Bluetooth Printer Selection"
                                        placeholder="Pair Bluetooth to populate device name"
                                        value={
                                          printerSettings.selectedPrinter || ""
                                        }
                                      />
                                      <Button
                                        type="button"
                                        variant="outline-primary"
                                        disabled={
                                          isPairingPrinter ||
                                          !isWebBluetoothPrinterSupported()
                                        }
                                        onClick={handlePairBluetoothPrinter}
                                      >
                                        <FaBluetooth className="me-1" />
                                        {isPairingPrinter
                                          ? "Pairing..."
                                          : "Pair Printer"}
                                      </Button>
                                    </InputGroup>
                                    {isWebBluetoothPrinterSupported() && (
                                      <Form.Check
                                        type="checkbox"
                                        id="printer-settings-show-all-devices"
                                        className="mt-2"
                                        label="Show all Bluetooth devices (if printer is not listed)"
                                        checked={showAllPrinterDevices}
                                        onChange={(event) =>
                                          setShowAllPrinterDevices(
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    )}
                                    <Form.Text className="text-muted">
                                      {isWebBluetoothPrinterSupported()
                                        ? "Use Pair Printer to pair your Bluetooth printer (only Bluetooth printers are shown), then click Save Settings."
                                        : "Bluetooth printing requires Chrome or Edge over HTTPS."}
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                                <Col md={4} sm={6}>
                                  <Form.Group controlId="printer-settings-auto-connect">
                                    <Form.Label>Auto Connect</Form.Label>
                                    <div className="setting-switch-inline-wrap">
                                      <PillSwitch
                                        id="printer-settings-auto-connect-switch"
                                        ariaLabel="Bluetooth Printer Auto Connect"
                                        switchLabel={
                                          printerSettings.autoConnect
                                            ? "ON"
                                            : "OFF"
                                        }
                                        checked={printerSettings.autoConnect}
                                        onChange={(event) =>
                                          handlePrinterSettingChange(
                                            "autoConnect",
                                            event.target.checked,
                                          )
                                        }
                                      />
                                    </div>
                                    <Form.Text className="text-muted">
                                      Automatically connect the selected
                                      Bluetooth printer.
                                    </Form.Text>
                                  </Form.Group>
                                </Col>
                              </Row>
                              {printerState.storedDevices.length > 0 && (
                                <div className="mt-3 d-flex flex-wrap align-items-center gap-2">
                                  <small className="text-muted fw-semibold">
                                    Paired Printers:
                                  </small>
                                  {printerState.storedDevices.map(
                                    (savedDevice) => {
                                      const key =
                                        getStoredBluetoothPrinterKey(
                                          savedDevice,
                                        );
                                      const isActive =
                                        printerState.connected &&
                                        ((savedDevice.id &&
                                          savedDevice.id ===
                                            printerState.deviceId) ||
                                          savedDevice.name ===
                                            printerState.deviceName);
                                      return (
                                        <div
                                          key={key}
                                          className="d-inline-flex flex-wrap align-items-center gap-2 border rounded px-2 py-1 bg-white"
                                        >
                                          <Badge
                                            bg={
                                              isActive ? "success" : "secondary"
                                            }
                                          >
                                            {savedDevice.name}
                                            {isActive ? " (Connected)" : ""}
                                          </Badge>
                                          {getStoredBluetoothPrinterKey(
                                            printerSettings,
                                          ) !== key && (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline-primary"
                                              className="py-0 px-2"
                                              disabled={isPairingPrinter}
                                              aria-label={`Select ${savedDevice.name}`}
                                              onClick={() =>
                                                handleSelectPairedPrinter(key)
                                              }
                                            >
                                              Select
                                            </Button>
                                          )}
                                          {isActive && (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline-secondary"
                                              className="py-0 px-2"
                                              disabled={isPairingPrinter}
                                              onClick={() =>
                                                disconnectBluetoothPrinter()
                                              }
                                            >
                                              Disconnect
                                            </Button>
                                          )}
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline-danger"
                                            className="py-0 px-2"
                                            disabled={isPairingPrinter}
                                            aria-label={`Remove ${savedDevice.name}`}
                                            onClick={() =>
                                              handleForgetPairedPrinter(
                                                savedDevice,
                                              )
                                            }
                                          >
                                            <FaTrashAlt className="me-1" />
                                            Remove
                                          </Button>
                                        </div>
                                      );
                                    },
                                  )}
                                </div>
                              )}
                            </Card.Body>
                          </Card>
                        </div>
                      </Tab.Pane>

                      {/* DPU Settings Tab */}
                      <Tab.Pane eventKey="dpu" className="settings-tab-pane">
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaUsers className="me-2" />
                            DPU Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure Dairy Processing Unit settings
                          </p>
                        </div>
                        <div className="settings-section">
                          <SwitchControl
                            id="dpu-member-list-switch"
                            label="DPU Member List"
                            switchLabel={
                              settings.dpuMemberList ? "ENABLE" : "DISABLE"
                            }
                            checked={settings.dpuMemberList}
                            onChange={(e) =>
                              handleChange("dpuMemberList", e.target.checked)
                            }
                            icon={FaUsers}
                            description="Enable DPU member list functionality"
                          />
                          <SwitchControl
                            id="dpu-rate-tables-switch"
                            label="DPU Rate Tables"
                            switchLabel={
                              settings.dpuRateTables ? "ENABLE" : "DISABLE"
                            }
                            checked={settings.dpuRateTables}
                            onChange={(e) =>
                              handleChange("dpuRateTables", e.target.checked)
                            }
                            icon={FaTable}
                            description="Enable DPU rate table management"
                          />
                          <SwitchControl
                            id="dpu-collection-mode-control-switch"
                            label="DPU Collection Mode Control"
                            switchLabel={
                              settings.dpuCollectionModeControl
                                ? "ENABLE"
                                : "DISABLE"
                            }
                            checked={settings.dpuCollectionModeControl}
                            onChange={(e) =>
                              handleChange(
                                "dpuCollectionModeControl",
                                e.target.checked,
                              )
                            }
                            icon={FaUsers}
                            description="Enable DPU collection mode control"
                          />
                        </div>
                      </Tab.Pane>

                      {/* Automation Tab */}
                      <Tab.Pane
                        eventKey="automation"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaSync className="me-2" />
                            Automation Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure automated processes and transfers
                          </p>
                        </div>
                        <div className="settings-section">
                          <SwitchControl
                            id="automation-auto-transfer-switch"
                            label="Auto Transfer"
                            switchLabel={
                              settings.autoTransfer ? "ENABLE" : "DISABLE"
                            }
                            checked={settings.autoTransfer}
                            onChange={(e) =>
                              handleChange("autoTransfer", e.target.checked)
                            }
                            icon={FaExchangeAlt}
                            description="Enable automatic data transfer"
                          />
                          <SwitchControl
                            id="automation-auto-shift-close-switch"
                            label="Auto Shift Close"
                            switchLabel={
                              settings.autoShiftClose ? "ENABLE" : "DISABLE"
                            }
                            checked={settings.autoShiftClose}
                            onChange={(e) =>
                              handleChange("autoShiftClose", e.target.checked)
                            }
                            icon={FaClock}
                            description="Automatically close shifts at scheduled times"
                          />
                        </div>
                      </Tab.Pane>

                      {/* Commission Tab */}
                      <Tab.Pane
                        eventKey="commission"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header1">
                          <h5 style={{ margin: "0px" }}>
                            <FaCalculator className="me-2" />
                            Commission Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure commission rates and calculations
                          </p>
                        </div>
                        <div className="settings-section">
                          <SwitchControl
                            id="commission-type-switch"
                            label="Commission Type"
                            switchLabel={
                              settings.commissionType ? "ENABLE" : "DISABLE"
                            }
                            checked={settings.commissionType}
                            onChange={(e) =>
                              handleChange("commissionType", e.target.checked)
                            }
                            icon={FaCalculator}
                            description="Enable or disable commission calculations"
                          />

                          {/* <Row>
                            <Col md={6}>
                              <Form.Group className="mb-3">
                                <Form.Label className="form-label-modern">
                                  <FaCalculator className="me-2" />
                                  Normal Commission
                                </Form.Label>
                                <Form.Control
                                  type="text"
                                  placeholder="00.00"
                                  value={settings.normalCommission}
                                  onChange={(e) =>
                                    handleChange("normalCommission", e.target.value)
                                  }
                                  onBlur={(e) =>
                                    handleChange(
                                      "normalCommission",
                                      formatCommission(e.target.value)
                                    )
                                  }
                                  className="form-control-modern"
                                  disabled={!settings.commissionType}
                                />
                              </Form.Group>
                            </Col>
                          </Row> */}
                          <div
                            className={`special-commission-section ${!settings.commissionType ? "disabled-section" : ""}`}
                          >
                            <Col md={4}>
                              <Form.Group className="mb-3">
                                <Form.Label className="form-label-modern">
                                  <FaCalculator className="me-2" />
                                  Normal Commission
                                </Form.Label>
                                <Form.Control
                                  type="text"
                                  placeholder="00.00"
                                  value={settings.normalCommission}
                                  onChange={(e) =>
                                    handleChange(
                                      "normalCommission",
                                      e.target.value,
                                    )
                                  }
                                  onBlur={(e) =>
                                    handleChange(
                                      "normalCommission",
                                      formatCommission(e.target.value),
                                    )
                                  }
                                  className="form-control-modern"
                                  disabled={!settings.commissionType}
                                />
                              </Form.Group>
                            </Col>
                            <Form.Label className="form-label-modern">
                              <FaCalculator className="me-2" />
                              Special Commissions
                            </Form.Label>
                            <Row>
                              {[...Array(9)].map((_, i) => (
                                <Col md={4} key={i} className="mb-2">
                                  <Form.Control
                                    type="text"
                                    placeholder="00.00"
                                    value={
                                      settings.specialCommission?.[i] || ""
                                    }
                                    onChange={(e) =>
                                      handleSpecialCommissionChange(
                                        i,
                                        e.target.value,
                                      )
                                    }
                                    onBlur={(e) =>
                                      handleSpecialCommissionChange(
                                        i,
                                        formatCommission(e.target.value),
                                      )
                                    }
                                    className="form-control-modern"
                                    disabled={!settings.commissionType}
                                  />
                                </Col>
                              ))}
                            </Row>
                          </div>

                          {!settings.commissionType && (
                            <div className="commission-disabled-message">
                              <div className="alert alert-info" role="alert">
                                <FaCalculator className="me-2" />
                                Commission calculations are currently disabled.
                                Enable "Commission Type" to configure commission
                                rates.
                              </div>
                            </div>
                          )}
                        </div>
                      </Tab.Pane>

                      {/* Security Tab */}
                      <Tab.Pane
                        eventKey="security"
                        className="settings-tab-pane"
                      >
                        <div className="tab-header">
                          <h5 style={{ margin: "0px" }}>
                            <FaShieldAlt className="me-2" />
                            Security Settings
                          </h5>
                          <p style={{ marginLeft: "28px" }}>
                            Configure security and access control settings
                          </p>
                        </div>
                        <div className="settings-section">
                          <SwitchControl
                            id="security-machine-lock-switch"
                            label="Machine Lock"
                            switchLabel={
                              settings.machineLock ? "LOCK" : "UNLOCK"
                            }
                            checked={settings.machineLock}
                            onChange={(e) =>
                              handleChange("machineLock", e.target.checked)
                            }
                            icon={FaLock}
                            description="Lock the machine to prevent unauthorized access"
                          />
                        </div>
                      </Tab.Pane>
                    </Tab.Content>
                  </Col>
                </Row>
              </Tab.Container>
            </Card.Body>
          </Card>
        )}
        {/* Save Settings Card */}
        {!isLoading && deviceData && selectedDeviceId && (
          <Card className="save-settings-card mt-4">
            <Card.Body className="p-4">
              <div className="d-flex align-items-center justify-content-between save-settings-row">
                <div className="save-settings-info">
                  <h6 className="save-settings-title">
                    <FaSave className="me-1" />
                    Save Configuration
                  </h6>
                  <p className="save-settings-description">
                    {!hasUnsavedChanges
                      ? "No changes detected. Settings are up to date."
                      : "You have unsaved changes. Click save to apply your configuration."}
                  </p>
                </div>
                <div className="save-settings-actions">
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={handleSave}
                    disabled={!hasUnsavedChanges}
                    className="d-flex align-items-center save-button"
                  >
                    <FaSave className="me-2" />
                    Save Settings
                  </Button>
                </div>
              </div>
            </Card.Body>
          </Card>
        )}
      </Container>
    </div>
  );
};

export default SettingsPage;
