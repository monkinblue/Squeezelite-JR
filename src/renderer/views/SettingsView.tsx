import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  Monitor,
  Play,
  Radar,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Server,
  Sliders,
  Square,
  Terminal,
  Wifi,
  XCircle,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DENON_INPUT_SOURCES,
  type AudioOutputDevice,
  type DiscoveredAvr,
  type DiscoveredServer,
  type SettingsTab,
  type SleepPreventionMode,
  type WebviewSkin,
  type WolResult,
} from '@shared/types';
import { useApp } from '../context/AppContext';

const KEYBOARD_SHORTCUTS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: 'Ctrl + K', action: 'Open Command Palette (Jump to room, preset, or music)' },
  { keys: 'Ctrl + Shift + M', action: 'Toggle Always-on-Top Mini-Player Mode' },
  { keys: 'F5', action: 'Reload active view or LMS Webview' },
  { keys: 'F10', action: 'Open Settings' },
  { keys: 'F11', action: 'Toggle Fullscreen' },
  { keys: 'F12', action: 'Toggle Developer Tools' },
  { keys: 'Ctrl + / - / 0', action: 'Zoom In / Zoom Out / Reset (100%)' },
  { keys: 'Ctrl + M', action: 'Toggle Material Skin Webview' },
  { keys: 'Ctrl + Shift + A', action: 'Open Denon / Marantz AVR Panel' },
  { keys: 'Space', action: 'Play / Pause active player' },
];

function sliderStyle(value: number, min: number, max: number): React.CSSProperties {
  return {
    '--attr-min': min,
    '--attr-max': max,
    '--control-value': value,
  } as React.CSSProperties;
}

interface ToggleRowProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: ToggleRowProps): React.JSX.Element {
  const descriptionId = description ? `${id}-desc` : undefined;

  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#18181c]/55 px-4 py-3">
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-semibold text-zinc-100">
          {label}
        </label>
        {description ? (
          <p id={descriptionId} className="mt-0.5 text-xs text-zinc-400">
            {description}
          </p>
        ) : null}
      </div>

      <div className="relative inline-flex h-6 w-11 shrink-0 items-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          aria-describedby={descriptionId}
          onChange={(e) => onChange(e.target.checked)}
          className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className="h-6 w-11 rounded-full border border-white/[0.12] bg-zinc-800 transition-colors peer-checked:border-[#1db954] peer-checked:bg-[#1db954] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#1ed760] peer-disabled:opacity-50"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5"
        />
      </div>
    </div>
  );
}

export function SettingsView(): React.JSX.Element {
  const {
    settings,
    updateSettings,
    resetSettings,
    connection,
    discoveredServers,
    isDiscovering,
    discoverServers,
    connectLms,
    disconnectLms,
    triggerRescan,
    openAudioPrefs,
    avrDiscover,
    telnetLogs,
    squeezeliteStatus,
    avrState,
    setAvrDrawerOpen,
    windowState,
    setZoom,
    demoMode,
    setDemoMode,
    settingsTab: activeTab,
    setSettingsTab: setActiveTab,
    pushToast,
    isElectron,
  } = useApp();

  const idPrefix = useId();
  const fieldId = (name: string) => `${idPrefix}-${name}`;

  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  // ============================================================================
  // TAB 1: LMS SERVER FORM STATE
  // ============================================================================
  const [lmsAutoDiscover, setLmsAutoDiscover] = useState(settings.lms.autoDiscover);
  const [lmsHost, setLmsHost] = useState(settings.lms.host);
  const [lmsHttpPort, setLmsHttpPort] = useState(String(settings.lms.httpPort));
  const [lmsCliPort, setLmsCliPort] = useState(String(settings.lms.cliPort));
  const [lmsUseHttps, setLmsUseHttps] = useState(settings.lms.useHttps);
  const [lmsUsername, setLmsUsername] = useState(settings.lms.username);
  const [lmsPassword, setLmsPassword] = useState(settings.lms.password);
  const [showLmsPassword, setShowLmsPassword] = useState(false);
  const [lmsWebviewSkin, setLmsWebviewSkin] = useState<WebviewSkin>(settings.lms.webviewSkin);

  const [testingLms, setTestingLms] = useState(false);
  const [savingLms, setSavingLms] = useState(false);
  const [rescanBusy, setRescanBusy] = useState<'rescan' | 'wipecache' | null>(null);
  const [confirmWipeCache, setConfirmWipeCache] = useState(false);
  const [lmsTestResult, setLmsTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [telnetOpen, setTelnetOpen] = useState(false);
  const [telnetCommand, setTelnetCommand] = useState('');
  const [telnetBusy, setTelnetBusy] = useState(false);
  const [telnetResponse, setTelnetResponse] = useState<string | null>(null);

  // ============================================================================
  // TAB 2: LOCAL SQUEEZELITE PLAYER FORM STATE
  // ============================================================================
  const [sqEnabled, setSqEnabled] = useState(settings.squeezelite.enabled);
  const [sqAutoStart, setSqAutoStart] = useState(settings.squeezelite.autoStart);
  const [sqPlayerName, setSqPlayerName] = useState(settings.squeezelite.playerName);
  const [sqMacAddress, setSqMacAddress] = useState(settings.squeezelite.macAddress);
  const [sqOutputDevice, setSqOutputDevice] = useState(settings.squeezelite.outputDevice);
  const [sqFilterWdmKs, setSqFilterWdmKs] = useState(settings.squeezelite.filterWdmKs);
  const [sqWasapiExclusive, setSqWasapiExclusive] = useState(settings.squeezelite.wasapiExclusive);
  const [sqLatencyMs, setSqLatencyMs] = useState(String(settings.squeezelite.latencyMs));
  const [sqStreamBuf, setSqStreamBuf] = useState(String(settings.squeezelite.streamBufferKb));
  const [sqOutputBuf, setSqOutputBuf] = useState(String(settings.squeezelite.outputBufferKb));
  const [sqIdleTimeout, setSqIdleTimeout] = useState(String(settings.squeezelite.idleTimeoutSec));
  const [sqExtraArgs, setSqExtraArgs] = useState(settings.squeezelite.extraArgs);

  const [audioDevices, setAudioDevices] = useState<AudioOutputDevice[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [sqControlBusy, setSqControlBusy] = useState<'start' | 'stop' | 'restart' | null>(null);
  const [savingSq, setSavingSq] = useState(false);
  const [sqLogsOpen, setSqLogsOpen] = useState(true);

  // ============================================================================
  // TAB 3: WINDOWS & SHORTCUTS
  // ============================================================================
  const [sendingTestNotif, setSendingTestNotif] = useState(false);

  // ============================================================================
  // TAB 4: WAKE-ON-LAN FORM STATE
  // ============================================================================
  const [wolEnabled, setWolEnabled] = useState(settings.wol.enabled);
  const [wolMac, setWolMac] = useState(settings.wol.macAddress);
  const [wolBroadcast, setWolBroadcast] = useState(settings.wol.broadcastAddress);
  const [wolPort, setWolPort] = useState(String(settings.wol.port));
  const [wolAutoWake, setWolAutoWake] = useState(settings.wol.autoWakeOnStart);
  const [savingWol, setSavingWol] = useState(false);
  const [sendingWol, setSendingWol] = useState(false);
  const [wolResult, setWolResult] = useState<WolResult | null>(null);

  // ============================================================================
  // TAB 5: DENON / MARANTZ AVR FORM STATE
  // ============================================================================
  const [avrEnabled, setAvrEnabled] = useState(settings.avr.enabled);
  const [avrBrand, setAvrBrand] = useState<'denon' | 'marantz'>(settings.avr.brand);
  const [avrHost, setAvrHost] = useState(settings.avr.host);
  const [avrPort, setAvrPort] = useState(String(settings.avr.port));
  const [avrMaxVolume, setAvrMaxVolume] = useState(settings.avr.maxVolume);
  const [avrAutoPower, setAvrAutoPower] = useState(settings.avr.autoPowerOnPlay);
  const [avrAutoInput, setAvrAutoInput] = useState(settings.avr.autoInputOnPlay);
  const [avrRouteCtrlVol, setAvrRouteCtrlVol] = useState(settings.avr.routeCtrlVolumeToAvr);
  const [savingAvr, setSavingAvr] = useState(false);
  const [discoveringAvrs, setDiscoveringAvrs] = useState(false);
  const [discoveredAvrs, setDiscoveredAvrs] = useState<DiscoveredAvr[]>([]);
  const [avrDiscoveryRan, setAvrDiscoveryRan] = useState(false);

  // Track last-synced backend snapshots so unrelated background settings changes
  // (e.g. zoom, window bounds, activePlayerId, roomPresets, tray toggle) NEVER wipe unsaved drafts.
  const syncedLmsRef = useRef(settings.lms);
  const syncedSqRef = useRef(settings.squeezelite);
  const syncedWolRef = useRef(settings.wol);
  const syncedAvrRef = useRef(settings.avr);

  const isLmsDirty = useMemo(() => {
    const s = syncedLmsRef.current;
    return (
      lmsAutoDiscover !== s.autoDiscover ||
      lmsHost !== s.host ||
      lmsHttpPort !== String(s.httpPort) ||
      lmsCliPort !== String(s.cliPort) ||
      lmsUseHttps !== s.useHttps ||
      lmsUsername !== s.username ||
      lmsPassword !== s.password ||
      lmsWebviewSkin !== s.webviewSkin
    );
  }, [
    lmsAutoDiscover,
    lmsHost,
    lmsHttpPort,
    lmsCliPort,
    lmsUseHttps,
    lmsUsername,
    lmsPassword,
    lmsWebviewSkin,
  ]);

  const isSqDirty = useMemo(() => {
    const s = syncedSqRef.current;
    return (
      sqEnabled !== s.enabled ||
      sqAutoStart !== s.autoStart ||
      sqPlayerName !== s.playerName ||
      sqMacAddress !== s.macAddress ||
      sqOutputDevice !== s.outputDevice ||
      sqFilterWdmKs !== s.filterWdmKs ||
      sqWasapiExclusive !== s.wasapiExclusive ||
      sqLatencyMs !== String(s.latencyMs) ||
      sqStreamBuf !== String(s.streamBufferKb) ||
      sqOutputBuf !== String(s.outputBufferKb) ||
      sqIdleTimeout !== String(s.idleTimeoutSec) ||
      sqExtraArgs !== s.extraArgs
    );
  }, [
    sqEnabled,
    sqAutoStart,
    sqPlayerName,
    sqMacAddress,
    sqOutputDevice,
    sqFilterWdmKs,
    sqWasapiExclusive,
    sqLatencyMs,
    sqStreamBuf,
    sqOutputBuf,
    sqIdleTimeout,
    sqExtraArgs,
  ]);

  const isWolDirty = useMemo(() => {
    const s = syncedWolRef.current;
    return (
      wolEnabled !== s.enabled ||
      wolMac !== s.macAddress ||
      wolBroadcast !== s.broadcastAddress ||
      wolPort !== String(s.port) ||
      wolAutoWake !== s.autoWakeOnStart
    );
  }, [wolEnabled, wolMac, wolBroadcast, wolPort, wolAutoWake]);

  const isAvrDirty = useMemo(() => {
    const s = syncedAvrRef.current;
    return (
      avrEnabled !== s.enabled ||
      avrBrand !== s.brand ||
      avrHost !== s.host ||
      avrPort !== String(s.port) ||
      avrMaxVolume !== s.maxVolume ||
      avrAutoPower !== s.autoPowerOnPlay ||
      avrAutoInput !== s.autoInputOnPlay ||
      avrRouteCtrlVol !== s.routeCtrlVolumeToAvr
    );
  }, [
    avrEnabled,
    avrBrand,
    avrHost,
    avrPort,
    avrMaxVolume,
    avrAutoPower,
    avrAutoInput,
    avrRouteCtrlVol,
  ]);

  const syncLmsFromSettings = useCallback((lms: typeof settings.lms) => {
    syncedLmsRef.current = lms;
    setLmsAutoDiscover(lms.autoDiscover);
    setLmsHost(lms.host);
    setLmsHttpPort(String(lms.httpPort));
    setLmsCliPort(String(lms.cliPort));
    setLmsUseHttps(lms.useHttps);
    setLmsUsername(lms.username);
    setLmsPassword(lms.password);
    setLmsWebviewSkin(lms.webviewSkin);
  }, []);

  const syncSqFromSettings = useCallback((sq: typeof settings.squeezelite) => {
    syncedSqRef.current = sq;
    setSqEnabled(sq.enabled);
    setSqAutoStart(sq.autoStart);
    setSqPlayerName(sq.playerName);
    setSqMacAddress(sq.macAddress);
    setSqOutputDevice(sq.outputDevice);
    setSqFilterWdmKs(sq.filterWdmKs);
    setSqWasapiExclusive(sq.wasapiExclusive);
    setSqLatencyMs(String(sq.latencyMs));
    setSqStreamBuf(String(sq.streamBufferKb));
    setSqOutputBuf(String(sq.outputBufferKb));
    setSqIdleTimeout(String(sq.idleTimeoutSec));
    setSqExtraArgs(sq.extraArgs);
  }, []);

  const syncWolFromSettings = useCallback((wol: typeof settings.wol) => {
    syncedWolRef.current = wol;
    setWolEnabled(wol.enabled);
    setWolMac(wol.macAddress);
    setWolBroadcast(wol.broadcastAddress);
    setWolPort(String(wol.port));
    setWolAutoWake(wol.autoWakeOnStart);
  }, []);

  const syncAvrFromSettings = useCallback((avr: typeof settings.avr) => {
    syncedAvrRef.current = avr;
    setAvrEnabled(avr.enabled);
    setAvrBrand(avr.brand);
    setAvrHost(avr.host);
    setAvrPort(String(avr.port));
    setAvrMaxVolume(avr.maxVolume);
    setAvrAutoPower(avr.autoPowerOnPlay);
    setAvrAutoInput(avr.autoInputOnPlay);
    setAvrRouteCtrlVol(avr.routeCtrlVolumeToAvr);
  }, []);

  // Only hydrate a section from persisted settings when that section isn't being actively edited
  useEffect(() => {
    if (!isLmsDirty) {
      syncLmsFromSettings(settings.lms);
    }
  }, [settings.lms, isLmsDirty, syncLmsFromSettings]);

  useEffect(() => {
    if (!isSqDirty) {
      syncSqFromSettings(settings.squeezelite);
    }
  }, [settings.squeezelite, isSqDirty, syncSqFromSettings]);

  useEffect(() => {
    if (!isWolDirty) {
      syncWolFromSettings(settings.wol);
    }
  }, [settings.wol, isWolDirty, syncWolFromSettings]);

  useEffect(() => {
    if (!isAvrDirty) {
      syncAvrFromSettings(settings.avr);
    }
  }, [settings.avr, isAvrDirty, syncAvrFromSettings]);

  // Fetch local audio devices when opening Local Player tab or toggling WDM-KS filter
  const fetchAudioDevices = useCallback(async (filterOutWdmKs: boolean) => {
    if (!window.squeezeliteJr) {
      setAudioDevices([]);
      return;
    }
    setLoadingDevices(true);
    try {
      const list = await window.squeezeliteJr.squeezelite.listDevices(!filterOutWdmKs);
      setAudioDevices(list);
    } catch {
      setAudioDevices([]);
    } finally {
      setLoadingDevices(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'player') {
      void fetchAudioDevices(sqFilterWdmKs);
    }
  }, [activeTab, sqFilterWdmKs, fetchAudioDevices]);

  // ============================================================================
  // HANDLERS
  // ============================================================================
  const handleResetDefaults = async () => {
    setResetting(true);
    try {
      const fresh = await resetSettings();
      syncLmsFromSettings(fresh.lms);
      syncSqFromSettings(fresh.squeezelite);
      syncWolFromSettings(fresh.wol);
      syncAvrFromSettings(fresh.avr);
      setConfirmReset(false);
      pushToast({
        tone: 'success',
        title: 'Defaults restored',
        detail: 'All Squeezelite-JR settings were reset to factory defaults.',
      });
    } finally {
      setResetting(false);
    }
  };

  // Tab 1 handlers
  const buildLmsPatch = () => ({
    autoDiscover: lmsAutoDiscover,
    host: lmsHost.trim(),
    httpPort: Number.parseInt(lmsHttpPort, 10) || 9000,
    cliPort: Number.parseInt(lmsCliPort, 10) || 9090,
    useHttps: lmsUseHttps,
    username: lmsUsername.trim(),
    password: lmsPassword,
    webviewSkin: lmsWebviewSkin,
  });

  const handleApplyDiscoveredServer = async (srv: DiscoveredServer) => {
    setLmsHost(srv.ip);
    setLmsHttpPort(String(srv.httpPort));
    setLmsCliPort(String(srv.cliPort));
    setSavingLms(true);
    try {
      const patch = {
        ...buildLmsPatch(),
        host: srv.ip,
        httpPort: srv.httpPort,
        cliPort: srv.cliPort,
      };
      const updated = await updateSettings({ lms: patch });
      syncLmsFromSettings(updated.lms);
      await connectLms(patch);
      pushToast({
        tone: 'success',
        title: `Connected to ${srv.name || srv.ip}`,
      });
    } finally {
      setSavingLms(false);
    }
  };

  const handleTestLmsConnection = async () => {
    const patch = buildLmsPatch();
    if (!patch.host) {
      setLmsTestResult({ ok: false, message: 'Please enter a server host or IP address first.' });
      return;
    }
    setTestingLms(true);
    setLmsTestResult(null);
    try {
      if (!window.squeezeliteJr) {
        setLmsTestResult({
          ok: false,
          message: 'Direct connection testing requires the Electron desktop runtime.',
        });
        return;
      }
      const res = await window.squeezeliteJr.lms.testConnection(patch);
      if (res.ok) {
        setLmsTestResult({
          ok: true,
          message: `Connected to ${res.serverName || patch.host}${
            res.version ? ` (LMS ${res.version})` : ''
          }${res.playerCount !== undefined ? ` · ${res.playerCount} players` : ''}`,
        });
      } else {
        setLmsTestResult({
          ok: false,
          message: res.error || 'Could not reach Lyrion Music Server.',
        });
      }
    } catch (err) {
      setLmsTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingLms(false);
    }
  };

  const handleSaveAndConnectLms = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingLms(true);
    try {
      const patch = buildLmsPatch();
      const updated = await updateSettings({ lms: patch });
      syncLmsFromSettings(updated.lms);
      if (patch.host) {
        await connectLms(patch);
      }
      pushToast({
        tone: 'success',
        title: 'LMS server settings saved',
        detail: patch.host ? `Connecting to ${patch.host}:${patch.httpPort}` : undefined,
      });
    } finally {
      setSavingLms(false);
    }
  };

  const handleSendTelnetCommand = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cmd = telnetCommand.trim();
    if (!cmd || telnetBusy) return;
    if (!window.squeezeliteJr) {
      setTelnetResponse('Telnet CLI commands require the Electron desktop runtime.');
      return;
    }
    setTelnetBusy(true);
    try {
      const response = await window.squeezeliteJr.lms.sendTelnetCommand(cmd);
      setTelnetResponse(response || '(empty response)');
    } catch (err) {
      setTelnetResponse(
        `Error: ${err instanceof Error ? err.message : 'Failed to execute CLI command'}`
      );
    } finally {
      setTelnetBusy(false);
    }
  };

  // Tab 2 handlers
  const handleSqueezeliteProcess = async (action: 'start' | 'stop' | 'restart') => {
    if (!window.squeezeliteJr || sqControlBusy) return;
    setSqControlBusy(action);
    try {
      if (action === 'start') {
        await window.squeezeliteJr.squeezelite.start();
        pushToast({ tone: 'success', title: 'Local Squeezelite started' });
      } else if (action === 'stop') {
        await window.squeezeliteJr.squeezelite.stop();
        pushToast({ tone: 'info', title: 'Local Squeezelite stopped' });
      } else {
        await window.squeezeliteJr.squeezelite.restart();
        pushToast({ tone: 'success', title: 'Local Squeezelite restarted' });
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: `Squeezelite ${action} failed`,
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSqControlBusy(null);
    }
  };

  const saveLocalPlayerSettings = async (restartAfter = false) => {
    setSavingSq(true);
    try {
      const prevSq = syncedSqRef.current;
      const nextSqPatch = {
        enabled: sqEnabled,
        autoStart: sqAutoStart,
        playerName: sqPlayerName.trim() || 'Squeezelite-JR',
        macAddress: sqMacAddress.trim(),
        outputDevice: sqOutputDevice,
        filterWdmKs: sqFilterWdmKs,
        wasapiExclusive: sqWasapiExclusive,
        latencyMs: Math.max(10, Number.parseInt(sqLatencyMs, 10) || 100),
        streamBufferKb: Math.max(256, Number.parseInt(sqStreamBuf, 10) || 2048),
        outputBufferKb: Math.max(256, Number.parseInt(sqOutputBuf, 10) || 3445),
        idleTimeoutSec: Math.max(0, Number.parseInt(sqIdleTimeout, 10) || 0),
        extraArgs: sqExtraArgs.trim(),
      };
      const launchConfigChanged =
        prevSq.playerName !== nextSqPatch.playerName ||
        prevSq.macAddress !== nextSqPatch.macAddress ||
        prevSq.outputDevice !== nextSqPatch.outputDevice ||
        prevSq.wasapiExclusive !== nextSqPatch.wasapiExclusive ||
        prevSq.latencyMs !== nextSqPatch.latencyMs ||
        prevSq.streamBufferKb !== nextSqPatch.streamBufferKb ||
        prevSq.outputBufferKb !== nextSqPatch.outputBufferKb ||
        prevSq.idleTimeoutSec !== nextSqPatch.idleTimeoutSec ||
        prevSq.extraArgs !== nextSqPatch.extraArgs;

      const wasRunning =
        squeezeliteStatus.state === 'running' || squeezeliteStatus.state === 'starting';

      const updated = await updateSettings({ squeezelite: nextSqPatch });
      syncSqFromSettings(updated.squeezelite);

      // Avoid double-restarting: main.ts already auto-restarts when running & launch args changed.
      const autoRestartedByMain = nextSqPatch.enabled && wasRunning && launchConfigChanged;
      if (restartAfter && nextSqPatch.enabled && window.squeezeliteJr && !autoRestartedByMain) {
        await window.squeezeliteJr.squeezelite.restart();
      }
      pushToast({
        tone: 'success',
        title: restartAfter
          ? 'Local player settings saved & restarted'
          : 'Local player settings saved',
      });
    } finally {
      setSavingSq(false);
    }
  };

  // Tab 3 handlers
  const updateWindowSetting = async (
    patch: Partial<typeof settings.windows>,
    toastTitle: string
  ) => {
    await updateSettings({ windows: patch });
    pushToast({ tone: 'success', title: toastTitle });
  };

  const handleTestNotification = async () => {
    setSendingTestNotif(true);
    try {
      if (window.squeezeliteJr) {
        const ok = await window.squeezeliteJr.system.testNotification();
        pushToast({
          tone: ok ? 'success' : 'warning',
          title: ok ? 'Test Windows notification sent' : 'Windows notifications are unavailable',
        });
      } else {
        pushToast({
          tone: 'info',
          title: 'Test notification preview',
          detail: 'Native Windows toast notifications activate in the desktop app.',
        });
      }
    } finally {
      setSendingTestNotif(false);
    }
  };

  // Tab 4 handlers
  const handleSaveWol = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingWol(true);
    try {
      const updated = await updateSettings({
        wol: {
          enabled: wolEnabled,
          macAddress: wolMac.trim(),
          broadcastAddress: wolBroadcast.trim() || '255.255.255.255',
          port: Number.parseInt(wolPort, 10) || 9,
          autoWakeOnStart: wolAutoWake,
        },
      });
      syncWolFromSettings(updated.wol);
      pushToast({ tone: 'success', title: 'Wake-on-LAN settings saved' });
    } finally {
      setSavingWol(false);
    }
  };

  const handleSendWol = async () => {
    const mac = wolMac.trim();
    if (!mac) {
      setWolResult({
        ok: false,
        macAddress: '',
        broadcastTargets: [],
        error: 'Enter the LMS server MAC address before sending a magic packet.',
      });
      return;
    }
    setSendingWol(true);
    setWolResult(null);
    try {
      if (!window.squeezeliteJr) {
        setWolResult({
          ok: false,
          macAddress: mac,
          broadcastTargets: [],
          error: 'UDP Wake-on-LAN broadcasting requires the Electron desktop runtime.',
        });
        return;
      }
      const res = await window.squeezeliteJr.wol.send(
        mac,
        wolBroadcast.trim() || '255.255.255.255',
        Number.parseInt(wolPort, 10) || 9
      );
      setWolResult(res);
      pushToast({
        tone: res.ok ? 'success' : 'error',
        title: res.ok ? 'Wake-on-LAN magic packet sent' : 'Wake-on-LAN failed',
        detail: res.ok ? `Target: ${res.broadcastTargets.join(', ')}` : res.error,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send magic packet.';
      setWolResult({ ok: false, macAddress: mac, broadcastTargets: [], error: msg });
    } finally {
      setSendingWol(false);
    }
  };

  const handleTriggerRescan = async (mode: 'rescan' | 'wipecache') => {
    if (rescanBusy) return;
    setRescanBusy(mode);
    setConfirmWipeCache(false);
    try {
      await triggerRescan(mode);
    } finally {
      setRescanBusy(null);
    }
  };

  // Tab 5 handlers
  const handleDiscoverAvrs = async () => {
    if (discoveringAvrs) return;
    setDiscoveringAvrs(true);
    setAvrDiscoveryRan(false);
    try {
      const found = await avrDiscover(2500);
      setDiscoveredAvrs(found);
      setAvrDiscoveryRan(true);
      if (found.length === 0) {
        pushToast({
          tone: 'info',
          title: 'No Denon / Marantz AVRs discovered',
          detail: 'Ensure your receiver has Network Control enabled and is on the same subnet.',
        });
      }
    } finally {
      setDiscoveringAvrs(false);
    }
  };

  const handleSaveAndConnectAvr = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingAvr(true);
    try {
      const portNum = Number.parseInt(avrPort, 10) || 23;
      const updated = await updateSettings({
        avr: {
          enabled: avrEnabled,
          brand: avrBrand,
          host: avrHost.trim(),
          port: portNum,
          maxVolume: avrMaxVolume,
          autoPowerOnPlay: avrAutoPower,
          autoInputOnPlay: avrAutoInput,
          routeCtrlVolumeToAvr: avrRouteCtrlVol,
        },
      });
      syncAvrFromSettings(updated.avr);
      if (avrEnabled && avrHost.trim() && window.squeezeliteJr) {
        if (demoMode) {
          setDemoMode(false);
        }
        await window.squeezeliteJr.avr.connect(avrHost.trim(), portNum);
      }
      pushToast({
        tone: 'success',
        title: 'AVR settings saved',
        detail: avrEnabled && avrHost.trim() ? `Connecting to ${avrHost.trim()}:${portNum}` : undefined,
      });
    } finally {
      setSavingAvr(false);
    }
  };

  const currentZoomPct = Math.round((windowState.zoomFactor || settings.windows.zoomFactor || 1) * 100);
  const avrMaxDb = (avrMaxVolume - 80).toFixed(1);

  const selectedDeviceMissing =
    Boolean(sqOutputDevice) &&
    sqOutputDevice !== 'default' &&
    !audioDevices.some((d) => d.id === sqOutputDevice);

  const tabs: ReadonlyArray<{ id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'lms', label: 'LMS Server', icon: Server },
    { id: 'player', label: 'Local Player', icon: Cpu },
    { id: 'windows', label: 'Windows & Keys', icon: Monitor },
    { id: 'wol', label: 'Wake-on-LAN', icon: Zap },
    { id: 'avr', label: 'Denon / Marantz AVR', icon: Sliders },
  ];

  return (
    <section className="studio-scroll flex h-full flex-col overflow-y-auto bg-[#09090b]">
      {/* Header */}
      <header className="ambient-hero-wash shrink-0 border-b border-white/[0.08] px-6 py-6 sm:px-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Settings
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              Configure Lyrion Music Server, embedded Squeezelite audio output, Windows desktop
              integration, Wake-on-LAN, and Denon / Marantz AVR control.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {confirmReset ? (
              <div className="flex items-center gap-2 rounded-full border border-red-500/40 bg-red-500/15 px-3 py-1.5">
                <span className="text-xs font-semibold text-red-200">Reset all settings?</span>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleResetDefaults()}
                  className="rounded-full bg-red-500 px-3 py-1 text-xs font-bold text-white hover:bg-red-400 disabled:opacity-50"
                >
                  {resetting ? 'Resetting...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-zinc-200 hover:bg-white/20"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#18181c] px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset Defaults
              </button>
            )}
          </div>
        </div>

        {/* 5 Section Tabs */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className="mx-auto mt-5 flex max-w-5xl flex-wrap gap-2"
        >
          {tabs.map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                id={fieldId(`tab-${id}`)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={fieldId(`panel-${id}`)}
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${
                  selected
                    ? 'bg-[#1db954] text-black shadow-md shadow-[#1db954]/20'
                    : 'border border-white/[0.08] bg-[#121215] text-zinc-300 hover:bg-[#18181c] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Active Tab Content */}
      <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-6 sm:px-8">
        {/* ================================================================ */}
        {/* TAB 1: LMS SERVER                                                */}
        {/* ================================================================ */}
        {activeTab === 'lms' ? (
          <div
            id={fieldId('panel-lms')}
            role="tabpanel"
            aria-labelledby={fieldId('tab-lms')}
            className="space-y-6"
          >
            {/* Auto-Discovery Card */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Auto-Discovery (SlimProto UDP 3483)
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Automatically locate Lyrion Music Servers on your local subnet.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isDiscovering}
                  onClick={() => void discoverServers()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-60"
                >
                  {isDiscovering ? (
                    <Radar className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {isDiscovering ? 'Scanning Network...' : 'Scan Network Now'}
                </button>
              </div>

              <ToggleRow
                id={fieldId('lms-autodiscover')}
                label="Auto-discover LMS on startup"
                description="Automatically broadcast SlimProto discovery when no manual host is connected."
                checked={lmsAutoDiscover}
                onChange={(val) => {
                  setLmsAutoDiscover(val);
                  void updateSettings({ lms: { autoDiscover: val } }).then(() =>
                    pushToast({ tone: 'success', title: 'Auto-discovery preference updated' })
                  );
                }}
              />

              {discoveredServers.length > 0 ? (
                <div className="mt-4 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                    Discovered Servers ({discoveredServers.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {discoveredServers.map((srv) => (
                      <div
                        key={`${srv.ip}:${srv.httpPort}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#18181c] p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-white">
                            {srv.name || 'Lyrion Music Server'}
                          </p>
                          <p className="truncate text-xs tabular-nums text-zinc-400">
                            {srv.ip} · HTTP :{srv.httpPort} · CLI :{srv.cliPort}
                            {srv.version ? ` · v${srv.version}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={savingLms}
                          onClick={() => void handleApplyDiscoveredServer(srv)}
                          className="shrink-0 rounded-full bg-[#1db954] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#1ed760] disabled:opacity-50"
                        >
                          Apply &amp; Connect
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            {/* Manual Server Configuration */}
            <form
              onSubmit={(e) => void handleSaveAndConnectLms(e)}
              className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white">Manual Server Configuration</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Direct JSON-RPC and Telnet CLI connection details for your LMS instance.
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    connection.status === 'connected'
                      ? 'border-[#1db954]/35 bg-[#1db954]/15 text-[#1ed760]'
                      : connection.status === 'error'
                      ? 'border-red-500/35 bg-red-500/15 text-red-300'
                      : 'border-white/[0.1] bg-white/[0.05] text-zinc-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      connection.status === 'connected'
                        ? 'bg-[#1ed760]'
                        : connection.status === 'error'
                        ? 'bg-red-400'
                        : 'bg-zinc-500'
                    }`}
                    aria-hidden="true"
                  />
                  {connection.status === 'connected'
                    ? `Connected · ${connection.serverName || connection.host}`
                    : connection.status}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label
                    htmlFor={fieldId('lms-host')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Host / IP Address
                  </label>
                  <input
                    id={fieldId('lms-host')}
                    type="text"
                    value={lmsHost}
                    onChange={(e) => setLmsHost(e.target.value)}
                    placeholder="192.168.1.10"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor={fieldId('lms-http-port')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    HTTP / JSON-RPC Port
                  </label>
                  <input
                    id={fieldId('lms-http-port')}
                    type="number"
                    min={1}
                    max={65535}
                    value={lmsHttpPort}
                    onChange={(e) => setLmsHttpPort(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor={fieldId('lms-cli-port')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Telnet CLI Port
                  </label>
                  <input
                    id={fieldId('lms-cli-port')}
                    type="number"
                    min={1}
                    max={65535}
                    value={lmsCliPort}
                    onChange={(e) => setLmsCliPort(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor={fieldId('lms-username')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Username (HTTP Basic &amp; CLI Auth)
                  </label>
                  <input
                    id={fieldId('lms-username')}
                    type="text"
                    autoComplete="username"
                    value={lmsUsername}
                    onChange={(e) => setLmsUsername(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor={fieldId('lms-password')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id={fieldId('lms-password')}
                      type={showLmsPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={lmsPassword}
                      onChange={(e) => setLmsPassword(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] py-2 pl-3.5 pr-9 text-sm text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLmsPassword((prev) => !prev)}
                      aria-label={showLmsPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
                    >
                      {showLmsPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor={fieldId('lms-skin')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Default Webview Skin
                  </label>
                  <select
                    id={fieldId('lms-skin')}
                    value={lmsWebviewSkin}
                    onChange={(e) => setLmsWebviewSkin(e.target.value as WebviewSkin)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm text-white focus:border-[#1db954] focus:outline-none"
                  >
                    <option value="material">Material Skin (Recommended)</option>
                    <option value="classic">Legacy LMS Web UI</option>
                  </select>
                </div>
              </div>

              <ToggleRow
                id={fieldId('lms-https')}
                label="Use HTTPS (TLS)"
                description="Enable when connecting through an SSL/TLS reverse proxy in front of LMS."
                checked={lmsUseHttps}
                onChange={setLmsUseHttps}
              />

              {lmsTestResult ? (
                <div
                  role="status"
                  className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                    lmsTestResult.ok
                      ? 'border-[#1db954]/35 bg-[#1db954]/10 text-[#1ed760]'
                      : 'border-red-500/35 bg-red-500/10 text-red-300'
                  }`}
                >
                  {lmsTestResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{lmsTestResult.message}</span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={savingLms}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-5 py-2.5 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-50"
                >
                  {savingLms ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Save &amp; Connect
                </button>

                <button
                  type="button"
                  disabled={testingLms}
                  onClick={() => void handleTestLmsConnection()}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12] disabled:opacity-50"
                >
                  {testingLms ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Test Connection
                </button>

                {connection.status === 'connected' ? (
                  <button
                    type="button"
                    onClick={() => void disconnectLms()}
                    className="ml-auto rounded-full border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20"
                  >
                    Disconnect
                  </button>
                ) : null}
              </div>
            </form>

            {/* Expandable Live Telnet CLI Diagnostics Console */}
            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215]">
              <button
                type="button"
                aria-expanded={telnetOpen}
                onClick={() => setTelnetOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-[#18181c]"
              >
                <div className="flex items-center gap-2.5">
                  <Terminal className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-white">
                    Live Telnet CLI Diagnostics Console
                  </h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      connection.telnetConnected
                        ? 'bg-[#1db954]/15 text-[#1ed760]'
                        : 'bg-white/[0.06] text-zinc-400'
                    }`}
                  >
                    {connection.telnetConnected ? 'CLI Live' : 'CLI Offline'}
                  </span>
                </div>
                {telnetOpen ? (
                  <ChevronUp className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                )}
              </button>

              {telnetOpen ? (
                <div className="space-y-4 border-t border-white/[0.08] p-5">
                  <div className="studio-scroll h-48 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#09090b] p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {telnetLogs.length === 0 ? (
                      <p className="text-zinc-500">
                        No Telnet CLI push events recorded yet. Connect to LMS to stream live player
                        events.
                      </p>
                    ) : (
                      telnetLogs.slice(-80).map((entry, idx) => (
                        <div key={`${entry.timestamp}-${idx}`} className="py-0.5">
                          <span className="text-zinc-500">
                            [{new Date(entry.timestamp).toLocaleTimeString()}]
                          </span>{' '}
                          <span className="text-[#1ed760]">{entry.command}</span>{' '}
                          <span className="text-zinc-300">{entry.raw}</span>
                        </div>
                      ))
                    )}
                  </div>

                  <form
                    onSubmit={(e) => void handleSendTelnetCommand(e)}
                    className="flex flex-col gap-2 sm:flex-row sm:items-end"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor={fieldId('telnet-cmd')}
                        className="mb-1.5 block text-xs font-semibold text-zinc-300"
                      >
                        Send Raw LMS CLI Command
                      </label>
                      <input
                        id={fieldId('telnet-cmd')}
                        type="text"
                        value={telnetCommand}
                        onChange={(e) => setTelnetCommand(e.target.value)}
                        placeholder="e.g. serverstatus 0 10  or  players 0 10"
                        className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!telnetCommand.trim() || telnetBusy}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1db954] px-4 py-2 text-xs font-bold text-black hover:bg-[#1ed760] disabled:opacity-50"
                    >
                      {telnetBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Send Command
                    </button>
                  </form>

                  {telnetResponse !== null ? (
                    <pre className="studio-scroll max-h-36 overflow-auto rounded-xl border border-white/[0.08] bg-[#09090b] p-3 font-mono text-[11px] text-emerald-300 whitespace-pre-wrap break-all">
                      {telnetResponse}
                    </pre>
                  ) : null}
                </div>
              ) : null}
            </section>

            {/* LMS Library Rescan */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">LMS Library Scanner</h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Scan for newly added music files or rebuild the Lyrion Music Server database from scratch.
                  </p>
                </div>
                {connection.libraryStats?.scanning ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1db954]/35 bg-[#1db954]/15 px-3 py-1 text-xs font-semibold text-[#1ed760]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    {connection.libraryStats.scanProgress || 'Scan in progress…'}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-xs text-zinc-400">
                    Idle
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={
                    (connection.status !== 'connected' && !demoMode) ||
                    rescanBusy !== null ||
                    Boolean(connection.libraryStats?.scanning)
                  }
                  onClick={() => void handleTriggerRescan('rescan')}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  {rescanBusy === 'rescan' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Look for New &amp; Changed Media
                </button>

                {confirmWipeCache ? (
                  <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1.5">
                    <span className="text-xs font-semibold text-amber-200">
                      Clear library cache &amp; rescan all?
                    </span>
                    <button
                      type="button"
                      disabled={rescanBusy !== null}
                      onClick={() => void handleTriggerRescan('wipecache')}
                      className="rounded-full bg-amber-500 px-3 py-1 text-xs font-bold text-black hover:bg-amber-400 cursor-pointer"
                    >
                      Confirm Wipe
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipeCache(false)}
                      className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-zinc-200 hover:bg-white/20 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={
                      (connection.status !== 'connected' && !demoMode) ||
                      rescanBusy !== null ||
                      Boolean(connection.libraryStats?.scanning)
                    }
                    onClick={() => setConfirmWipeCache(true)}
                    className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#18181c] px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:border-amber-400/40 hover:bg-amber-500/10 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear Library &amp; Rescan Everything
                  </button>
                )}
              </div>
            </section>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* TAB 2: LOCAL PLAYER (./bin/squeezelite-win.exe)                  */}
        {/* ================================================================ */}
        {activeTab === 'player' ? (
          <div
            id={fieldId('panel-player')}
            role="tabpanel"
            aria-labelledby={fieldId('tab-player')}
            className="space-y-6"
          >
            {/* Live Squeezelite Process Status Card */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-white">
                      Managed Squeezelite Process
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                        squeezeliteStatus.state === 'running'
                          ? 'border-[#1db954]/35 bg-[#1db954]/15 text-[#1ed760]'
                          : squeezeliteStatus.state === 'starting'
                          ? 'border-amber-400/35 bg-amber-400/15 text-amber-300'
                          : squeezeliteStatus.state === 'error'
                          ? 'border-red-500/35 bg-red-500/15 text-red-300'
                          : 'border-white/[0.1] bg-white/[0.05] text-zinc-400'
                      }`}
                    >
                      {squeezeliteStatus.state}
                    </span>
                  </div>

                  <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-400">
                    <div>
                      <dt className="inline text-zinc-500">PID: </dt>
                      <dd className="inline font-mono tabular-nums text-zinc-200">
                        {squeezeliteStatus.pid ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline text-zinc-500">Restarts: </dt>
                      <dd className="inline tabular-nums text-zinc-200">
                        {squeezeliteStatus.restartCount}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="inline text-zinc-500">Binary: </dt>
                      <dd className="inline break-all font-mono text-[11px] text-zinc-300">
                        {squeezeliteStatus.binaryPath || './bin/squeezelite-win.exe'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!isElectron || sqControlBusy !== null || squeezeliteStatus.state === 'running'}
                    onClick={() => void handleSqueezeliteProcess('start')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1db954] px-3.5 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                  >
                    {sqControlBusy === 'start' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                    Start
                  </button>

                  <button
                    type="button"
                    disabled={!isElectron || sqControlBusy !== null || squeezeliteStatus.state === 'stopped'}
                    onClick={() => void handleSqueezeliteProcess('stop')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30 disabled:cursor-not-allowed disabled:border-white/[0.08] disabled:bg-zinc-800/80 disabled:text-zinc-500"
                  >
                    {sqControlBusy === 'stop' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                    Stop
                  </button>

                  <button
                    type="button"
                    disabled={!isElectron || sqControlBusy !== null}
                    onClick={() => void handleSqueezeliteProcess('restart')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.06] px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:border-white/[0.08] disabled:bg-zinc-800/80 disabled:text-zinc-500"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${sqControlBusy === 'restart' ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Restart
                  </button>

                  <button
                    type="button"
                    onClick={() => openAudioPrefs()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#1db954]/35 bg-[#1db954]/12 px-3.5 py-2 text-xs font-semibold text-[#1ed760] transition hover:bg-[#1db954]/22 cursor-pointer"
                  >
                    <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                    LMS Audio Prefs
                  </button>
                </div>
              </div>

              {!squeezeliteStatus.binaryExists ? (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                  <div>
                    <p className="font-semibold text-amber-100">
                      squeezelite-win.exe binary not detected
                    </p>
                    <p className="mt-0.5 text-amber-200/80">
                      Place <code className="font-mono">squeezelite-win.exe</code> in{' '}
                      <code className="font-mono">
                        {squeezeliteStatus.binaryPath || './bin/squeezelite-win.exe'}
                      </code>{' '}
                      to enable bit-perfect local playback.
                    </p>
                  </div>
                </div>
              ) : null}

              {squeezeliteStatus.lastError ? (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
                >
                  <strong>Last error:</strong> {squeezeliteStatus.lastError}
                </div>
              ) : null}
            </section>

            {/* Local Player Configuration Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void saveLocalPlayerSettings(false);
              }}
              className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-5"
            >
              <h2 className="text-base font-bold text-white">Player Identity &amp; Audio Device</h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ToggleRow
                  id={fieldId('sq-enabled')}
                  label="Enable Local Player"
                  description="Run embedded Squeezelite audio playback on this PC."
                  checked={sqEnabled}
                  onChange={setSqEnabled}
                />
                <ToggleRow
                  id={fieldId('sq-autostart')}
                  label="Auto-Start with App"
                  description="Launch Squeezelite automatically when Squeezelite-JR opens."
                  checked={sqAutoStart}
                  onChange={setSqAutoStart}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={fieldId('sq-name')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Player Name (shown in LMS)
                  </label>
                  <input
                    id={fieldId('sq-name')}
                    type="text"
                    value={sqPlayerName}
                    onChange={(e) => setSqPlayerName(e.target.value)}
                    placeholder="Squeezelite-JR"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm text-white focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor={fieldId('sq-mac')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    MAC Address Override
                  </label>
                  <input
                    id={fieldId('sq-mac')}
                    type="text"
                    value={sqMacAddress}
                    onChange={(e) => setSqMacAddress(e.target.value)}
                    placeholder="Leave blank to auto-detect (e.g. aa:bb:cc:dd:ee:ff)"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 font-mono text-sm text-white placeholder:font-sans placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                  />
                </div>
              </div>

              {/* Audio Output Device Selector + WDM-KS Filter */}
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#18181c]/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={fieldId('sq-device')}
                    className="text-xs font-bold uppercase tracking-wider text-zinc-300"
                  >
                    Audio Output Device
                  </label>

                  <button
                    type="button"
                    disabled={loadingDevices || !isElectron}
                    onClick={() => void fetchAudioDevices(sqFilterWdmKs)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1 text-xs font-semibold text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loadingDevices ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh Audio Devices
                  </button>
                </div>

                <select
                  id={fieldId('sq-device')}
                  value={sqOutputDevice}
                  onChange={(e) => setSqOutputDevice(e.target.value)}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#121215] px-3.5 py-2.5 text-sm text-white focus:border-[#1db954] focus:outline-none"
                >
                  <option value="">Default System Audio Output</option>
                  {selectedDeviceMissing ? (
                    <option value={sqOutputDevice}>Saved Device ID: {sqOutputDevice}</option>
                  ) : null}
                  {audioDevices.map((dev) => (
                    <option key={`${dev.id}-${dev.name}`} value={dev.id}>
                      [{dev.hostApi}] {dev.name} (ID {dev.id})
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2.5 pt-1">
                  <input
                    id={fieldId('sq-filter-wdmks')}
                    type="checkbox"
                    checked={sqFilterWdmKs}
                    onChange={(e) => setSqFilterWdmKs(e.target.checked)}
                    className="h-4 w-4 rounded border-white/20 bg-zinc-900 accent-[#1db954]"
                  />
                  <label
                    htmlFor={fieldId('sq-filter-wdmks')}
                    className="cursor-pointer text-xs font-medium text-zinc-300"
                  >
                    Filter out WDM-KS devices (Recommended — prevents unstable Windows kernel-streaming endpoints)
                  </label>
                </div>
              </div>

              {/* Advanced Audio Tuning */}
              <div className="space-y-4 border-t border-white/[0.08] pt-5">
                <h3 className="text-sm font-bold text-white">Advanced Audio Tuning</h3>

                <ToggleRow
                  id={fieldId('sq-wasapi')}
                  label="WASAPI Exclusive Mode"
                  description="Bypass the Windows audio mixer for bit-perfect DAC output (adds -a :::0 / exclusive flags)."
                  checked={sqWasapiExclusive}
                  onChange={setSqWasapiExclusive}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label
                      htmlFor={fieldId('sq-latency')}
                      className="mb-1.5 block text-xs font-semibold text-zinc-300"
                    >
                      Target Latency (ms)
                    </label>
                    <input
                      id={fieldId('sq-latency')}
                      type="number"
                      min={10}
                      max={2000}
                      value={sqLatencyMs}
                      onChange={(e) => setSqLatencyMs(e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={fieldId('sq-stream-buf')}
                      className="mb-1.5 block text-xs font-semibold text-zinc-300"
                    >
                      Stream Buffer (KB)
                    </label>
                    <input
                      id={fieldId('sq-stream-buf')}
                      type="number"
                      min={256}
                      max={65536}
                      value={sqStreamBuf}
                      onChange={(e) => setSqStreamBuf(e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={fieldId('sq-output-buf')}
                      className="mb-1.5 block text-xs font-semibold text-zinc-300"
                    >
                      Output Buffer (KB)
                    </label>
                    <input
                      id={fieldId('sq-output-buf')}
                      type="number"
                      min={256}
                      max={65536}
                      value={sqOutputBuf}
                      onChange={(e) => setSqOutputBuf(e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={fieldId('sq-idle')}
                      className="mb-1.5 block text-xs font-semibold text-zinc-300"
                    >
                      Close Idle Device (sec)
                    </label>
                    <input
                      id={fieldId('sq-idle')}
                      type="number"
                      min={0}
                      max={3600}
                      value={sqIdleTimeout}
                      onChange={(e) => setSqIdleTimeout(e.target.value)}
                      className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={fieldId('sq-extra-args')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Extra CLI Arguments
                  </label>
                  <input
                    id={fieldId('sq-extra-args')}
                    type="text"
                    value={sqExtraArgs}
                    onChange={(e) => setSqExtraArgs(e.target.value)}
                    placeholder="e.g. -r 44100-192000 -u vE"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 font-mono text-xs text-white placeholder:font-sans placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={savingSq}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-5 py-2.5 text-xs font-bold text-black hover:bg-[#1ed760] disabled:opacity-50"
                >
                  {savingSq ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Save Player Settings
                </button>

                {isElectron ? (
                  <button
                    type="button"
                    disabled={savingSq}
                    onClick={() => void saveLocalPlayerSettings(true)}
                    className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12] disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    Save &amp; Restart Player
                  </button>
                ) : null}
              </div>
            </form>

            {/* Collapsible Live Squeezelite Process Logs */}
            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121215]">
              <button
                type="button"
                aria-expanded={sqLogsOpen}
                onClick={() => setSqLogsOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-[#18181c]"
              >
                <div className="flex items-center gap-2.5">
                  <Terminal className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-white">Live Squeezelite Process Logs</h2>
                  <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-400">
                    {squeezeliteStatus.logs.length} lines
                  </span>
                </div>
                {sqLogsOpen ? (
                  <ChevronUp className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                )}
              </button>

              {sqLogsOpen ? (
                <div className="border-t border-white/[0.08] p-4">
                  <div className="studio-scroll h-48 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#09090b] p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
                    {squeezeliteStatus.logs.length === 0 ? (
                      <p className="text-zinc-500">
                        No process log output captured yet. Start the local player to view stdout /
                        stderr output.
                      </p>
                    ) : (
                      squeezeliteStatus.logs.map((line, idx) => (
                        <div key={idx} className="whitespace-pre-wrap break-all py-0.5">
                          {line}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* TAB 3: WINDOWS & SHORTCUTS                                       */}
        {/* ================================================================ */}
        {activeTab === 'windows' ? (
          <div
            id={fieldId('panel-windows')}
            role="tabpanel"
            aria-labelledby={fieldId('tab-windows')}
            className="space-y-6"
          >
            {/* System Tray & Startup */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-3">
              <h2 className="mb-1 text-base font-bold text-white">System Tray &amp; Startup</h2>
              <ToggleRow
                id={fieldId('win-bg')}
                label="Run in Background"
                description="Closing the window minimizes Squeezelite-JR to the Windows system tray while music keeps playing."
                checked={settings.windows.runInBackground}
                onChange={(val) =>
                  void updateWindowSetting({ runInBackground: val }, 'Background mode updated')
                }
              />
              <ToggleRow
                id={fieldId('win-minimized')}
                label="Start Minimized to Tray"
                description="Launch quietly into the Windows notification tray without popping open the main window."
                checked={settings.windows.startMinimized}
                onChange={(val) =>
                  void updateWindowSetting({ startMinimized: val }, 'Start minimized updated')
                }
              />
              <ToggleRow
                id={fieldId('win-startup')}
                label="Launch on Windows Startup"
                description="Automatically start Squeezelite-JR when you sign in to Windows."
                checked={settings.windows.startWithWindows}
                onChange={(val) =>
                  void updateWindowSetting({ startWithWindows: val }, 'Windows startup updated')
                }
              />
            </section>

            {/* Hardware Keys & Sleep Prevention */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-bold text-white">Hardware Keys &amp; Power</h2>

              <div className="space-y-3">
                <ToggleRow
                  id={fieldId('win-media-keys')}
                  label="Global Media Keys (Play / Pause / Prev / Next / Stop)"
                  description="Capture keyboard multimedia keys globally even when Squeezelite-JR is minimized."
                  checked={settings.windows.globalMediaKeys}
                  onChange={(val) =>
                    void updateWindowSetting({ globalMediaKeys: val }, 'Global media keys updated')
                  }
                />
                <ToggleRow
                  id={fieldId('win-ctrl-vol')}
                  label="Ctrl + Volume Hotkeys"
                  description="Adjust active LMS player volume globally with Ctrl + Volume Up / Down / Mute."
                  checked={settings.windows.ctrlVolumeHotkeys}
                  onChange={(val) =>
                    void updateWindowSetting(
                      { ctrlVolumeHotkeys: val },
                      'Volume hotkey setting updated'
                    )
                  }
                />
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#18181c]/55 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <label
                    htmlFor={fieldId('win-sleep')}
                    className="block text-sm font-semibold text-zinc-100"
                  >
                    Prevent Monitor Sleep
                  </label>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Keep your display awake as a Now Playing dashboard.
                  </p>
                </div>
                <select
                  id={fieldId('win-sleep')}
                  value={settings.windows.preventMonitorSleep}
                  onChange={(e) =>
                    void updateWindowSetting(
                      { preventMonitorSleep: e.target.value as SleepPreventionMode },
                      'Monitor sleep policy updated'
                    )
                  }
                  className="rounded-lg border border-white/[0.1] bg-[#121215] px-3.5 py-2 text-xs font-semibold text-white focus:border-[#1db954] focus:outline-none"
                >
                  <option value="off">Off</option>
                  <option value="while-playing">Only While Playing</option>
                  <option value="always">Always</option>
                </select>
              </div>
            </section>

            {/* Notifications */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-3">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-white">Desktop Notifications</h2>
                <button
                  type="button"
                  disabled={sendingTestNotif}
                  onClick={() => void handleTestNotification()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-3.5 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12] disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                  Send Test Notification
                </button>
              </div>

              <ToggleRow
                id={fieldId('win-notif')}
                label="New Track Windows Notifications"
                description="Show a native Windows toast with album art when a new track starts playing."
                checked={settings.windows.trackNotifications}
                onChange={(val) =>
                  void updateWindowSetting({ trackNotifications: val }, 'Track notifications updated')
                }
              />
              <ToggleRow
                id={fieldId('win-notif-unfocused')}
                label="Only When Window Unfocused"
                description="Suppress notifications when Squeezelite-JR is already active in the foreground."
                checked={settings.windows.trackNotificationsOnlyWhenUnfocused}
                disabled={!settings.windows.trackNotifications}
                onChange={(val) =>
                  void updateWindowSetting(
                    { trackNotificationsOnlyWhenUnfocused: val },
                    'Notification focus rule updated'
                  )
                }
              />
            </section>

            {/* Display & Zoom */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <label
                    htmlFor={fieldId('win-zoom')}
                    className="block text-base font-bold text-white"
                  >
                    Display &amp; Interface Zoom
                  </label>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Scale the interface for HiDPI monitors or couch/TV viewing (50% – 200%).
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Zoom out 10%"
                    onClick={() => void setZoom(Math.max(0.5, Number(((currentZoomPct - 10) / 100).toFixed(2))))}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#18181c] text-zinc-200 hover:bg-[#242429]"
                  >
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void setZoom(1.0)}
                    className="rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-1.5 text-xs font-bold tabular-nums text-white hover:bg-[#242429]"
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in 10%"
                    onClick={() => void setZoom(Math.min(2.0, Number(((currentZoomPct + 10) / 100).toFixed(2))))}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#18181c] text-zinc-200 hover:bg-[#242429]"
                  >
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-4">
                <input
                  id={fieldId('win-zoom')}
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={currentZoomPct}
                  aria-valuetext={`${currentZoomPct}%`}
                  style={sliderStyle(currentZoomPct, 50, 200)}
                  onChange={(e) => void setZoom(Number(e.target.value) / 100)}
                  className="studio-slider"
                />
                <span className="w-12 shrink-0 text-right text-sm font-bold tabular-nums text-[#1ed760]">
                  {currentZoomPct}%
                </span>
              </div>
            </section>

            {/* Keyboard Shortcuts Reference Table */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6">
              <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-white">
                <Keyboard className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                Keyboard Shortcuts Reference
              </h2>
              <div
                tabIndex={0}
                role="region"
                aria-label="Keyboard shortcuts reference"
                className="overflow-x-auto rounded-xl border border-white/[0.08]"
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-white/[0.08] bg-[#18181c] text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th scope="col" className="w-44 px-4 py-2.5">
                        Shortcut
                      </th>
                      <th scope="col" className="px-4 py-2.5">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {KEYBOARD_SHORTCUTS.map((row) => (
                      <tr key={row.keys} className="hover:bg-[#18181c]/50">
                        <td className="px-4 py-2.5">
                          <kbd className="rounded-md border border-white/[0.15] bg-[#18181c] px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-100">
                            {row.keys}
                          </kbd>
                        </td>
                        <td className="px-4 py-2.5 text-zinc-300">{row.action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* TAB 4: WAKE-ON-LAN                                               */}
        {/* ================================================================ */}
        {activeTab === 'wol' ? (
          <div
            id={fieldId('panel-wol')}
            role="tabpanel"
            aria-labelledby={fieldId('tab-wol')}
            className="space-y-6"
          >
            <form
              onSubmit={(e) => void handleSaveWol(e)}
              className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-5"
            >
              <div>
                <h2 className="text-base font-bold text-white">Wake-on-LAN (Magic Packet)</h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Wake a sleeping NAS or Lyrion Music Server PC directly over your local network.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ToggleRow
                  id={fieldId('wol-enabled')}
                  label="Enable Wake-on-LAN"
                  description="Allow sending WoL magic packets to your LMS host."
                  checked={wolEnabled}
                  onChange={setWolEnabled}
                />
                <ToggleRow
                  id={fieldId('wol-autowake')}
                  label="Auto-Wake on Startup"
                  description="Automatically send a magic packet whenever Squeezelite-JR starts."
                  checked={wolAutoWake}
                  onChange={setWolAutoWake}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label
                    htmlFor={fieldId('wol-mac')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    LMS Server MAC Address
                  </label>
                  <input
                    id={fieldId('wol-mac')}
                    type="text"
                    value={wolMac}
                    onChange={(e) => setWolMac(e.target.value)}
                    placeholder="AA:BB:CC:DD:EE:FF"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 font-mono text-sm text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-5">
                  <label
                    htmlFor={fieldId('wol-broadcast')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Broadcast Address
                  </label>
                  <input
                    id={fieldId('wol-broadcast')}
                    type="text"
                    value={wolBroadcast}
                    onChange={(e) => setWolBroadcast(e.target.value)}
                    placeholder="255.255.255.255"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 font-mono text-sm text-white focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor={fieldId('wol-port')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    UDP Port
                  </label>
                  <input
                    id={fieldId('wol-port')}
                    type="number"
                    min={1}
                    max={65535}
                    value={wolPort}
                    onChange={(e) => setWolPort(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                  />
                </div>
              </div>

              {wolResult ? (
                <div
                  role="status"
                  className={`rounded-xl border px-4 py-3 text-xs ${
                    wolResult.ok
                      ? 'border-[#1db954]/35 bg-[#1db954]/10 text-[#1ed760]'
                      : 'border-red-500/35 bg-red-500/10 text-red-300'
                  }`}
                >
                  {wolResult.ok ? (
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          Magic packet broadcast to <code className="font-mono">{wolResult.macAddress}</code>
                        </p>
                        {wolResult.broadcastTargets.length > 0 ? (
                          <p className="mt-0.5 text-emerald-200/80">
                            Target broadcast IPs: {wolResult.broadcastTargets.join(', ')}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{wolResult.error || 'Failed to send Wake-on-LAN packet.'}</span>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={sendingWol}
                  onClick={() => void handleSendWol()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-5 py-2.5 text-xs font-bold text-black shadow-lg shadow-[#1db954]/20 transition hover:bg-[#1ed760] disabled:opacity-50"
                >
                  {sendingWol ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Zap className="h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  Send Wake-on-LAN Magic Packet
                </button>

                <button
                  type="submit"
                  disabled={savingWol}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12] disabled:opacity-50"
                >
                  {savingWol ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Save WoL Settings
                </button>
              </div>
            </form>
          </div>
        ) : null}

        {/* ================================================================ */}
        {/* TAB 5: DENON / MARANTZ AVR                                       */}
        {/* ================================================================ */}
        {activeTab === 'avr' ? (
          <div
            id={fieldId('panel-avr')}
            role="tabpanel"
            aria-labelledby={fieldId('tab-avr')}
            className="space-y-6"
          >
            <form
              onSubmit={(e) => void handleSaveAndConnectAvr(e)}
              className="rounded-2xl border border-white/[0.08] bg-[#121215] p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Denon / Marantz AVR Network Control
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Direct TCP/Telnet AVR integration for hardware volume, power, input switching,
                    and sound modes.
                  </p>
                </div>

                {/* Live AVR Status Pill */}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                    avrState.connected
                      ? 'border-[#1db954]/35 bg-[#1db954]/15 text-[#1ed760]'
                      : 'border-white/[0.1] bg-white/[0.05] text-zinc-400'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      avrState.connected ? 'bg-[#1ed760]' : 'bg-zinc-500'
                    }`}
                    aria-hidden="true"
                  />
                  {avrState.connected
                    ? `Connected · ${avrState.power} · ${avrState.volumeDb.toFixed(1)} dB`
                    : 'AVR Disconnected'}
                </span>
              </div>

              <ToggleRow
                id={fieldId('avr-enabled')}
                label="Enable AVR Network Control"
                description="Connect to your Denon or Marantz AV receiver over TCP Telnet (port 23)."
                checked={avrEnabled}
                onChange={setAvrEnabled}
              />

              {/* LAN SSDP Auto-Discovery */}
              <div className="rounded-xl border border-white/[0.08] bg-[#18181c]/55 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Auto-Discover Receivers on LAN (SSDP)
                    </h3>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Scan your local network for Denon and Marantz AVRs and auto-fill IP &amp; brand.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={discoveringAvrs}
                    onClick={() => void handleDiscoverAvrs()}
                    className="inline-flex items-center gap-2 rounded-full border border-[#1db954]/40 bg-[#1db954]/15 px-3.5 py-1.5 text-xs font-semibold text-[#1ed760] transition hover:bg-[#1db954]/25 disabled:opacity-60 cursor-pointer"
                  >
                    {discoveringAvrs ? (
                      <Radar className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {discoveringAvrs ? 'Scanning LAN…' : 'Discover AVRs on LAN'}
                  </button>
                </div>

                {discoveredAvrs.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {discoveredAvrs.map((avr) => (
                      <div
                        key={avr.host}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#121215] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-white">{avr.name}</p>
                          <p className="truncate font-mono text-[11px] text-zinc-400">
                            {avr.host} · {avr.model}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setAvrEnabled(true);
                            setAvrBrand(avr.brand);
                            setAvrHost(avr.host);
                            setAvrPort('23');
                            pushToast({
                              tone: 'info',
                              title: `Selected ${avr.name}`,
                              detail: 'Click "Save & Connect AVR" to connect.',
                            });
                          }}
                          className="shrink-0 rounded-full bg-[#1db954] px-3 py-1 text-[11px] font-bold text-black hover:bg-[#1ed760] cursor-pointer"
                        >
                          Use
                        </button>
                      </div>
                    ))}
                  </div>
                ) : avrDiscoveryRan ? (
                  <p className="text-xs text-zinc-500">
                    No Denon or Marantz AVRs responded to SSDP broadcast. You can still enter the static IP address manually below.
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label
                    htmlFor={fieldId('avr-brand')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Receiver Brand
                  </label>
                  <select
                    id={fieldId('avr-brand')}
                    value={avrBrand}
                    onChange={(e) => setAvrBrand(e.target.value as 'denon' | 'marantz')}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm text-white focus:border-[#1db954] focus:outline-none"
                  >
                    <option value="denon">Denon</option>
                    <option value="marantz">Marantz</option>
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <label
                    htmlFor={fieldId('avr-host')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    AVR IP Address / Hostname
                  </label>
                  <input
                    id={fieldId('avr-host')}
                    type="text"
                    value={avrHost}
                    onChange={(e) => setAvrHost(e.target.value)}
                    placeholder="192.168.1.50"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor={fieldId('avr-port')}
                    className="mb-1.5 block text-xs font-semibold text-zinc-300"
                  >
                    Telnet Port
                  </label>
                  <input
                    id={fieldId('avr-port')}
                    type="number"
                    min={1}
                    max={65535}
                    value={avrPort}
                    onChange={(e) => setAvrPort(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181c] px-3.5 py-2 text-sm tabular-nums text-white focus:border-[#1db954] focus:outline-none"
                  />
                </div>
              </div>

              {/* Max Safety Volume Slider */}
              <div className="rounded-xl border border-white/[0.06] bg-[#18181c]/55 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={fieldId('avr-max-vol')}
                    className="text-sm font-semibold text-zinc-100"
                  >
                    Max Safety Volume Limit
                  </label>
                  <span className="rounded-full border border-[#1db954]/30 bg-[#1db954]/10 px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#1ed760]">
                    {avrMaxVolume} / 98 ({Number(avrMaxDb) > 0 ? `+${avrMaxDb}` : avrMaxDb} dB)
                  </span>
                </div>
                <input
                  id={fieldId('avr-max-vol')}
                  type="range"
                  min={0}
                  max={98}
                  step={1}
                  value={avrMaxVolume}
                  aria-valuetext={`${avrMaxVolume} (${avrMaxDb} dB)`}
                  style={sliderStyle(avrMaxVolume, 0, 98)}
                  onChange={(e) => setAvrMaxVolume(Number(e.target.value))}
                  className="studio-slider"
                />
                <p className="text-[11px] text-zinc-500">
                  Protects speakers from accidental volume spikes (Denon reference 80 = 0.0 dB).
                </p>
              </div>

              {/* Auto-Power On & Switch Input */}
              <div className="space-y-3">
                <ToggleRow
                  id={fieldId('avr-auto-power')}
                  label="Auto-Power On &amp; Switch Input when Playing"
                  description="Wake the AVR from Standby and select your listening input automatically when LMS playback starts."
                  checked={avrAutoPower}
                  onChange={setAvrAutoPower}
                />

                <ToggleRow
                  id={fieldId('avr-route-ctrl-vol')}
                  label="Route Ctrl + Volume Hotkeys to AVR"
                  description="When the AVR is connected, Ctrl + Media Volume Up/Down/Mute adjusts hardware receiver volume instead of LMS software volume."
                  checked={avrRouteCtrlVol}
                  onChange={setAvrRouteCtrlVol}
                />

                <div className="flex flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#18181c]/55 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <label
                      htmlFor={fieldId('avr-auto-input')}
                      className="block text-sm font-semibold text-zinc-100"
                    >
                      Input Source on Play
                    </label>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      AVR input channel activated when auto-switching on playback.
                    </p>
                  </div>
                  <select
                    id={fieldId('avr-auto-input')}
                    value={avrAutoInput}
                    onChange={(e) => setAvrAutoInput(e.target.value)}
                    className="rounded-lg border border-white/[0.1] bg-[#121215] px-3.5 py-2 text-xs font-semibold text-white focus:border-[#1db954] focus:outline-none"
                  >
                    <option value="">Do not change input</option>
                    {DENON_INPUT_SOURCES.map((src) => (
                      <option key={src.code} value={src.code}>
                        {src.label} ({src.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {avrState.lastError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-200"
                >
                  <strong>AVR status note:</strong> {avrState.lastError}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={savingAvr}
                  className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-5 py-2.5 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-50"
                >
                  {savingAvr ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Save &amp; Connect AVR
                </button>

                <button
                  type="button"
                  onClick={() => setAvrDrawerOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12]"
                >
                  <Radio className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                  Open AVR Control Panel
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default SettingsView;
