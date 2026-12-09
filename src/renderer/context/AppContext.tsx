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
  type DiscoveredAvr,
  type DiscoveredServer,
  type LmsAlbum,
  type LmsArtist,
  type LmsConfig,
  type LmsConnectionState,
  type LmsFavorite,
  type LmsFolderItem,
  type LmsGenre,
  type LmsPlayer,
  type LmsPlayerStatus,
  type LmsPlaylist,
  type LmsRadioOrApp,
  type LmsSearchResults,
  type LmsTrack,
  type PagedResult,
  type PlaybackAction,
  type PlayerAudioPrefs,
  type QueueCommand,
  type RoomPreset,
  type SettingsTab,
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
import {
  getSyncedMemberIds,
  planPresetSyncOperations,
} from '../utils/roomGrouping';

const MAX_TELNET_LOGS = 100;
const TOAST_TTL_MS = 4000;
const MAX_TOASTS = 5;
const INTERPOLATION_TICK_MS = 250;
const HEARTBEAT_SNAP_THRESHOLD_SEC = 1.75;
const SEEK_GUARD_MS = 1800;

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
  zone2Power: 'UNKNOWN',
  zone2Volume: 0,
  zone2VolumeDb: -80,
  zone2Muted: false,
  zone2InputSource: '',
  lastError: null,
  lastUpdated: 0,
};

const INITIAL_WINDOW_STATE: WindowState = {
  isMaximized: false,
  isFullScreen: false,
  isMiniPlayer: false,
  zoomFactor: 1.0,
};

const DEFAULT_AUDIO_PREFS: PlayerAudioPrefs = {
  transitionType: 0,
  transitionDuration: 10,
  replayGainMode: 0,
  syncVolume: false,
  digitalVolumeControl: true,
};

function mergeSettings(base: AppSettings, patch: DeepPartial<AppSettings>): AppSettings {
  return {
    lms: { ...base.lms, ...(patch.lms ?? {}) },
    squeezelite: { ...base.squeezelite, ...(patch.squeezelite ?? {}) },
    avr: { ...base.avr, ...(patch.avr ?? {}) },
    wol: { ...base.wol, ...(patch.wol ?? {}) },
    windows: { ...base.windows, ...(patch.windows ?? {}) },
    roomPresets:
      patch.roomPresets !== undefined
        ? patch.roomPresets.map((p) => ({ ...p, memberIds: [...p.memberIds] }))
        : base.roomPresets.map((p) => ({ ...p, memberIds: [...p.memberIds] })),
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
  const [demoAudioPrefs, setDemoAudioPrefs] = useState<Record<string, PlayerAudioPrefs>>({});

  // Discovery & Telnet logs
  const [discoveredServers, setDiscoveredServers] = useState<DiscoveredServer[]>([]);
  const [isDiscovering, setIsDiscovering] = useState<boolean>(false);
  const [telnetLogs, setTelnetLogs] = useState<TelnetEventMessage[]>([]);

  // UI state
  const [activeView, setActiveView] = useState<UiView>('library');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('lms');
  const [webviewSkin, setWebviewSkinState] = useState<WebviewSkin>('material');
  const [webviewReloadToken, setWebviewReloadToken] = useState<number>(0);
  const [avrDrawerOpen, setAvrDrawerOpen] = useState<boolean>(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState<boolean>(false);
  const [groupDrawerOpen, setGroupDrawerOpen] = useState<boolean>(false);
  const [groupRoomsLeaderId, setGroupRoomsLeaderId] = useState<string | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [audioPrefsPlayerId, setAudioPrefsPlayerId] = useState<string | null>(null);
  const [pendingArtistFilter, setPendingArtistFilter] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<LmsAlbum | null>(null);
  const [libraryRevision, setLibraryRevision] = useState<number>(0);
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

  const librarySessionKey = useMemo(() => {
    if (demoMode) {
      return `demo:${libraryRevision}`;
    }
    return `live:${liveConnection.status}:${liveConnection.host}:${liveConnection.httpPort}:${liveConnection.serverUuid}:${libraryRevision}`;
  }, [
    demoMode,
    liveConnection.status,
    liveConnection.host,
    liveConnection.httpPort,
    liveConnection.serverUuid,
    libraryRevision,
  ]);

  const openGroupRooms = useCallback(
    (leaderId?: string) => {
      setGroupRoomsLeaderId(leaderId ?? activePlayerId ?? players[0]?.id ?? null);
      setGroupDrawerOpen(true);
    },
    [activePlayerId, players],
  );

  const openSettingsTab = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setActiveView('settings');
  }, []);

  const openAudioPrefs = useCallback(
    (playerId?: string) => {
      setAudioPrefsPlayerId(playerId ?? activePlayerId ?? players[0]?.id ?? null);
    },
    [activePlayerId, players],
  );

  const closeAudioPrefs = useCallback(() => {
    setAudioPrefsPlayerId(null);
  }, []);

  const navigateToArtist = useCallback((artistId: string, artistName: string) => {
    setSelectedAlbum(null);
    setPendingArtistFilter({ id: artistId, name: artistName });
    setActiveView('library');
  }, []);

  const clearPendingArtistFilter = useCallback(() => {
    setPendingArtistFilter(null);
  }, []);

  const setDemoMode = useCallback(
    (enabled: boolean) => {
      setSelectedAlbum(null);
      setDemoModeState(enabled);
      setLibraryRevision((n) => n + 1);

      if (!enabled && window.squeezeliteJr) {
        const api = window.squeezeliteJr;
        void Promise.allSettled([
          api.lms.getConnectionState().then(setLiveConnection),
          api.lms.getPlayers().then(setLivePlayers),
          api.lms.getPlayerStatus().then(setLivePlayerStatus),
        ]).then(() => {
          setLibraryRevision((n) => n + 1);
        });
      }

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
  // Smooth Client-Side Progress Bar Interpolation (250ms tick + anti-jitter)
  // --------------------------------------------------------------------------

  const [interpolatedTime, setInterpolatedTime] = useState<number>(
    () => playerStatus?.time ?? 0,
  );

  const statusTime = playerStatus?.time ?? 0;
  const statusUpdatedAt = playerStatus?.updatedAt ?? 0;
  const statusMode = playerStatus?.mode ?? 'stop';
  const statusDuration = playerStatus?.duration ?? 0;
  const statusRate = playerStatus?.rate ?? 1;
  const statusTrackKey = playerStatus?.currentTrack
    ? `${playerStatus.currentTrack.id}|${playerStatus.currentTrack.title}|${playerStatus.playlistCurIndex}`
    : '';
  const statusPlayerId = activePlayer?.id ?? playerStatus?.playerId ?? '';
  const statusRepeat = playerStatus?.repeat ?? 0;

  const playbackClockRef = useRef<{
    baseTime: number;
    anchorMs: number;
    rate: number;
    trackKey: string;
    playerId: string;
    mode: string;
    pendingSeekTarget: number | null;
    pendingSeekUntilMs: number;
  }>({
    baseTime: statusTime,
    anchorMs: Date.now(),
    rate: statusRate || 1,
    trackKey: statusTrackKey,
    playerId: statusPlayerId,
    mode: statusMode,
    pendingSeekTarget: null,
    pendingSeekUntilMs: 0,
  });

  // Reconcile incoming LMS heartbeats smoothly without backward jumps or jitter
  useEffect(() => {
    const now = Date.now();
    const clock = playbackClockRef.current;
    const sameTrack = clock.trackKey === statusTrackKey && clock.playerId === statusPlayerId;
    const effectiveRate = statusRate > 0 ? statusRate : 1;
    const clampedStatusTime =
      statusDuration > 0 ? clamp(statusTime, 0, statusDuration) : Math.max(0, statusTime);

    // Clear or guard against stale pre-seek heartbeats right after user seeks
    if (clock.pendingSeekTarget !== null) {
      if (
        !sameTrack ||
        now >= clock.pendingSeekUntilMs ||
        Math.abs(clampedStatusTime - clock.pendingSeekTarget) <= 2.0
      ) {
        clock.pendingSeekTarget = null;
        clock.pendingSeekUntilMs = 0;
      } else if (statusMode === 'play') {
        // Ignore stale heartbeat that hasn't reflected the seek yet
        return;
      }
    }

    // Immediate snap on track/player change, pause/stop, or transition into playing
    if (!sameTrack || statusMode !== 'play' || clock.mode !== 'play') {
      clock.baseTime = clampedStatusTime;
      clock.anchorMs = now;
      clock.rate = effectiveRate;
      clock.trackKey = statusTrackKey;
      clock.playerId = statusPlayerId;
      clock.mode = statusMode;
      setInterpolatedTime(clampedStatusTime);
      return;
    }

    // Same track actively playing: predict current local position and reconcile drift smoothly
    const elapsedSinceAnchor = Math.max(0, (now - clock.anchorMs) / 1000);
    const predicted =
      statusDuration > 0
        ? clamp(clock.baseTime + elapsedSinceAnchor * clock.rate, 0, statusDuration)
        : Math.max(0, clock.baseTime + elapsedSinceAnchor * clock.rate);

    const drift = clampedStatusTime - predicted;

    if (Math.abs(drift) > HEARTBEAT_SNAP_THRESHOLD_SEC) {
      // External seek or major jump on server
      clock.baseTime = clampedStatusTime;
      clock.anchorMs = now;
      clock.rate = effectiveRate;
      setInterpolatedTime(clampedStatusTime);
    } else if (drift >= 0) {
      // Server slightly ahead: advance anchor cleanly
      clock.baseTime = clampedStatusTime;
      clock.anchorMs = now;
      clock.rate = effectiveRate;
      setInterpolatedTime(clampedStatusTime);
    } else {
      // Server heartbeat slightly behind our smooth local clock (network/poll latency):
      // Never jump backward — keep predicted position and gently damp rate until converged.
      clock.baseTime = predicted;
      clock.anchorMs = now;
      clock.rate = clamp(effectiveRate + drift / 2.5, 0.72, effectiveRate);
    }
  }, [
    statusTime,
    statusUpdatedAt,
    statusMode,
    statusDuration,
    statusRate,
    statusTrackKey,
    statusPlayerId,
  ]);

  // Smooth 250ms client-side interpolation tick while playing
  useEffect(() => {
    if (statusMode !== 'play' || statusDuration <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      const clock = playbackClockRef.current;
      const elapsedSec = Math.max(0, (Date.now() - clock.anchorMs) / 1000);
      const next = clamp(clock.baseTime + elapsedSec * clock.rate, 0, statusDuration);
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
    }, INTERPOLATION_TICK_MS);

    return () => window.clearInterval(timer);
  }, [
    statusMode,
    statusDuration,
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
            setSelectedAlbum(null);
            setDemoModeState(false);
            setLibraryRevision((n) => n + 1);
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
      const clampedTarget = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      const now = Date.now();
      const clock = playbackClockRef.current;
      clock.baseTime = clampedTarget;
      clock.anchorMs = now;
      clock.pendingSeekTarget = clampedTarget;
      clock.pendingSeekUntilMs = now + SEEK_GUARD_MS;
      setInterpolatedTime(clampedTarget);

      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          const clamped = clamp(clampedTarget, 0, Math.max(0, cur.duration));
          return {
            ...prev,
            [targetId]: { ...cur, time: clamped, updatedAt: now },
          };
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.seek(clampedTarget, playerId ?? activePlayerId ?? undefined);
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
    async (leaderPlayerId: string, joiningPlayerId: string): Promise<void> => {
      if (!leaderPlayerId || !joiningPlayerId || leaderPlayerId === joiningPlayerId) return;
      if (demoMode) {
        let resolvedLeaderId = leaderPlayerId;
        setDemoPlayers((prev) => {
          // If leaderPlayerId is already a follower in an existing group, join its root master
          const leaderObj = prev.find((p) => p.id === leaderPlayerId);
          if (leaderObj?.syncMaster && prev.some((p) => p.id === leaderObj.syncMaster)) {
            resolvedLeaderId = leaderObj.syncMaster;
          }
          const rootLeader = prev.find((p) => p.id === resolvedLeaderId);
          return prev.map((p) => {
            if (p.id === resolvedLeaderId) {
              const slaves = p.syncSlaves.includes(joiningPlayerId)
                ? p.syncSlaves
                : [...p.syncSlaves, joiningPlayerId];
              return { ...p, syncMaster: null, syncSlaves: slaves };
            }
            if (p.id === joiningPlayerId) {
              return {
                ...p,
                power: true,
                isPlaying: rootLeader?.isPlaying ?? p.isPlaying,
                mode: rootLeader?.mode ?? p.mode,
                syncMaster: resolvedLeaderId,
                syncSlaves: [],
              };
            }
            // If another player had joiningPlayerId as master or slave, cleanly detach
            return {
              ...p,
              syncMaster: p.syncMaster === joiningPlayerId ? null : p.syncMaster,
              syncSlaves: p.syncSlaves.filter((id) => id !== joiningPlayerId),
            };
          });
        });
        setDemoStatuses((prev) => {
          const master = prev[resolvedLeaderId] ?? prev[leaderPlayerId];
          const joining = prev[joiningPlayerId];
          if (!master || !joining) return prev;
          const group = Array.from(
            new Set([...master.syncedWith, resolvedLeaderId, joiningPlayerId]),
          );
          const next: Record<string, LmsPlayerStatus> = { ...prev };
          for (const memberId of group) {
            const existing = prev[memberId];
            if (!existing) continue;
            next[memberId] = {
              ...existing,
              power: memberId === joiningPlayerId ? true : existing.power,
              currentTrack: master.currentTrack,
              queue: master.queue,
              playlistCurIndex: master.playlistCurIndex,
              playlistTracks: master.playlistTracks,
              mode: master.mode,
              time: master.time,
              duration: master.duration,
              syncedWith: group.filter((id) => id !== memberId),
              updatedAt: Date.now(),
            };
          }
          return next;
        });
        pushToast({ tone: 'success', title: 'Room joined sync group' });
        return;
      }

      try {
        // LMS protocol: [leaderPlayerId, ['sync', joiningPlayerId]] preserves leader's queue
        await window.squeezeliteJr?.lms.syncPlayers(leaderPlayerId, joiningPlayerId);
        pushToast({ tone: 'success', title: 'Room joined sync group' });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Sync failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const unsyncPlayer = useCallback(
    async (roomId: string): Promise<void> => {
      if (!roomId) return;
      if (demoMode) {
        setDemoPlayers((prev) => {
          // If the removed room was a syncMaster with 2+ remaining slaves, promote first slave
          const remainingSlaves = prev.filter(
            (p) => p.id !== roomId && p.syncMaster === roomId,
          );
          const promotedLeaderId =
            remainingSlaves.length >= 2 ? remainingSlaves[0].id : null;

          return prev.map((p) => {
            if (p.id === roomId) {
              return { ...p, syncMaster: null, syncSlaves: [] };
            }
            if (promotedLeaderId && p.id === promotedLeaderId) {
              return {
                ...p,
                syncMaster: null,
                syncSlaves: remainingSlaves.slice(1).map((s) => s.id),
              };
            }
            if (p.syncMaster === roomId) {
              return {
                ...p,
                syncMaster: promotedLeaderId,
                syncSlaves: [],
              };
            }
            return {
              ...p,
              syncSlaves: p.syncSlaves.filter((id) => id !== roomId),
            };
          });
        });
        setDemoStatuses((prev) => {
          const next: Record<string, LmsPlayerStatus> = {};
          for (const [id, st] of Object.entries(prev)) {
            next[id] = {
              ...st,
              syncedWith: id === roomId ? [] : st.syncedWith.filter((s) => s !== roomId),
            };
          }
          return next;
        });
        pushToast({ tone: 'info', title: 'Room removed from group' });
        return;
      }

      try {
        // LMS protocol: [roomId, ['sync', '-']]
        await window.squeezeliteJr?.lms.unsyncPlayer(roomId);
        pushToast({ tone: 'info', title: 'Room removed from group' });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Unsync failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const groupAllRooms = useCallback(
    async (leaderPlayerId: string): Promise<void> => {
      const currentGroup = getSyncedMemberIds(players, leaderPlayerId);
      const toJoin = players.filter(
        (p) => p.connected && p.id !== leaderPlayerId && !currentGroup.has(p.id),
      );
      if (toJoin.length === 0) {
        pushToast({ tone: 'info', title: 'All connected rooms are already grouped' });
        return;
      }

      if (demoMode) {
        for (const room of toJoin) {
          await syncPlayers(leaderPlayerId, room.id);
        }
        return;
      }

      try {
        for (const room of toJoin) {
          await window.squeezeliteJr?.lms.syncPlayers(leaderPlayerId, room.id);
        }
        pushToast({
          tone: 'success',
          title: `Grouped ${toJoin.length + currentGroup.size} rooms`,
        });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Group all failed', detail: formatError(err) });
      }
    },
    [players, demoMode, syncPlayers, pushToast],
  );

  const ungroupAllRooms = useCallback(
    async (leaderPlayerId: string): Promise<void> => {
      const currentGroup = Array.from(getSyncedMemberIds(players, leaderPlayerId));
      const followers = currentGroup.filter((id) => id !== leaderPlayerId);
      if (followers.length === 0) {
        pushToast({ tone: 'info', title: 'No synced rooms to ungroup' });
        return;
      }

      if (demoMode) {
        for (const roomId of followers) {
          await unsyncPlayer(roomId);
        }
        return;
      }

      try {
        for (const roomId of followers) {
          await window.squeezeliteJr?.lms.unsyncPlayer(roomId);
        }
        pushToast({ tone: 'info', title: 'Ungrouped all rooms' });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Ungroup failed', detail: formatError(err) });
      }
    },
    [players, demoMode, unsyncPlayer, pushToast],
  );

  const setGroupVolumes = useCallback(
    async (volumes: Record<string, number>): Promise<void> => {
      const entries = Object.entries(volumes);
      if (entries.length === 0) return;

      if (demoMode) {
        setDemoPlayers((prev) =>
          prev.map((p) => {
            if (volumes[p.id] === undefined) return p;
            const nextVol = Math.round(clamp(volumes[p.id], 0, 100));
            return { ...p, volume: nextVol, muted: nextVol === 0 ? p.muted : false };
          }),
        );
        setDemoStatuses((prev) => {
          const next = { ...prev };
          const now = Date.now();
          for (const [id, rawVol] of entries) {
            const cur = next[id];
            if (!cur) continue;
            const clamped = Math.round(clamp(rawVol, 0, 100));
            next[id] = {
              ...cur,
              volume: clamped,
              muted: clamped === 0 ? cur.muted : false,
              updatedAt: now,
            };
          }
          return next;
        });
        return;
      }

      await Promise.allSettled(
        entries.map(([id, rawVol]) =>
          window.squeezeliteJr?.lms.setVolume(Math.round(clamp(rawVol, 0, 100)), id),
        ),
      );
    },
    [demoMode],
  );

  const saveRoomPreset = useCallback(
    async (name: string, leaderId: string, memberIds: string[]): Promise<RoomPreset> => {
      const trimmed = name.trim();
      const uniqueMembers = Array.from(new Set([leaderId, ...memberIds].filter(Boolean)));
      const preset: RoomPreset = {
        id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed || 'Room Group',
        leaderId,
        memberIds: uniqueMembers,
        createdAt: Date.now(),
      };

      const existing = settings.roomPresets ?? [];
      const filtered = existing.filter(
        (p) => p.name.toLowerCase() !== preset.name.toLowerCase(),
      );
      await updateSettings({ roomPresets: [...filtered, preset] });
      pushToast({
        tone: 'success',
        title: `Saved preset "${preset.name}"`,
        detail: `${uniqueMembers.length} room${uniqueMembers.length === 1 ? '' : 's'}`,
      });
      return preset;
    },
    [settings.roomPresets, updateSettings, pushToast],
  );

  const deleteRoomPreset = useCallback(
    async (presetId: string): Promise<void> => {
      const existing = settings.roomPresets ?? [];
      const target = existing.find((p) => p.id === presetId);
      const next = existing.filter((p) => p.id !== presetId);
      await updateSettings({ roomPresets: next });
      if (target) {
        pushToast({ tone: 'info', title: `Deleted preset "${target.name}"` });
      }
    },
    [settings.roomPresets, updateSettings, pushToast],
  );

  const applyRoomPreset = useCallback(
    async (preset: RoomPreset): Promise<void> => {
      const plan = planPresetSyncOperations(players, preset);
      if (!plan.effectiveLeaderId) {
        pushToast({
          tone: 'warning',
          title: `Cannot apply "${preset.name}"`,
          detail: 'None of the rooms in this preset are currently connected.',
        });
        return;
      }

      try {
        if (demoMode) {
          for (const roomId of plan.toUnsync) {
            await unsyncPlayer(roomId);
          }
          for (const op of plan.toSync) {
            await syncPlayers(op.leaderPlayerId, op.joiningPlayerId);
          }
          await selectPlayer(plan.effectiveLeaderId);
        } else {
          for (const roomId of plan.toUnsync) {
            await window.squeezeliteJr?.lms.unsyncPlayer(roomId);
          }
          for (const op of plan.toSync) {
            await window.squeezeliteJr?.lms.syncPlayers(op.leaderPlayerId, op.joiningPlayerId);
          }
          await selectPlayer(plan.effectiveLeaderId);
        }

        const activeCount = preset.memberIds.length - plan.missingIds.length;
        pushToast({
          tone: plan.missingIds.length > 0 ? 'warning' : 'success',
          title: `Applied preset "${preset.name}"`,
          detail:
            plan.missingIds.length > 0
              ? `${activeCount} connected (${plan.missingIds.length} offline)`
              : `${activeCount} room${activeCount === 1 ? '' : 's'} synced`,
        });
      } catch (err) {
        pushToast({
          tone: 'error',
          title: `Failed to apply "${preset.name}"`,
          detail: formatError(err),
        });
      }
    },
    [players, demoMode, unsyncPlayer, syncPlayers, selectPlayer, pushToast],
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

  const triggerRescan = useCallback(
    async (mode: 'rescan' | 'wipecache'): Promise<void> => {
      if (demoMode) {
        setDemoConnection((prev) => ({
          ...prev,
          libraryStats: prev.libraryStats
            ? { ...prev.libraryStats, scanning: true, scanProgress: 'Discovering tracks (42%)' }
            : null,
        }));
        pushToast({
          tone: 'info',
          title: mode === 'wipecache' ? 'Full Wipe & Rescan started' : 'Library Rescan started',
          detail: 'Demo scan will complete shortly',
        });
        window.setTimeout(() => {
          setDemoConnection((prev) => ({
            ...prev,
            libraryStats: prev.libraryStats
              ? { ...prev.libraryStats, scanning: false, scanProgress: undefined }
              : null,
          }));
          pushToast({ tone: 'success', title: 'Library scan complete' });
        }, 3500);
        return;
      }

      try {
        await window.squeezeliteJr?.lms.triggerRescan(mode);
        pushToast({
          tone: 'success',
          title: mode === 'wipecache' ? 'Full Wipe & Rescan triggered' : 'Library Rescan triggered',
          detail: 'Lyrion Music Server is scanning in the background.',
        });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Rescan failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const setSleepTimer = useCallback(
    async (seconds: number, playerId?: string): Promise<void> => {
      const clamped = Math.max(0, Math.floor(seconds));
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          return {
            ...prev,
            [targetId]: {
              ...cur,
              sleepRemainingSec: clamped,
              updatedAt: Date.now(),
            },
          };
        });
        pushToast({
          tone: 'info',
          title:
            clamped > 0
              ? `Sleep timer set for ${Math.round(clamped / 60)} min`
              : 'Sleep timer cancelled',
        });
        return;
      }

      try {
        await window.squeezeliteJr?.lms.setSleepTimer(clamped, playerId ?? activePlayerId ?? undefined);
        pushToast({
          tone: 'info',
          title:
            clamped > 0
              ? `Sleep timer set for ${Math.round(clamped / 60)} min`
              : 'Sleep timer cancelled',
        });
      } catch (err) {
        pushToast({ tone: 'error', title: 'Sleep timer failed', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const getPlayerAudioPrefs = useCallback(
    async (playerId?: string): Promise<PlayerAudioPrefs> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        return demoAudioPrefs[targetId] ?? { ...DEFAULT_AUDIO_PREFS };
      }
      if (!window.squeezeliteJr) return { ...DEFAULT_AUDIO_PREFS };
      return window.squeezeliteJr.lms.getPlayerAudioPrefs(playerId ?? activePlayerId ?? undefined);
    },
    [demoMode, resolveDemoPlayerId, demoAudioPrefs, activePlayerId],
  );

  const setPlayerAudioPrefs = useCallback(
    async (
      patch: Partial<PlayerAudioPrefs>,
      playerId?: string,
    ): Promise<PlayerAudioPrefs> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId(playerId);
        const merged: PlayerAudioPrefs = {
          ...(demoAudioPrefs[targetId] ?? DEFAULT_AUDIO_PREFS),
          ...patch,
        };
        setDemoAudioPrefs((prev) => ({ ...prev, [targetId]: merged }));
        pushToast({ tone: 'success', title: 'Player audio preferences updated' });
        return merged;
      }
      if (!window.squeezeliteJr) return { ...DEFAULT_AUDIO_PREFS, ...patch };
      try {
        const updated = await window.squeezeliteJr.lms.setPlayerAudioPrefs(
          patch,
          playerId ?? activePlayerId ?? undefined,
        );
        pushToast({ tone: 'success', title: 'Player audio preferences saved' });
        return updated;
      } catch (err) {
        pushToast({
          tone: 'error',
          title: 'Failed to save audio preferences',
          detail: formatError(err),
        });
        throw err;
      }
    },
    [demoMode, resolveDemoPlayerId, demoAudioPrefs, activePlayerId, pushToast],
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

  const getMusicFolder = useCallback(
    async (folderId?: string): Promise<LmsFolderItem[]> => {
      if (demoMode) {
        if (!folderId) {
          return [
            { id: 'demo-folder-flac', name: 'Hi-Res FLAC Masters', type: 'folder' },
            { id: 'demo-folder-jazz', name: 'Late Night Jazz', type: 'folder' },
            { id: 'demo-folder-ambient', name: 'Ambient & Electronic', type: 'folder' },
          ];
        }
        const subset =
          folderId === 'demo-folder-flac'
            ? DEMO_TRACKS.slice(0, 8)
            : folderId === 'demo-folder-jazz'
              ? DEMO_TRACKS.filter((t) => t.genre === 'Jazz' || t.genre === 'Nu Jazz')
              : DEMO_TRACKS.filter((t) => t.genre === 'Ambient' || t.genre === 'Electronic');
        return subset.map((t) => ({
          id: t.id,
          name: `${String(t.trackNumber ?? 1).padStart(2, '0')} - ${t.artist} - ${t.title}.flac`,
          type: 'track',
          url: t.url,
        }));
      }
      if (!window.squeezeliteJr) return [];
      return window.squeezeliteJr.lms.getMusicFolder(folderId);
    },
    [demoMode],
  );

  const playFolderItem = useCallback(
    async (item: LmsFolderItem, cmd: QueueCommand = 'load'): Promise<void> => {
      if (demoMode) {
        if (item.type === 'folder') {
          const subset =
            item.id === 'demo-folder-flac'
              ? DEMO_TRACKS.slice(0, 8)
              : item.id === 'demo-folder-jazz'
                ? DEMO_TRACKS.filter((t) => t.genre === 'Jazz' || t.genre === 'Nu Jazz')
                : DEMO_TRACKS.filter((t) => t.genre === 'Ambient' || t.genre === 'Electronic');
          applyDemoQueueTracks(subset.length ? subset : DEMO_TRACKS.slice(0, 6), cmd, item.name);
        } else {
          const track = DEMO_TRACKS.find((t) => t.id === item.id);
          if (track) {
            applyDemoQueueTracks([track], cmd, `${track.title} — ${track.artist}`);
          }
        }
        return;
      }
      try {
        await window.squeezeliteJr?.lms.playFolderItem(item, cmd, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to play folder item', detail: formatError(err) });
      }
    },
    [demoMode, applyDemoQueueTracks, activePlayerId, pushToast],
  );

  const getRadiosAndApps = useCallback(async (): Promise<LmsRadioOrApp[]> => {
    if (demoMode) {
      return [
        {
          id: 'demo_radio',
          cmd: 'demo_radio',
          name: 'Internet Radio Stations',
          kind: 'radio',
          hasItems: true,
          isAudio: false,
        },
        {
          id: 'demo_ambient',
          cmd: 'demo_ambient',
          name: 'SomaFM Hi-Fi Streams',
          kind: 'radio',
          hasItems: true,
          isAudio: false,
        },
        {
          id: 'demo_podcast',
          cmd: 'demo_podcast',
          name: 'Studio Sessions & Podcasts',
          kind: 'app',
          hasItems: true,
          isAudio: false,
        },
      ];
    }
    if (!window.squeezeliteJr) return [];
    return window.squeezeliteJr.lms.getRadiosAndApps();
  }, [demoMode]);

  const getBrowseItems = useCallback(
    async (cmd: string, itemId?: string): Promise<LmsRadioOrApp[]> => {
      if (demoMode) {
        if (cmd === 'demo_radio') {
          return [
            {
              id: 'demo-rad-1',
              cmd,
              name: 'Radio Paradise — Main Mix (FLAC)',
              kind: 'radio',
              isAudio: true,
              hasItems: false,
            },
            {
              id: 'demo-rad-2',
              cmd,
              name: 'Radio Paradise — Mellow Mix (FLAC)',
              kind: 'radio',
              isAudio: true,
              hasItems: false,
            },
            {
              id: 'demo-rad-3',
              cmd,
              name: 'FIP Electro — Paris',
              kind: 'radio',
              isAudio: true,
              hasItems: false,
            },
          ];
        }
        if (cmd === 'demo_ambient') {
          return [
            {
              id: 'demo-rad-4',
              cmd,
              name: 'SomaFM — Groove Salad Classic',
              kind: 'radio',
              isAudio: true,
              hasItems: false,
            },
            {
              id: 'demo-rad-5',
              cmd,
              name: 'SomaFM — Drone Zone',
              kind: 'radio',
              isAudio: true,
              hasItems: false,
            },
          ];
        }
        return [
          {
            id: 'demo-app-1',
            cmd,
            name: 'Tiny Desk Acoustic Sessions',
            kind: 'app',
            isAudio: true,
            hasItems: false,
          },
          {
            id: 'demo-app-2',
            cmd,
            name: 'Midnight Studio Mastering Talk',
            kind: 'app',
            isAudio: true,
            hasItems: false,
          },
        ];
      }
      if (!window.squeezeliteJr) return [];
      return window.squeezeliteJr.lms.getBrowseItems(cmd, itemId);
    },
    [demoMode],
  );

  const playBrowseItem = useCallback(
    async (cmd: string, itemId: string): Promise<void> => {
      if (demoMode) {
        const subset = DEMO_TRACKS.slice(0, 4);
        applyDemoQueueTracks(subset, 'load', 'Demo Stream');
        return;
      }
      try {
        await window.squeezeliteJr?.lms.playBrowseItem(cmd, itemId, activePlayerId ?? undefined);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to play stream', detail: formatError(err) });
      }
    },
    [demoMode, applyDemoQueueTracks, activePlayerId, pushToast],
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

  const playAlbumFromTrack = useCallback(
    async (albumId: string, trackIndex: number): Promise<void> => {
      if (demoMode) {
        const album = DEMO_ALBUMS.find((a) => a.id === albumId);
        const tracks = DEMO_TRACKS.filter((t) => t.albumId === albumId);
        if (!tracks.length) return;
        const safeIndex = clamp(Math.floor(trackIndex), 0, tracks.length - 1);
        const targetId = resolveDemoPlayerId();
        const now = Date.now();
        const reindexed = reindexQueue(tracks);
        const currentTrack = reindexed[safeIndex] ?? reindexed[0];

        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (!cur) return prev;
          return {
            ...prev,
            [targetId]: {
              ...cur,
              power: true,
              mode: 'play',
              time: 0,
              duration: currentTrack?.duration ?? 0,
              playlistTracks: reindexed.length,
              playlistCurIndex: safeIndex,
              currentTrack,
              queue: reindexed,
              updatedAt: now,
            },
          };
        });
        setDemoPlayers((prev) =>
          prev.map((p) =>
            p.id === targetId ? { ...p, power: true, isPlaying: true, mode: 'play' } : p,
          ),
        );
        if (album) {
          pushToast({
            tone: 'success',
            title: `Playing ${currentTrack?.title ?? album.title}`,
            detail: album.title,
          });
        }
        return;
      }
      try {
        await window.squeezeliteJr?.lms.playAlbumFromTrack(
          albumId,
          trackIndex,
          activePlayerId ?? undefined,
        );
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to play album track', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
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

  const moveQueueItem = useCallback(
    async (fromIndex: number, toIndex: number): Promise<void> => {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
      if (demoMode) {
        const targetId = resolveDemoPlayerId();
        setDemoStatuses((prev) => {
          const cur = prev[targetId];
          if (
            !cur ||
            fromIndex >= cur.queue.length ||
            toIndex >= cur.queue.length
          ) {
            return prev;
          }
          const copy = [...cur.queue];
          const [moved] = copy.splice(fromIndex, 1);
          copy.splice(toIndex, 0, moved);
          const reindexed = reindexQueue(copy);

          let nextCurIdx = cur.playlistCurIndex;
          if (cur.playlistCurIndex === fromIndex) {
            nextCurIdx = toIndex;
          } else if (fromIndex < cur.playlistCurIndex && toIndex >= cur.playlistCurIndex) {
            nextCurIdx -= 1;
          } else if (fromIndex > cur.playlistCurIndex && toIndex <= cur.playlistCurIndex) {
            nextCurIdx += 1;
          }

          return {
            ...prev,
            [targetId]: {
              ...cur,
              playlistCurIndex: nextCurIdx,
              currentTrack: reindexed[nextCurIdx] ?? cur.currentTrack,
              queue: reindexed,
              updatedAt: Date.now(),
            },
          };
        });
        return;
      }
      try {
        await window.squeezeliteJr?.lms.moveQueueItem(
          fromIndex,
          toIndex,
          activePlayerId ?? undefined,
        );
      } catch (err) {
        pushToast({ tone: 'error', title: 'Failed to reorder queue', detail: formatError(err) });
      }
    },
    [demoMode, resolveDemoPlayerId, activePlayerId, pushToast],
  );

  const getQueueSlice = useCallback(
    async (start: number, limit = 100): Promise<LmsTrack[]> => {
      if (demoMode) {
        const targetId = resolveDemoPlayerId();
        const q = demoStatuses[targetId]?.queue ?? [];
        return q.slice(start, start + limit);
      }
      if (!window.squeezeliteJr) return [];
      try {
        return await window.squeezeliteJr.lms.getQueueSlice(
          start,
          limit,
          activePlayerId ?? undefined,
        );
      } catch {
        return [];
      }
    },
    [demoMode, resolveDemoPlayerId, demoStatuses, activePlayerId],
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
      setLibraryRevision((n) => n + 1);
      void Promise.allSettled([
        window.squeezeliteJr.lms.getPlayers(true).then(setLivePlayers),
        window.squeezeliteJr.lms.getPlayerStatus().then(setLivePlayerStatus),
      ]).then(() => {
        pushToast({ tone: 'info', title: 'Refreshed LMS library, players & status' });
      });
    } else {
      setLibraryRevision((n) => n + 1);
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

  const toggleMiniPlayer = useCallback(
    async (enabled?: boolean): Promise<void> => {
      if (window.squeezeliteJr) {
        try {
          const nextState = await window.squeezeliteJr.window.toggleMiniPlayer(enabled);
          setWindowState(nextState);
          return;
        } catch (err) {
          pushToast({
            tone: 'error',
            title: 'Mini-Player toggle failed',
            detail: formatError(err),
          });
          return;
        }
      }
      setWindowState((prev) => ({
        ...prev,
        isMiniPlayer: typeof enabled === 'boolean' ? enabled : !prev.isMiniPlayer,
      }));
    },
    [pushToast],
  );

  const avrDiscover = useCallback(
    async (timeoutMs = 2500): Promise<DiscoveredAvr[]> => {
      if (demoMode) {
        return [
          {
            host: '192.168.1.40',
            name: 'Denon AVR-X3800H (Living Room)',
            manufacturer: 'Denon',
            model: 'AVR-X3800H',
            brand: 'denon',
            location: 'http://192.168.1.40:60006/upnp/desc/aios_device/aios_device.xml',
          },
          {
            host: '192.168.1.44',
            name: 'Marantz CINEMA 50 (Media Room)',
            manufacturer: 'Marantz',
            model: 'CINEMA 50',
            brand: 'marantz',
            location: 'http://192.168.1.44:60006/upnp/desc/aios_device/aios_device.xml',
          },
        ];
      }
      if (!window.squeezeliteJr) return [];
      try {
        return await window.squeezeliteJr.avr.discover(timeoutMs);
      } catch (err) {
        pushToast({ tone: 'error', title: 'AVR discovery failed', detail: formatError(err) });
        return [];
      }
    },
    [demoMode, pushToast],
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

  const avrSetZone2Power = useCallback(
    async (on: boolean): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          zone2Power: on ? 'ON' : 'STANDBY',
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setZone2Power(on);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Zone 2 power failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetZone2Volume = useCallback(
    async (volume: number): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => {
          const maxVol = Math.floor(prev.maxVolume || 75);
          const snapped = Math.round(clamp(volume, 0, maxVol));
          return {
            ...prev,
            zone2Volume: snapped,
            zone2VolumeDb: Number((snapped - 80).toFixed(1)),
            zone2Muted: false,
            lastUpdated: Date.now(),
          };
        });
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setZone2Volume(volume);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Zone 2 volume failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetZone2Mute = useCallback(
    async (muted: boolean | 'toggle'): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          zone2Muted: muted === 'toggle' ? !prev.zone2Muted : muted,
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setZone2Mute(muted);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Zone 2 mute failed', detail: formatError(err) });
      }
    },
    [demoMode, pushToast],
  );

  const avrSetZone2Input = useCallback(
    async (sourceCode: string): Promise<void> => {
      if (demoMode) {
        setDemoAvrState((prev) => ({
          ...prev,
          zone2InputSource: sourceCode,
          zone2Power: 'ON',
          lastUpdated: Date.now(),
        }));
        return;
      }
      try {
        const next = await window.squeezeliteJr?.avr.setZone2Input(sourceCode);
        if (next) setLiveAvrState(next);
      } catch (err) {
        pushToast({ tone: 'error', title: 'Zone 2 input failed', detail: formatError(err) });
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
      settingsTab,
      setSettingsTab,
      openSettingsTab,
      webviewSkin,
      setWebviewSkin,
      webviewReloadToken,
      triggerReload,
      avrDrawerOpen,
      setAvrDrawerOpen,
      queueDrawerOpen,
      setQueueDrawerOpen,
      groupDrawerOpen,
      setGroupDrawerOpen,
      groupRoomsLeaderId,
      openGroupRooms,
      commandPaletteOpen,
      setCommandPaletteOpen,
      audioPrefsPlayerId,
      openAudioPrefs,
      closeAudioPrefs,
      pendingArtistFilter,
      navigateToArtist,
      clearPendingArtistFilter,
      selectedAlbum,
      setSelectedAlbum,
      demoMode,
      setDemoMode,
      librarySessionKey,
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
      groupAllRooms,
      ungroupAllRooms,
      setGroupVolumes,
      saveRoomPreset,
      deleteRoomPreset,
      applyRoomPreset,
      renamePlayer,
      triggerRescan,
      setSleepTimer,
      getPlayerAudioPrefs,
      setPlayerAudioPrefs,

      getAlbums,
      getAlbumTracks,
      getArtists,
      getGenres,
      getPlaylists,
      getPlaylistTracks,
      getFavorites,
      getMusicFolder,
      playFolderItem,
      getRadiosAndApps,
      getBrowseItems,
      playBrowseItem,
      searchLibrary,
      queueAlbum,
      playAlbumFromTrack,
      queueArtist,
      queueTrack,
      queuePlaylist,
      playFavorite,
      jumpToQueueIndex,
      removeQueueIndex,
      moveQueueItem,
      getQueueSlice,
      clearQueue,
      saveQueueAsPlaylist,

      setZoom,
      toggleMiniPlayer,
      avrDiscover,
      avrSetPower,
      avrSetVolume,
      avrVolumeStep,
      avrSetMute,
      avrSetInput,
      avrSetSoundMode,
      avrSetZone2Power,
      avrSetZone2Volume,
      avrSetZone2Mute,
      avrSetZone2Input,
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
      settingsTab,
      openSettingsTab,
      webviewSkin,
      setWebviewSkin,
      webviewReloadToken,
      triggerReload,
      avrDrawerOpen,
      queueDrawerOpen,
      groupDrawerOpen,
      groupRoomsLeaderId,
      openGroupRooms,
      commandPaletteOpen,
      audioPrefsPlayerId,
      openAudioPrefs,
      closeAudioPrefs,
      pendingArtistFilter,
      navigateToArtist,
      clearPendingArtistFilter,
      selectedAlbum,
      demoMode,
      setDemoMode,
      librarySessionKey,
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
      groupAllRooms,
      ungroupAllRooms,
      setGroupVolumes,
      saveRoomPreset,
      deleteRoomPreset,
      applyRoomPreset,
      renamePlayer,
      triggerRescan,
      setSleepTimer,
      getPlayerAudioPrefs,
      setPlayerAudioPrefs,
      getAlbums,
      getAlbumTracks,
      getArtists,
      getGenres,
      getPlaylists,
      getPlaylistTracks,
      getFavorites,
      getMusicFolder,
      playFolderItem,
      getRadiosAndApps,
      getBrowseItems,
      playBrowseItem,
      searchLibrary,
      queueAlbum,
      playAlbumFromTrack,
      queueArtist,
      queueTrack,
      queuePlaylist,
      playFavorite,
      jumpToQueueIndex,
      removeQueueIndex,
      moveQueueItem,
      getQueueSlice,
      clearQueue,
      saveQueueAsPlaylist,
      setZoom,
      toggleMiniPlayer,
      avrDiscover,
      avrSetPower,
      avrSetVolume,
      avrVolumeStep,
      avrSetMute,
      avrSetInput,
      avrSetSoundMode,
      avrSetZone2Power,
      avrSetZone2Volume,
      avrSetZone2Mute,
      avrSetZone2Input,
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
