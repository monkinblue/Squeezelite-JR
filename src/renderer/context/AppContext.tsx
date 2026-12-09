import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DEFAULT_APP_SETTINGS,
  type AlbumQueryOptions,
  type AppSettings,
  type AvrState,
  type DeepPartial,
  type DiscoveredServer,
  type LmsAlbum,
  type LmsArtist,
  type LmsConfig,
  type LmsConnectionState,
  type LmsFavorite,
  type LmsGenre,
  type LmsPlayer,
  type LmsPlayerStatus,
  type LmsPlaylist,
  type LmsSearchResults,
  type LmsTrack,
  type PagedResult,
  type PlaybackAction,
  type QueueCommand,
  type SqueezeliteStatus,
  type TelnetEventMessage,
  type UiView,
  type WebviewSkin,
  type WindowState,
} from '@shared/types';
import type { AppContextValue, ToastMessage } from './appContextTypes';
import {
  createInitialDemoAvrState,
  createInitialDemoConnection,
  createInitialDemoPlayerStatuses,
  createInitialDemoSqueezeliteStatus,
  DEMO_ALBUMS,
  DEMO_ARTISTS,
  DEMO_FAVORITE_ALBUM_MAP,
  DEMO_FAVORITES,
  DEMO_GENRES,
  DEMO_TRACKS,
  INITIAL_DEMO_PLAYERS,
  INITIAL_DEMO_PLAYLISTS,
  type DemoPlaylistRecord,
} from '../data/demoData';
import { useAmbientColor } from '../hooks/useAmbientColor';

const MAX_TELNET_LOGS = 100;
const TOAST_TTL_MS = 4000;
const MAX_TOASTS = 5;

const INITIAL_LIVE_CONNECTION: LmsConnectionState = {
  status: 'disconnected',
  host: '',
  httpPort: 9000,
  cliPort: 9090,
  useHttps: false,
  serverName: '',
  serverVersion: '',
  serverUuid: '',
  telnetConnected: false,
  error: null,
  lastUpdated: 0,
  libraryStats: null,
};

const INITIAL_LIVE_SQUEEZELITE: SqueezeliteStatus = {
  state: 'stopped',
  pid: null,
  binaryPath: '',
  binaryExists: false,
  commandLine: [],
  startedAt: null,
  restartCount: 0,
  lastError: null,
  logs: [],
};

const INITIAL_LIVE_AVR: AvrState = {
  connected: false,
  host: '',
  port: 23,
  brand: 'denon',
  power: 'UNKNOWN',
  mainZonePower: 'UNKNOWN',
  volume: 40,
  volumeDb: -40,
  maxVolume: 75,
  muted: false,
  inputSource: '',
  soundMode: '',
  lastError: null,
  lastUpdated: 0,
};

const INITIAL_WINDOW_STATE: WindowState = {
  isMaximized: false,
  isFullScreen: false,
  zoomFactor: 1.0,
};

function mergeSettings(base: AppSettings, patch: DeepPartial<AppSettings>): AppSettings {
  return {
    lms: { ...base.lms, ...(patch.lms ?? {}) },
    squeezelite: { ...base.squeezelite, ...(patch.squeezelite ?? {}) },
    avr: { ...base.avr, ...(patch.avr ?? {}) },
    wol: { ...base.wol, ...(patch.wol ?? {}) },
    windows: { ...base.windows, ...(patch.windows ?? {}) },
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function reindexQueue(tracks: LmsTrack[]): LmsTrack[] {
  return tracks.map((track, idx) => ({ ...track, playlistIndex: idx }));
}

function formatError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isElectron = typeof window !== 'undefined' && Boolean(window.squeezeliteJr);

  // Core Settings & Window
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [windowState, setWindowState] = useState<WindowState>(INITIAL_WINDOW_STATE);

  // Live Electron state
  const [liveConnection, setLiveConnection] =
    useState<LmsConnectionState>(INITIAL_LIVE_CONNECTION);
  const [livePlayers, setLivePlayers] = useState<LmsPlayer[]>([]);
  const [liveActivePlayerId, setLiveActivePlayerId] = useState<string | null>(null);
  const [livePlayerStatus, setLivePlayerStatus] = useState<LmsPlayerStatus | null>(null);
  const [liveSqueezeliteStatus, setLiveSqueezeliteStatus] =
    useState<SqueezeliteStatus>(INITIAL_LIVE_SQUEEZELITE);
  const [liveAvrState, setLiveAvrState] = useState<AvrState>(INITIAL_LIVE_AVR);

  // Offline / Browser Preview Demo state
  const [demoMode, setDemoModeState] = useState<boolean>(() => !isElectron);
  const [demoConnection, setDemoConnection] = useState<LmsConnectionState>(
    createInitialDemoConnection,
  );
  const [demoPlayers, setDemoPlayers] = useState<LmsPlayer[]>(INITIAL_DEMO_PLAYERS);
  const [demoActivePlayerId, setDemoActivePlayerId] = useState<string>(
    INITIAL_DEMO_PLAYERS[0].id,
  );
  const [demoStatuses, setDemoStatuses] = useState<Record<string, LmsPlayerStatus>>(
    createInitialDemoPlayerStatuses,
  );
  const [demoPlaylists, setDemoPlaylists] = useState<DemoPlaylistRecord[]>(
    INITIAL_DEMO_PLAYLISTS,
  );
  const [demoSqueezeliteStatus] = useState<SqueezeliteStatus>(
    createInitialDemoSqueezeliteStatus,
  );
  const [demoAvrState, setDemoAvrState] = useState<AvrState>(createInitialDemoAvrState);

  // Discovery & Telnet logs
  const [discoveredServers, setDiscoveredServers] = useState<DiscoveredServer[]>([]);
  const [isDiscovering, setIsDiscovering] = useState<boolean>(false);
  const [telnetLogs, setTelnetLogs] = useState<TelnetEventMessage[]>([]);

  // UI state
  const [activeView, setActiveView] = useState<UiView>('library');
  const [webviewSkin, setWebviewSkinState] = useState<WebviewSkin>('material');
  const [webviewReloadToken, setWebviewReloadToken] = useState<number>(0);
  const [avrDrawerOpen, setAvrDrawerOpen] = useState<boolean>(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState<boolean>(false);
  const [selectedAlbum, setSelectedAlbum] = useState<LmsAlbum | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const toastSeqRef = useRef<number>(0);

  // Derived active domain state (seamlessly switches between Live & Demo)
  const connection = demoMode ? demoConnection : liveConnection;
  const players = demoMode ? demoPlayers : livePlayers;
  const activePlayerId = demoMode
    ? demoActivePlayerId
    : (liveActivePlayerId ?? settings.lms.activePlayerId ?? livePlayers[0]?.id ?? null);

  const activePlayer = useMemo<LmsPlayer | null>(() => {
    if (!players.length) return null;
    if (activePlayerId) {
      const match = players.find((p) => p.id === activePlayerId);
      if (match) return match;
    }
    return players[0] ?? null;
  }, [players, activePlayerId]);

  const playerStatus = useMemo<LmsPlayerStatus | null>(() => {
    if (demoMode) {
      const id = activePlayer?.id ?? demoActivePlayerId;
      return demoStatuses[id] ?? Object.values(demoStatuses)[0] ?? null;
    }
    return livePlayerStatus;
  }, [demoMode, activePlayer?.id, demoActivePlayerId, demoStatuses, livePlayerStatus]);

  const squeezeliteStatus = demoMode ? demoSqueezeliteStatus : liveSqueezeliteStatus;
  const avrState = demoMode ? demoAvrState : liveAvrState;

  // Dynamic Ambient Glow synchronized to currently playing track artwork
  useAmbientColor(
    playerStatus?.currentTrack?.artworkUrl,
    playerStatus?.currentTrack?.album || playerStatus?.currentTrack?.title,
  );

  // --------------------------------------------------------------------------
  // Toasts (4s auto-dismiss)
  // --------------------------------------------------------------------------

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      toastSeqRef.current += 1;
      const id = `toast-${Date.now()}-${toastSeqRef.current}`;
      setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), { ...toast, id }]);
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, TOAST_TTL_MS);
      toastTimersRef.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const setDemoMode = useCallback(
    (enabled: boolean) => {
      setDemoModeState(enabled);
      pushToast({
        tone: 'info',
        title: enabled ? 'Demo Mode enabled' : 'Demo Mode disabled',
        detail: enabled
          ? 'Using built-in hi-res studio catalog & simulated Denon AVR'
          : 'Switched back to live Lyrion Music Server connection',
      });
    },
    [pushToast],
  );

  // --------------------------------------------------------------------------
  // Electron IPC Subscriptions & Initial Hydration
  // --------------------------------------------------------------------------

  useEffect(() => {
    const api = window.squeezeliteJr;
    if (!api) return;

    const unsubs = [
      api.settings.onChanged((next) => {
        setSettings(next);
        setWebviewSkinState(next.lms.webviewSkin);
        if (next.lms.activePlayerId) {
          setLiveActivePlayerId(next.lms.activePlayerId);
        }
      }),
      api.lms.onConnectionChanged((state) => {
        setLiveConnection(state);
      }),
      api.lms.onPlayersChanged((list) => {
        setLivePlayers(list);
        setLiveActivePlayerId((prev) => {
          if (prev && list.some((p) => p.id === prev)) return prev;
          const local = list.find((p) => p.isLocal);
          return local?.id ?? list[0]?.id ?? null;
        });
      }),
      api.lms.onStatusChanged((status) => {
        setLivePlayerStatus(status);
        if (status?.playerId) {
          setLiveActivePlayerId(status.playerId);
        }
      }),
      api.lms.onTelnetLog((entry) => {
        setTelnetLogs((prev) => {
          const next = [...prev, entry];
          return next.length > MAX_TELNET_LOGS ? next.slice(-MAX_TELNET_LOGS) : next;
        });
      }),
      api.squeezelite.onStatusChanged((status) => {
        setLiveSqueezeliteStatus(status);
      }),
      api.avr.onStateChanged((state) => {
        setLiveAvrState(state);
      }),
      api.window.onStateChanged((state) => {
        setWindowState(state);
      }),
    ];

    let cancelled = false;

    async function hydrate(): Promise<void> {
      const [
        settingsRes,
        connRes,
        playersRes,
        statusRes,
        slRes,
        avrRes,
        winRes,
      ] = await Promise.allSettled([
        api!.settings.get(),
        api!.lms.getConnectionState(),
        api!.lms.getPlayers(),
        api!.lms.getPlayerStatus(),
        api!.squeezelite.getStatus(),
        api!.avr.getState(),
        api!.window.getState(),
      ]);

      if (cancelled) return;

      if (settingsRes.status === 'fulfilled') {
        setSettings(settingsRes.value);
        setWebviewSkinState(settingsRes.value.lms.webviewSkin);
        if (settingsRes.value.lms.activePlayerId) {
          setLiveActivePlayerId(settingsRes.value.lms.activePlayerId);
        }
      }
      if (connRes.status === 'fulfilled') {
        setLiveConnection(connRes.value);
      }
      if (playersRes.status === 'fulfilled') {
        setLivePlayers(playersRes.value);
        setLiveActivePlayerId((prev) => {
          if (prev && playersRes.value.some((p) => p.id === prev)) return prev;
          const local = playersRes.value.find((p) => p.isLocal);
          return local?.id ?? playersRes.value[0]?.id ?? null;
        });
      }
      if (statusRes.status === 'fulfilled') {
        setLivePlayerStatus(statusRes.value);
      }
      if (slRes.status === 'fulfilled') {
        setLiveSqueezeliteStatus(slRes.value);
      }
      if (avrRes.status === 'fulfilled') {
        setLiveAvrState(avrRes.value);
      }
      if (winRes.status === 'fulfilled') {
        setWindowState(winRes.value);
      }
    }

    void hydrate();

    return () => {
      cancelled = true;
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, []);

  // --------------------------------------------------------------------------
  // Demo State Helpers
  // --------------------------------------------------------------------------

  const resolveDemoPlayerId = useCallback(
    (playerId?: string): string => {
      return playerId ?? demoActivePlayerId ?? demoPlayers[0]?.id ?? 'aa:bb:cc:11:22:01';
    },
    [demoActivePlayerId, demoPlayers],
  );

  const applyDemoQueueTracks = useCallback(
    (tracks: LmsTrack[], cmd: QueueCommand = 'load', label?: string) => {
      if (!tracks.length) return;
      const targetId = resolveDemoPlayerId();
      const now = Date.now();

      setDemoStatuses((prev) => {
        const cur = prev[targetId];
        if (!cur) return prev;

        let nextQueue: LmsTrack[];
        let nextIndex = cur.playlistCurIndex;
        let nextMode = cur.mode;
        let nextTime = cur.time;

        if (cmd === 'load' || cur.queue.length === 0) {
          nextQueue = reindexQueue(tracks);
          nextIndex = 0;
          nextMode = 'play';
          nextTime = 0;
        } else if (cmd === 'insert') {
          const insertAt = Math.min(cur.queue.length, Math.max(0, cur.playlistCurIndex + 1));
          const merged = [
            ...cur.queue.slice(0, insertAt),
            ...tracks,
            ...cur.queue.slice(insertAt),
          ];
          nextQueue = reindexQueue(merged);
        } else {
          nextQueue = reindexQueue([...cur.queue, ...tracks]);
        }

        const currentTrack = nextQueue[nextIndex] ?? null;

        return {
          ...prev,
          [targetId]: {
            ...cur,
            power: true,
            mode: nextMode,
            time: nextTime,
            duration: currentTrack?.duration ?? 0,
            playlistTracks: nextQueue.length,
            playlistCurIndex: nextIndex,
            currentTrack,
            queue: nextQueue,
            updatedAt: now,
          },
        };
      });

      if (cmd === 'load') {
        setDemoPlayers((prev) =>
          prev.map((p) =>
            p.id === targetId ? { ...p, power: true, isPlaying: true, mode: 'play' } : p,
          ),
        );

        if (settings.avr.autoPowerOnPlay) {
          setDemoAvrState((prev) => ({
            ...prev,
            power: 'ON',
            mainZonePower: 'ON',
            inputSource: settings.avr.autoInputOnPlay || prev.inputSource,
            lastUpdated: now,
          }));
        }
      }

      if (label) {
        const verb =
          cmd === 'load' ? 'Playing' : cmd === 'insert' ? 'Queued next' : 'Added to queue';
        pushToast({ tone: 'success', title: verb, detail: label });
      }
    },
    [resolveDemoPlayerId, settings.avr.autoPowerOnPlay, settings.avr.autoInputOnPlay, pushToast],
  );

  // --------------------------------------------------------------------------
  // Playback Actions
  // --------------------------------------------------------------------------

  const playbackControl = useCallback(
    async (action: PlaybackAction, playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        const now = Date.now();
        let nextModeForPlayer: LmsPlayer['mode'] = 'stop';

        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;

          const queue = cur.queue;
          let mode = cur.mode;
          let idx = cur.playlistCurIndex;
          let time = cur.time;
          let power = cur.power;

          if (action === 'play') {
            mode = queue.length > 0 ? 'play' : 'stop';
            power = true;
          } else if (action === 'pause') {
            mode = 'pause';
          } else if (action === 'toggle') {
            if (cur.mode === 'play') {
              mode = 'pause';
            } else {
              mode = queue.length > 0 ? 'play' : 'stop';
              power = true;
            }
          } else if (action === 'stop') {
            mode = 'stop';
            time = 0;
          } else if (action === 'next' && queue.length > 0) {
            if (cur.shuffle > 0 && queue.length > 1) {
              let randIdx = Math.floor(Math.random() * queue.length);
              if (randIdx === idx) randIdx = (idx + 1) % queue.length;
              idx = randIdx;
            } else if (idx + 1 < queue.length) {
              idx += 1;
            } else if (cur.repeat === 2) {
              idx = 0;
            } else {
              mode = 'stop';
            }
            time = 0;
            if (mode !== 'stop') {
              mode = 'play';
              power = true;
            }
          } else if (action === 'prev' && queue.length > 0) {
            if (time > 4) {
              time = 0;
            } else if (idx > 0) {
              idx -= 1;
              time = 0;
            } else if (cur.repeat === 2) {
              idx = queue.length - 1;
              time = 0;
            } else {
              time = 0;
            }
            mode = 'play';
            power = true;
          }

          nextModeForPlayer = mode;
          const currentTrack = queue[idx] ?? null;

          return {
            ...prev,
            [targetId]: {
              ...cur,
              power,
              mode,
              time,
              duration: currentTrack?.duration ?? 0,
              playlistCurIndex: idx,
              currentTrack,
              updatedAt: now,
            },
          };
        });

        setDemoPlayers((prev) =>
          prev.map((p) =>
            p.id === targetId
              ? {
                  ...p,
                  power: nextModeForPlayer === 'play' ? true : p.power,
                  isPlaying: nextModeForPlayer === 'play',
                  mode: nextModeForPlayer,
                }
              : p,
          ),
        );
        return;
      }

      try {
        await window.squeezeliteJr?.lms.playbackControl(action, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Playback command failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  // --------------------------------------------------------------------------
  // Smooth 1-Second Elapsed Time Interpolation
  // --------------------------------------------------------------------------

  const [interpolatedTime, setInterpolatedTime] = useState<number>(
    () => playerStatus?.time ?? 0,
  );

  const statusTime = playerStatus?.time ?? 0;
  const statusUpdatedAt = playerStatus?.updatedAt ?? 0;
  const statusMode = playerStatus?.mode ?? 'stop';
  const statusDuration = playerStatus?.duration ?? 0;
  const statusTrackId = playerStatus?.currentTrack?.id ?? '';
  const statusRepeat = playerStatus?.repeat ?? 0;

  useEffect(() => {
    setInterpolatedTime(statusTime);
  }, [statusTime, statusUpdatedAt, statusTrackId, activePlayer?.id]);

  useEffect(() => {
    if (statusMode !== 'play' || statusDuration <= 0) {
      return;
    }

    const anchorMs = Date.now();
    const baseTime = statusTime;

    const timer = setInterval(() => {
      const elapsedSec = (Date.now() - anchorMs) / 1000;
      const next = Math.min(statusDuration, baseTime + elapsedSec);
      setInterpolatedTime(next);

      if (demoMode && next >= statusDuration) {
        if (statusRepeat === 1) {
          const targetId = resolveDemoPlayerId();
          setDemoStatuses((prev) => {
            const cur = prev[targetId];
            if (!cur) return prev;
            return { ...prev, [targetId]: { ...cur, time: 0, updatedAt: Date.now() } };
          });
        } else {
          void playbackControl('next');
        }
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [
    statusMode,
    statusDuration,
    statusTime,
    statusUpdatedAt,
    statusTrackId,
    statusRepeat,
    demoMode,
    resolveDemoPlayerId,
    playbackControl,
  ]);

  // --------------------------------------------------------------------------
  // Settings, Discovery & Connection Actions
  // --------------------------------------------------------------------------

  const updateSettings = useCallback(
    async (patch: DeepPartial<AppSettings>): Promise<AppSettings> => {
      if (window.squeezeliteJr) {
        try {
          const updated = await window.squeezeliteJr.settings.update(patch);
          setSettings(updated);
          setWebviewSkinState(updated.lms.webviewSkin);
          if (patch.avr) {
            setDemoAvrState((prev) => ({
              ...prev,
              brand: updated.avr.brand,
              maxVolume: updated.avr.maxVolume,
              volume: Math.min(prev.volume, updated.avr.maxVolume),
              volumeDb: Math.min(prev.volume, updated.avr.maxVolume) - 80,
            }));
          }
          return updated;
        } catch (err) {
          pushToast({ tone: 'error', title: 'Failed to save settings', detail: formatError(err) });
          return settings;
        }
      }

      const merged = mergeSettings(settings, patch);
      setSettings(merged);
      setWebviewSkinState(merged.lms.webviewSkin);
      if (patch.avr) {
        setDemoAvrState((prev) => {
          const clampedVol = Math.min(prev.volume, merged.avr.maxVolume);
          return {
            ...prev,
            brand: merged.avr.brand,
            maxVolume: merged.avr.maxVolume,
            volume: clampedVol,
            volumeDb: clampedVol - 80,
          };
        });
      }
      return merged;
    },
    [settings, pushToast],
  );

  const resetSettings = useCallback(async (): Promise<AppSettings> => {
    if (window.squeezeliteJr) {
      try {
        const next = await window.squeezeliteJr.settings.reset();
        setSettings(next);
        setWebviewSkinState(next.lms.webviewSkin);
        pushToast({ tone: 'info', title: 'Settings restored to defaults' });
        return next;
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to reset settings', detail: formatError(err) });
        return settings;
      }
    }
    setSettings(DEFAULT_APP_SETTINGS);
    setWebviewSkinState(DEFAULT_APP_SETTINGS.lms.webviewSkin);
    pushToast({ tone: 'info', title: 'Settings restored to defaults' });
    return DEFAULT_APP_SETTINGS;
  }, [settings, pushToast]);

  const setWebviewSkin = useCallback(
    (skin: WebviewSkin) => {
      setWebviewSkinState(skin);
      void updateSettings({ lms: { webviewSkin: skin } });
    },
    [updateSettings],
  );

  const discoverServers = useCallback(async (): Promise<DiscoveredServer[]> => {
    setIsDiscovering(true);
    try {
      if (window.squeezeliteJr) {
        const found = await window.squeezeliteJr.lms.discover();
        setDiscoveredServers(found);
        pushToast({
          tone: found.length > 0 ? 'success' : 'info',
          title:
            found.length > 0
              ? `Discovered ${found.length} Lyrion server${found.length === 1 ? '' : 's'}`
              : 'No Lyrion servers found on LAN',
        });
        return found;
      }
      const demoFound: DiscoveredServer[] = [
        {
          ip: '192.168.1.10',
          name: 'Lyrion Studio Server (Demo)',
          httpPort: 9000,
          cliPort: 9090,
          version: '9.0.2',
          uuid: 'demo-lms-studio-9000',
          discoveredAt: Date.now(),
        },
      ];
      setDiscoveredServers(demoFound);
      pushToast({ tone: 'success', title: 'Discovered 1 demo server' });
      return demoFound;
    } catch (err) {
      pushToast({ tone: 'error', title: 'Discovery failed', detail: formatError(err) });
      return [];
    } finally {
      setIsDiscovering(false);
    }
  }, [pushToast]);

  const connectLms = useCallback(
    async (config?: Partial<LmsConfig>): Promise<LmsConnectionState> => {
      if (window.squeezeliteJr) {
        try {
          const state = await window.squeezeliteJr.lms.connect(config);
          setLiveConnection(state);
          if (state.status === 'connected') {
            setDemoModeState(false);
            pushToast({
              tone: 'success',
              title: `Connected to ${state.serverName || state.host}`,
            });
          } else if (state.error) {
            pushToast({ tone: 'error', title: 'LMS connection failed', detail: state.error });
          }
          return state;
        } catch (err) {
          pushToast({ tone: 'error', title: 'LMS connection failed', detail: formatError(err) });
          return liveConnection;
        }
      }

      const nextDemo: LmsConnectionState = {
        ...demoConnection,
        host: config?.host || demoConnection.host,
        httpPort: config?.httpPort ?? demoConnection.httpPort,
        cliPort: config?.cliPort ?? demoConnection.cliPort,
        status: 'connected',
        lastUpdated: Date.now(),
      };
      setDemoConnection(nextDemo);
      pushToast({ tone: 'success', title: `Connected to ${nextDemo.serverName}` });
      return nextDemo;
    },
    [liveConnection, demoConnection, pushToast],
  );

  const disconnectLms = useCallback(async (): Promise<void> => {
    if (window.squeezeliteJr) {
      try {
        await window.squeezeliteJr.lms.disconnect();
        pushToast({ tone: 'info', title: 'Disconnected from LMS' });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Disconnect failed', detail: formatError(err) });
      }
      return;
    }
    setDemoConnection((prev) => ({
      ...prev,
      status: 'disconnected',
      telnetConnected: false,
      lastUpdated: Date.now(),
    }));
  }, [pushToast]);

  // --------------------------------------------------------------------------
  // Player Selection, Seek, Volume, Power, Shuffle/Repeat, Sync, Rename
  // --------------------------------------------------------------------------

  const selectPlayer = useCallback(
    async (playerId: string): Promise<void> => {
      if (demoMode) {
        setDemoActivePlayerId(playerId);
        const found = demoPlayers.find((p) => p.id === playerId);
        if (found) {
          pushToast({ tone: 'info', title: `Active player: ${found.name}` });
        }
        return;
      }

      try {
        setLiveActivePlayerId(playerId);
        const status = await window.squeezeliteJr?.lms.setActivePlayer(playerId);
        if (status) {
          setLivePlayerStatus(status);
        }
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to select player', detail: formatError(err) });
      }
    },
    [demoMode, demoPlayers, pushToast],
  );

  const seek = useCallback(
    async (seconds: number, playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          const clamped = clamp(seconds, 0, Math.max(0, cur.duration));
          return {
            ...prev,
            [targetId]: { ...cur, time: clamped, updatedAt: Date.now() },
          };
        });
        setInterpolatedTime(Math.max(0, seconds));
        return;
      }

      try {
        setInterpolatedTime(Math.max(0, seconds));
        await window.squeezeliteJr?.lms.seek(seconds, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Seek failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const setVolume = useCallback(
    async (volume: number, playerId?: string): Promise<void> => {
      const clamped = Math.round(clamp(volume, 0, 100));
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoPlayers((prev) =>
          prev.map((p) =>
            p.id === targetId ? { ...p, volume: clamped, muted: clamped === 0 ? p.muted : false } : p,
          ),
        );
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          return {
            ...prev,
            [targetId]: {
              ...cur,
              volume: clamped,
              muted: clamped === 0 ? cur.muted : false,
              updatedAt: Date.now(),
            },
          };
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.setVolume(clamped, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Volume update failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const adjustVolume = useCallback(
    async (delta: number, playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        const currentVol = demoPlayers.find((p) => p.id === targetId)?.volume ?? 50;
        await setVolume(currentVol + delta, targetId);
        return;
      }

      try {
        await window.squeezeliteJr?.lms.adjustVolume(delta, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Volume adjust failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, demoPlayers, setVolume, activePlayerId, pushToast],
  );

  const setMute = useCallback(
    async (muted: boolean | 'toggle', playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoPlayers((prev) =>
          prev.map((p) => {
            if (p.id !== targetId) return p;
            const nextMuted = muted === 'toggle' ? !p.muted : muted;
            return { ...p, muted: nextMuted };
          }),
        );
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          const nextMuted = muted === 'toggle' ? !cur.muted : muted;
          return {
            ...prev,
            [targetId]: { ...cur, muted: nextMuted, updatedAt: Date.now() },
          };
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.setMute(muted, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Mute toggle failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const setPower = useCallback(
    async (power: boolean, playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoPlayers((prev) =>
          prev.map((p) =>
            p.id === targetId
              ? {
                  ...p,
                  power,
                  isPlaying: power ? p.isPlaying : false,
                  mode: power ? p.mode : 'pause',
                }
              : p,
          ),
        );
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          return {
            ...prev,
            [targetId]: {
              ...cur,
              power,
              mode: power ? cur.mode : 'pause',
              updatedAt: Date.now(),
            },
          };
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.setPower(power, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Power command failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const setShuffle = useCallback(
    async (mode: 0 | 1 | 2, playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          return { ...prev, [targetId]: { ...cur, shuffle: mode, updatedAt: Date.now() } };
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.setShuffle(mode, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Shuffle toggle failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const setRepeat = useCallback(
    async (mode: 0 | 1 | 2, playerId?: string): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          return { ...prev, [targetId]: { ...cur, repeat: mode, updatedAt: Date.now() } };
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.setRepeat(mode, playerId ?? activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Repeat toggle failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const syncPlayers = useCallback(
    async (masterId: string, targetId: string): Promise<void> => {
      if (masterId === targetId) return;
      if (demoMode) {
        setDemoPlayers((prev) =>
          prev.map((p) => {
            if (p.id === masterId) {
              const slaves = p.syncSlaves.includes(targetId)
                ? p.syncSlaves
                : [...p.syncSlaves, targetId];
              return { ...p, syncSlaves: slaves };
            }
            if (p.id === targetId) {
              return { ...p, syncMaster: masterId, syncSlaves: [] };
            }
            return {
              ...p,
              syncSlaves: p.syncSlaves.filter((id) => id !== targetId),
            };
          }),
        );
        setDemoStatuses((prev) => {
          const master = prev[masterId];
          const target = prev[targetId];
          if (!master || !target) return prev;
          const group = Array.from(new Set([...master.syncedWith, masterId, targetId]));
          return {
            ...prev,
            [masterId]: { ...master, syncedWith: group.filter((id) => id !== masterId) },
            [targetId]: {
              ...target,
              currentTrack: master.currentTrack,
              queue: master.queue,
              playlistCurIndex: master.playlistCurIndex,
              playlistTracks: master.playlistTracks,
              mode: master.mode,
              time: master.time,
              duration: master.duration,
              syncedWith: group.filter((id) => id !== targetId),
              updatedAt: Date.now(),
            },
          };
        });
        pushToast({ tone: 'success', title: 'Players synchronized' });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.syncPlayers(masterId, targetId);
        pushToast({ tone: 'success', title: 'Players synchronized' });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Sync failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const unsyncPlayer = useCallback(
    async (playerId: string): Promise<void> => {
      if (demoMode) {
        setDemoPlayers((prev) =>
          prev.map((p) => {
            if (p.id === playerId) {
              return { ...p, syncMaster: null, syncSlaves: [] };
            }
            return {
              ...p,
              syncMaster: p.syncMaster === playerId ? null : p.syncMaster,
              syncSlaves: p.syncSlaves.filter((id) => id !== playerId),
            };
          }),
        );
        setDemoStatuses((prev) => {
          const next: Record<string, LmsPlayerStatus> = {};
          for (const [id, st] of Object.entries(prev)) {
            next[id] = {
              ...st,
              syncedWith: id === playerId ? [] : st.syncedWith.filter((s) => s !== playerId),
            };
          }
          return next;
        });
        pushToast({ tone: 'info', title: 'Player unsynced' });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.unsyncPlayer(playerId);
        pushToast({ tone: 'info', title: 'Player unsynced' });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Unsync failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const renamePlayer = useCallback(
    async (playerId: string, name: string): Promise<void> => {
      const trimmed = name.trim();
      if (!trimmed) return;

      if (demoMode) {
        setDemoPlayers((prev) =>
          prev.map((p) => (p.id === playerId ? { ...p, name: trimmed } : p)),
        );
        setDemoStatuses((prev) => {
          const cur = prev[playerId];
          if (!cur) return prev;
          return { ...prev, [playerId]: { ...cur, playerName: trimmed } };
        });
        pushToast({ tone: 'success', title: `Renamed player to "${trimmed}"` });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.renamePlayer(playerId, trimmed);
        pushToast({ tone: 'success', title: `Renamed player to "${trimmed}"` });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Rename failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  // --------------------------------------------------------------------------
  // Library Queries & Queue Mutations
  // --------------------------------------------------------------------------

  const getAlbums = useCallback(
    async (options?: AlbumQueryOptions): Promise<PagedResult<LmsAlbum>> => {
      if (demoMode) {
        let items = [...DEMO_ALBUMS];
        if (options?.artistId) {
          items = items.filter((a) => a.artistId === options.artistId);
        }
        if (options?.genreId) {
          const genre = DEMO_GENRES.find((g) => g.id === options.genreId);
          if (genre) {
            const matchingAlbumIds = new Set(
              DEMO_TRACKS.filter((t) => t.genre === genre.name).map((t) => t.albumId),
            );
            items = items.filter((a) => matchingAlbumIds.has(a.id));
          }
        }
        if (options?.year) {
          const yr = Number(options.year);
          items = items.filter((a) => a.year === yr);
        }
        if (options?.search) {
          const q = options.search.toLowerCase();
          items = items.filter(
            (a) =>
              a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q),
          );
        }

        switch (options?.sort) {
          case 'artflow':
            items.sort((a, b) => a.artist.localeCompare(b.artist));
            break;
          case 'new':
          case 'yearalbum':
            items.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title));
            break;
          case 'random':
            items.sort(() => Math.random() - 0.5);
            break;
          case 'album':
          default:
            items.sort((a, b) => a.title.localeCompare(b.title));
            break;
        }

        const start = options?.start ?? 0;
        const limit = options?.limit ?? items.length;
        return {
          items: items.slice(start, start + limit),
          total: items.length,
        };
      }

      if (!window.squeezeliteJr) return { items: [], total: 0 };
      return window.squeezeliteJr.lms.getAlbums(options);
    },
    [demoMode],
  );

  const getAlbumTracks = useCallback(
    async (albumId: string): Promise<LmsTrack[]> => {
      if (demoMode) {
        return DEMO_TRACKS.filter((t) => t.albumId === albumId);
      }
      if (!window.squeezeliteJr) return [];
      return window.squeezeliteJr.lms.getAlbumTracks(albumId);
    },
    [demoMode],
  );

  const getArtists = useCallback(
    async (start = 0, limit = 100, search?: string): Promise<PagedResult<LmsArtist>> => {
      if (demoMode) {
        let items = [...DEMO_ARTISTS];
        if (search) {
          const q = search.toLowerCase();
          items = items.filter((a) => a.name.toLowerCase().includes(q));
        }
        return {
          items: items.slice(start, start + limit),
          total: items.length,
        };
      }
      if (!window.squeezeliteJr) return { items: [], total: 0 };
      return window.squeezeliteJr.lms.getArtists(start, limit, search);
    },
    [demoMode],
  );

  const getGenres = useCallback(
    async (start = 0, limit = 100): Promise<PagedResult<LmsGenre>> => {
      if (demoMode) {
        return {
          items: DEMO_GENRES.slice(start, start + limit),
          total: DEMO_GENRES.length,
        };
      }
      if (!window.squeezeliteJr) return { items: [], total: 0 };
      return window.squeezeliteJr.lms.getGenres(start, limit);
    },
    [demoMode],
  );

  const getPlaylists = useCallback(
    async (start = 0, limit = 100): Promise<PagedResult<LmsPlaylist>> => {
      if (demoMode) {
        const list: LmsPlaylist[] = demoPlaylists.map(({ id, name, trackCount, url }) => ({
          id,
          name,
          trackCount,
          url,
        }));
        return {
          items: list.slice(start, start + limit),
          total: list.length,
        };
      }
      if (!window.squeezeliteJr) return { items: [], total: 0 };
      return window.squeezeliteJr.lms.getPlaylists(start, limit);
    },
    [demoMode, demoPlaylists],
  );

  const getPlaylistTracks = useCallback(
    async (playlistId: string): Promise<LmsTrack[]> => {
      if (demoMode) {
        const found = demoPlaylists.find((p) => p.id === playlistId);
        if (!found) return [];
        return found.trackIds
          .map((id) => DEMO_TRACKS.find((t) => t.id === id))
          .filter((t): t is LmsTrack => Boolean(t));
      }
      if (!window.squeezeliteJr) return [];
      return window.squeezeliteJr.lms.getPlaylistTracks(playlistId);
    },
    [demoMode, demoPlaylists],
  );

  const getFavorites = useCallback(
    async (itemId?: string): Promise<LmsFavorite[]> => {
      if (demoMode) {
        return DEMO_FAVORITES;
      }
      if (!window.squeezeliteJr) return [];
      return window.squeezeliteJr.lms.getFavorites(itemId);
    },
    [demoMode],
  );

  const searchLibrary = useCallback(
    async (term: string, limit = 25): Promise<LmsSearchResults> => {
      if (demoMode) {
        const q = term.trim().toLowerCase();
        if (!q) {
          return { albums: [], artists: [], tracks: [], playlists: [] };
        }
        return {
          albums: DEMO_ALBUMS.filter(
            (a) =>
              a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q),
          ).slice(0, limit),
          artists: DEMO_ARTISTS.filter((a) => a.name.toLowerCase().includes(q)).slice(0, limit),
          tracks: DEMO_TRACKS.filter(
            (t) =>
              t.title.toLowerCase().includes(q) ||
              t.artist.toLowerCase().includes(q) ||
              t.album.toLowerCase().includes(q) ||
              (t.genre?.toLowerCase().includes(q) ?? false),
          ).slice(0, limit),
          playlists: demoPlaylists
            .filter((p) => p.name.toLowerCase().includes(q))
            .map(({ id, name, trackCount, url }) => ({ id, name, trackCount, url }))
            .slice(0, limit),
        };
      }
      if (!window.squeezeliteJr) {
        return { albums: [], artists: [], tracks: [], playlists: [] };
      }
      return window.squeezeliteJr.lms.search(term, limit);
    },
    [demoMode, demoPlaylists],
  );

  const queueAlbum = useCallback(
    async (albumId: string, cmd: QueueCommand = 'load'): Promise<void> => {
      if (demoMode) {
        const album = DEMO_ALBUMS.find((a) => a.id === albumId);
        const tracks = DEMO_TRACKS.filter((t) => t.albumId === albumId);
        applyDemoQueueTracks(tracks, cmd, album?.title);
        return;
      }
      try {
        await window.squeezeliteJr?.lms.queueAlbum(albumId, cmd, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to queue album', detail: formatError(err) });
      }
    },
    [demoMode, applyDemoQueueTracks, activePlayerId, pushToast],
  );

  const queueArtist = useCallback(
    async (artistId: string, cmd: QueueCommand = 'load'): Promise<void> => {
      if (demoMode) {
        const artist = DEMO_ARTISTS.find((a) => a.id === artistId);
        const tracks = DEMO_TRACKS.filter((t) => t.artistId === artistId);
        applyDemoQueueTracks(tracks, cmd, artist?.name);
        return;
      }
      try {
        await window.squeezeliteJr?.lms.queueArtist(artistId, cmd, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to queue artist', detail: formatError(err) });
      }
    },
    [demoMode, applyDemoQueueTracks, activePlayerId, pushToast],
  );

  const queueTrack = useCallback(
    async (trackId: string, cmd: QueueCommand = 'load'): Promise<void> => {
      if (demoMode) {
        const track = DEMO_TRACKS.find((t) => t.id === trackId);
        if (track) {
          applyDemoQueueTracks([track], cmd, `${track.title} — ${track.artist}`);
        }
        return;
      }
      try {
        await window.squeezeliteJr?.lms.queueTrack(trackId, cmd, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to queue track', detail: formatError(err) });
      }
    },
    [demoMode, applyDemoQueueTracks, activePlayerId, pushToast],
  );

  const queuePlaylist = useCallback(
    async (playlistId: string, cmd: QueueCommand = 'load'): Promise<void> => {
      if (demoMode) {
        const playlist = demoPlaylists.find((p) => p.id === playlistId);
        if (!playlist) return;
        const tracks = playlist.trackIds
          .map((id) => DEMO_TRACKS.find((t) => t.id === id))
          .filter((t): t is LmsTrack => Boolean(t));
        applyDemoQueueTracks(tracks, cmd, playlist.name);
        return;
      }
      try {
        await window.squeezeliteJr?.lms.queuePlaylist(playlistId, cmd, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to queue playlist', detail: formatError(err) });
      }
    },
    [demoMode, demoPlaylists, applyDemoQueueTracks, activePlayerId, pushToast],
  );

  const playFavorite = useCallback(
    async (favoriteId: string, cmd: QueueCommand = 'load'): Promise<void> => {
      if (demoMode) {
        const fav = DEMO_FAVORITES.find((f) => f.id === favoriteId);
        const mappedAlbumId = DEMO_FAVORITE_ALBUM_MAP[favoriteId] ?? 'demo-alb-1';
        const tracks = DEMO_TRACKS.filter((t) => t.albumId === mappedAlbumId);
        applyDemoQueueTracks(tracks, cmd, fav?.name);
        return;
      }
      try {
        await window.squeezeliteJr?.lms.playFavorite(favoriteId, cmd, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to play favorite', detail: formatError(err) });
      }
    },
    [demoMode, applyDemoQueueTracks, activePlayerId, pushToast],
  );

  const jumpToQueueIndex = useCallback(
    async (index: number): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId();
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur || index < 0 || index >= cur.queue.length) return prev;
          const track = cur.queue[index];
          return {
            ...prev,
            [targetId]: {
              ...cur,
              power: true,
              mode: 'play',
              time: 0,
              duration: track.duration,
              playlistCurIndex: index,
              currentTrack: track,
              updatedAt: Date.now(),
            },
          };
        });
        setDemoPlayers((prev) =>
          prev.map((p) =>
            p.id === targetId ? { ...p, power: true, isPlaying: true, mode: 'play' } : p,
          ),
        );
        return;
      }
      try {
        await window.squeezeliteJr?.lms.jumpToQueueIndex(index, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Queue jump failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const removeQueueIndex = useCallback(
    async (index: number): Promise<void> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId();
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur || index < 0 || index >= cur.queue.length) return prev;

          const remaining = reindexQueue(cur.queue.filter((_, i) => i !== index));
          if (remaining.length === 0) {
            return {
              ...prev,
              [targetId]: {
                ...cur,
                mode: 'stop',
                time: 0,
                duration: 0,
                playlistTracks: 0,
                playlistCurIndex: 0,
                currentTrack: null,
                queue: [],
                updatedAt: Date.now(),
              },
            };
          }

          let nextIdx = cur.playlistCurIndex;
          let nextTime = cur.time;
          if (index < cur.playlistCurIndex) {
            nextIdx -= 1;
          } else if (index === cur.playlistCurIndex) {
            nextIdx = Math.min(index, remaining.length - 1);
            nextTime = 0;
          }

          const currentTrack = remaining[nextIdx] ?? null;
          return {
            ...prev,
            [targetId]: {
              ...cur,
              time: nextTime,
              duration: currentTrack?.duration ?? 0,
              playlistTracks: remaining.length,
              playlistCurIndex: nextIdx,
              currentTrack,
              queue: remaining,
              updatedAt: Date.now(),
            },
          };
        });
        return;
      }
      try {
        await window.squeezeliteJr?.lms.removeQueueIndex(index, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to remove track', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const clearQueue = useCallback(async (): Promise<void> => {
    if (demoMode) {
      const targetId = resolveDemoPlayerId();
      setDemoStatuses((prev) => {
        const cur = prev[targetId];
        if (!cur) return prev;
        return {
          ...prev,
          [targetId]: {
            ...cur,
            mode: 'stop',
            time: 0,
            duration: 0,
            playlistTracks: 0,
            playlistCurIndex: 0,
            currentTrack: null,
            queue: [],
            updatedAt: Date.now(),
          },
        };
      });
      setDemoPlayers((prev) =>
        prev.map((p) => (p.id === targetId ? { ...p, isPlaying: false, mode: 'stop' } : p)),
      );
      pushToast({ tone: 'info', title: 'Queue cleared' });
      return;
    }
    try {
      await window.squeezeliteJr?.lms.clearQueue(activePlayerId ?? undefined);
      pushToast({ tone: 'info', title: 'Queue cleared' });
    } catch (err) {
      pushToast({ tone: 'error', title: 'Failed to clear queue', detail: formatError(err) });
    }
  }, [demoMode, resolveDemoPlayerId, activePlayerId, pushToast]);

  const saveQueueAsPlaylist = useCallback(
    async (name: string): Promise<void> => {
      const trimmed = name.trim();
      if (!trimmed) return;
      if (demoMode) {
        const tracks = playerStatus?.queue ?? [];
        const newRecord: DemoPlaylistRecord = {
          id: `demo-pl-${Date.now()}`,
          name: trimmed,
          trackCount: tracks.length,
          trackIds: tracks.map((t) => t.id),
        };
        setDemoPlaylists((prev) => [newRecord, ...prev]);
        pushToast({
          tone: 'success',
          title: 'Playlist saved',
          detail: `"${trimmed}" (${tracks.length} tracks)`,
        });
        return;
      }
      try {
        await window.squeezeliteJr?.lms.saveQueueAsPlaylist(trimmed, activePlayerId ?? undefined);
        pushToast({ tone: 'success', title: 'Playlist saved', detail: `"${trimmed}"` });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to save playlist', detail: formatError(err) });
      }
    },
    [demoMode, playerStatus?.queue, activePlayerId, pushToast],
  );

  // --------------------------------------------------------------------------
  // Reload, Zoom & AVR Controls
  // --------------------------------------------------------------------------

  const triggerReload = useCallback(() => {
    setWebviewReloadToken((n) => n + 1);
    if (activeView === 'webview') {
      pushToast({ tone: 'info', title: 'Reloading LMS web interface' });
      return;
    }
    if (window.squeezeliteJr && !demoMode) {
      void Promise.allSettled([
        window.squeezeliteJr.lms.getPlayers().then(setLivePlayers),
        window.squeezeliteJr.lms.getPlayerStatus().then(setLivePlayerStatus),
      ]).then(() => {
        pushToast({ tone: 'info', title: 'Refreshed LMS players & status' });
      });
    } else {
      setDemoConnection((prev) => ({ ...prev, lastUpdated: Date.now() }));
      pushToast({ tone: 'info', title: 'Refreshed studio state' });
    }
  }, [activeView, demoMode, pushToast]);

  const setZoom = useCallback(
    async (factor: number): Promise<void> => {
      const clamped = Math.round(clamp(factor, 0.5, 2.0) * 100) / 100;
      if (window.squeezeliteJr) {
        try {
          const applied = await window.squeezeliteJr.window.setZoom(clamped);
          setWindowState((prev) => ({ ...prev, zoomFactor: applied }));
          return;
        } catch (err) {
          pushToast({ tone: 'error', title: 'Zoom update failed', detail: formatError(err) });
          return;
        }
      }
      setWindowState((prev) => ({ ...prev, zoomFactor: clamped }));
    },
    [pushToast],
  );

  const avrSetPower = useCallback(
    async (on: boolean): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          power: on ? 'ON' : 'STANDBY',
          mainZonePower: on ? 'ON' : 'STANDBY',
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setPower(on);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR power failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetVolume = useCallback(
    async (volume: number): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => {
          const maxVol = prev.maxVolume || 75;
          const snapped = Math.round(clamp(volume, 0, maxVol) * 2) / 2;
          return {
            ...prev,
            volume: snapped,
            volumeDb: Number((snapped - 80).toFixed(1)),
            muted: false,
            lastUpdated: Date.now(),
          };
        });
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setVolume(volume);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR volume failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrVolumeStep = useCallback(
    async (direction: 'up' | 'down'): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => {
          const maxVol = prev.maxVolume || 75;
          const delta = direction === 'up' ? 0.5 : -0.5;
          const nextVol = Math.round(clamp(prev.volume + delta, 0, maxVol) * 2) / 2;
          return {
            ...prev,
            volume: nextVol,
            volumeDb: Number((nextVol - 80).toFixed(1)),
            muted: false,
            lastUpdated: Date.now(),
          };
        });
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.volumeStep(direction);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR volume step failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetMute = useCallback(
    async (muted: boolean | 'toggle'): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          muted: muted === 'toggle' ? !prev.muted : muted,
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setMute(muted);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR mute failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetInput = useCallback(
    async (sourceCode: string): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          inputSource: sourceCode,
          power: 'ON',
          mainZonePower: 'ON',
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setInput(sourceCode);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR input failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetSoundMode = useCallback(
    async (modeCode: string): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          soundMode: modeCode,
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setSoundMode(modeCode);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR sound mode failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrRefresh = useCallback(async (): Promise<void> => {
    if (demoMode) {
      setDemoAvrState((prev) => ({ ...prev, lastUpdated: Date.now() }));
      return;
    }
    try {
      const next = await window.squeezeliteJr?.avr.refresh();
      if (next) setLiveAvrState(next);
    } catch (err) {
      pushToast({ tone: 'error', title: 'AVR refresh failed', detail: formatError(err) });
    }
  }, [demoMode, pushToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      settings,
      connection,
      players,
      activePlayerId,
      activePlayer,
      playerStatus,
      interpolatedTime,
      squeezeliteStatus,
      avrState,
      windowState,
      discoveredServers,
      isDiscovering,
      telnetLogs,

      activeView,
      setActiveView,
      webviewSkin,
      setWebviewSkin,
      webviewReloadToken,
      triggerReload,
      avrDrawerOpen,
      setAvrDrawerOpen,
      queueDrawerOpen,
      setQueueDrawerOpen,
      selectedAlbum,
      setSelectedAlbum,
      demoMode,
      setDemoMode,
      isElectron,
      toasts,
      pushToast,
      dismissToast,

      updateSettings,
      resetSettings,
      discoverServers,
      connectLms,
      disconnectLms,
      selectPlayer,
      playbackControl,
      seek,
      setVolume,
      adjustVolume,
      setMute,
      setPower,
      setShuffle,
      setRepeat,
      syncPlayers,
      unsyncPlayer,
      renamePlayer,

      getAlbums,
      getAlbumTracks,
      getArtists,
      getGenres,
      getPlaylists,
      getPlaylistTracks,
      getFavorites,
      searchLibrary,
      queueAlbum,
      queueArtist,
      queueTrack,
      queuePlaylist,
      playFavorite,
      jumpToQueueIndex,
      removeQueueIndex,
      clearQueue,
      saveQueueAsPlaylist,

      setZoom,
      avrSetPower,
      avrSetVolume,
      avrVolumeStep,
      avrSetMute,
      avrSetInput,
      avrSetSoundMode,
      avrRefresh,
    }),
    [
      settings,
      connection,
      players,
      activePlayerId,
      activePlayer,
      playerStatus,
      interpolatedTime,
      squeezeliteStatus,
      avrState,
      windowState,
      discoveredServers,
      isDiscovering,
      telnetLogs,
      activeView,
      webviewSkin,
      setWebviewSkin,
      webviewReloadToken,
      triggerReload,
      avrDrawerOpen,
      queueDrawerOpen,
      selectedAlbum,
      demoMode,
      setDemoMode,
      isElectron,
      toasts,
      pushToast,
      dismissToast,
      updateSettings,
      resetSettings,
      discoverServers,
      connectLms,
      disconnectLms,
      selectPlayer,
      playbackControl,
      seek,
      setVolume,
      adjustVolume,
      setMute,
      setPower,
      setShuffle,
      setRepeat,
      syncPlayers,
      unsyncPlayer,
      renamePlayer,
      getAlbums,
      getAlbumTracks,
      getArtists,
      getGenres,
      getPlaylists,
      getPlaylistTracks,
      getFavorites,
      searchLibrary,
      queueAlbum,
      queueArtist,
      queueTrack,
      queuePlaylist,
      playFavorite,
      jumpToQueueIndex,
      removeQueueIndex,
      clearQueue,
      saveQueueAsPlaylist,
      setZoom,
      avrSetPower,
      avrSetVolume,
      avrVolumeStep,
      avrSetMute,
      avrSetInput,
      avrSetSoundMode,
      avrRefresh,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return ctx;
}
