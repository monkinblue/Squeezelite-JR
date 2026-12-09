// ============================================================================
// Squeezelite-JR — Shared TypeScript Contract (Main <-> Preload <-> Renderer)
// ============================================================================

export type UiView = 'library' | 'playlists' | 'rooms' | 'settings' | 'webview';
export type SettingsTab = 'lms' | 'player' | 'windows' | 'wol' | 'avr';
export type WebviewSkin = 'material' | 'classic';
export type SleepPreventionMode = 'off' | 'while-playing' | 'always';
export type LmsConnectionStatus =
  | 'disconnected'
  | 'discovering'
  | 'connecting'
  | 'connected'
  | 'error';
export type PlaybackMode = 'play' | 'pause' | 'stop';
export type PlaybackAction = 'play' | 'pause' | 'toggle' | 'stop' | 'next' | 'prev';
export type QueueCommand = 'load' | 'add' | 'insert';
export type AlbumSortOption = 'album' | 'artflow' | 'new' | 'yearalbum' | 'random';

export type ShortcutAction =
  | 'reload'
  | 'open-settings'
  | 'toggle-fullscreen'
  | 'toggle-devtools'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'toggle-avr'
  | 'toggle-webview'
  | 'toggle-mini-player'
  | 'command-palette';

// ----------------------------------------------------------------------------
// Settings Schema
// ----------------------------------------------------------------------------

export interface LmsConfig {
  autoDiscover: boolean;
  host: string;
  httpPort: number;
  cliPort: number;
  useHttps: boolean;
  username: string;
  password: string;
  activePlayerId: string | null;
  webviewSkin: WebviewSkin;
}

export interface SqueezeliteConfig {
  enabled: boolean;
  autoStart: boolean;
  playerName: string;
  macAddress: string;
  outputDevice: string; // '' or 'default' or numeric device id from -l
  filterWdmKs: boolean;
  wasapiExclusive: boolean;
  latencyMs: number;
  streamBufferKb: number;
  outputBufferKb: number;
  idleTimeoutSec: number;
  extraArgs: string;
}

export interface AvrConfig {
  enabled: boolean;
  host: string;
  port: number;
  brand: 'denon' | 'marantz';
  maxVolume: number; // Denon scale 0..98 (80 = 0 dB)
  autoPowerOnPlay: boolean;
  autoInputOnPlay: string; // e.g. 'MPLAY', 'CD', 'NET', or ''
  routeCtrlVolumeToAvr: boolean;
  pollIntervalMs: number;
}

export interface WolConfig {
  enabled: boolean;
  macAddress: string;
  broadcastAddress: string;
  port: number;
  autoWakeOnStart: boolean;
}

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized: boolean;
}

export interface WindowsConfig {
  runInBackground: boolean;
  startMinimized: boolean;
  startWithWindows: boolean;
  globalMediaKeys: boolean;
  ctrlVolumeHotkeys: boolean;
  preventMonitorSleep: SleepPreventionMode;
  trackNotifications: boolean;
  trackNotificationsOnlyWhenUnfocused: boolean;
  zoomFactor: number; // 0.5 .. 2.0 (1.0 = 100%)
  windowBounds?: WindowBounds;
}

export interface RoomPreset {
  id: string;
  name: string;
  leaderId: string;
  memberIds: string[]; // All synced room IDs in this preset (including leaderId)
  createdAt: number;
}

export interface AppSettings {
  lms: LmsConfig;
  squeezelite: SqueezeliteConfig;
  avr: AvrConfig;
  wol: WolConfig;
  windows: WindowsConfig;
  roomPresets: RoomPreset[];
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? U[]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

// ----------------------------------------------------------------------------
// LMS Discovery, Connection & Data Models
// ----------------------------------------------------------------------------

export interface DiscoveredServer {
  ip: string;
  name: string;
  httpPort: number;
  cliPort: number;
  version: string;
  uuid: string;
  discoveredAt: number;
}

export interface LmsLibraryStats {
  totalTracks: number;
  totalAlbums: number;
  totalArtists: number;
  totalGenres: number;
  totalDuration: number;
  scanning: boolean;
  scanProgress?: string;
}

export interface LmsConnectionState {
  status: LmsConnectionStatus;
  host: string;
  httpPort: number;
  cliPort: number;
  useHttps: boolean;
  serverName: string;
  serverVersion: string;
  serverUuid: string;
  telnetConnected: boolean;
  error: string | null;
  lastUpdated: number;
  libraryStats: LmsLibraryStats | null;
  reconnecting?: boolean;
  reconnectAttempt?: number;
  nextRetryAt?: number | null;
}

export interface LmsPlayer {
  id: string; // MAC address e.g. aa:bb:cc:dd:ee:ff
  name: string;
  model: string;
  modelName: string;
  ip: string;
  connected: boolean;
  power: boolean;
  isPlaying: boolean;
  mode: PlaybackMode;
  volume: number; // 0..100
  muted: boolean;
  syncMaster: string | null;
  syncSlaves: string[];
  isLocal: boolean;
  canPowerOff: boolean;
}

export interface LmsTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  artistId?: string;
  genre?: string;
  year?: number;
  trackNumber?: number;
  discNumber?: number;
  duration: number; // seconds
  coverId?: string;
  artworkUrl?: string;
  bitrate?: string;
  sampleRate?: number;
  sampleSize?: number;
  type?: string; // flac, mp3, ogg, pcm, aac, etc.
  url?: string;
  playlistIndex?: number;
}

export interface LmsPlayerStatus {
  playerId: string;
  playerName: string;
  power: boolean;
  mode: PlaybackMode;
  time: number; // current position in seconds
  duration: number; // track length in seconds
  volume: number; // 0..100
  muted: boolean;
  shuffle: 0 | 1 | 2; // 0=off, 1=songs, 2=albums
  repeat: 0 | 1 | 2; // 0=off, 1=song, 2=playlist
  playlistTracks: number;
  playlistCurIndex: number;
  currentTrack: LmsTrack | null;
  queue: LmsTrack[];
  syncedWith: string[];
  rate: number;
  sleepRemainingSec?: number;
  updatedAt: number;
}

export interface PlayerAudioPrefs {
  transitionType: 0 | 1 | 2 | 3 | 4; // 0=None, 1=Crossfade, 2=Fade In, 3=Fade Out, 4=Fade In & Out
  transitionDuration: number; // seconds (0..30)
  replayGainMode: 0 | 1 | 2 | 3; // 0=Off, 1=Track Gain, 2=Album Gain, 3=Smart Gain
  syncVolume: boolean;
  digitalVolumeControl: boolean;
}

export interface LmsAlbum {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  year?: number;
  artworkTrackId?: string;
  artworkUrl?: string;
  trackCount?: number;
  compilation?: boolean;
}

export interface LmsArtist {
  id: string;
  name: string;
  albumCount?: number;
}

export interface LmsGenre {
  id: string;
  name: string;
  albumCount?: number;
}

export interface LmsPlaylist {
  id: string;
  name: string;
  url?: string;
  trackCount?: number;
}

export interface LmsFavorite {
  id: string;
  name: string;
  type: string;
  image?: string;
  hasItems: boolean;
  isAudio: boolean;
  url?: string;
}

export interface LmsFolderItem {
  id: string;
  name: string;
  type: 'folder' | 'track' | 'playlist' | 'unknown';
  url?: string;
}

export interface LmsRadioOrApp {
  id: string;
  name: string;
  cmd: string;
  icon?: string;
  kind: 'radio' | 'app';
  hasItems: boolean;
  isAudio: boolean;
  url?: string;
}

export interface LmsSearchResults {
  albums: LmsAlbum[];
  artists: LmsArtist[];
  tracks: LmsTrack[];
  playlists: LmsPlaylist[];
}

export interface AlbumQueryOptions {
  start?: number;
  limit?: number;
  sort?: AlbumSortOption;
  search?: string;
  artistId?: string;
  genreId?: string;
  year?: string;
}

export interface PagedResult<T> {
  items: T[];
  total: number;
}

export interface TelnetEventMessage {
  timestamp: number;
  raw: string;
  playerId?: string;
  command: string;
  args: string[];
}

// ----------------------------------------------------------------------------
// Managed Squeezelite Process & Audio Devices
// ----------------------------------------------------------------------------

export interface AudioOutputDevice {
  id: string;
  name: string;
  hostApi: string;
  rawLine: string;
  isWdmKs: boolean;
  isWasapi: boolean;
  isDirectSound: boolean;
  isAsio: boolean;
}

export interface SqueezeliteStatus {
  state: 'stopped' | 'starting' | 'running' | 'error';
  pid: number | null;
  binaryPath: string;
  binaryExists: boolean;
  commandLine: string[];
  startedAt: number | null;
  restartCount: number;
  lastError: string | null;
  logs: string[];
}

// ----------------------------------------------------------------------------
// Denon / Marantz AVR Network Control
// ----------------------------------------------------------------------------

export type AvrPowerState = 'ON' | 'STANDBY' | 'UNKNOWN';

export interface AvrOption {
  code: string;
  label: string;
}

export interface DiscoveredAvr {
  host: string;
  name: string;
  manufacturer: string;
  model: string;
  brand: 'denon' | 'marantz';
  location: string;
}

export interface AvrState {
  connected: boolean;
  host: string;
  port: number;
  brand: 'denon' | 'marantz';
  power: AvrPowerState;
  mainZonePower: AvrPowerState;
  volume: number; // Denon scale 0..98 (supports .5 steps)
  volumeDb: number; // -80.0 .. +18.0 dB
  maxVolume: number;
  muted: boolean;
  inputSource: string;
  soundMode: string;
  zone2Power: AvrPowerState;
  zone2Volume: number;
  zone2VolumeDb: number;
  zone2Muted: boolean;
  zone2InputSource: string;
  lastError: string | null;
  lastUpdated: number;
}

export const DENON_INPUT_SOURCES: readonly AvrOption[] = [
  { code: 'MPLAY', label: 'Media Player' },
  { code: 'CD', label: 'CD' },
  { code: 'NET', label: 'HEOS / Network' },
  { code: 'TV', label: 'TV Audio' },
  { code: 'BD', label: 'Blu-ray' },
  { code: 'DVD', label: 'DVD' },
  { code: 'SAT/CBL', label: 'CBL / SAT' },
  { code: 'GAME', label: 'Game' },
  { code: 'AUX1', label: 'AUX 1' },
  { code: 'AUX2', label: 'AUX 2' },
  { code: 'PHONO', label: 'Phono' },
  { code: 'TUNER', label: 'Tuner' },
  { code: 'BT', label: 'Bluetooth' },
] as const;

export const DENON_SOUND_MODES: readonly AvrOption[] = [
  { code: 'STEREO', label: 'Stereo' },
  { code: 'DIRECT', label: 'Direct' },
  { code: 'PURE DIRECT', label: 'Pure Direct' },
  { code: 'AUTO', label: 'Auto' },
  { code: 'MCH STEREO', label: 'Multi Ch Stereo' },
  { code: 'MOVIE', label: 'Movie' },
  { code: 'MUSIC', label: 'Music' },
  { code: 'GAME', label: 'Game' },
  { code: 'DOLBY DIGITAL', label: 'Dolby Surround' },
  { code: 'DTS SURROUND', label: 'DTS Neural:X' },
  { code: 'VIRTUAL', label: 'Virtual' },
] as const;

// ----------------------------------------------------------------------------
// Window, Notifications, Wake-on-LAN
// ----------------------------------------------------------------------------

export interface WindowState {
  isMaximized: boolean;
  isFullScreen: boolean;
  isMiniPlayer: boolean;
  zoomFactor: number;
}

export interface WolResult {
  ok: boolean;
  macAddress: string;
  broadcastTargets: string[];
  error?: string;
}

// ----------------------------------------------------------------------------
// Default Settings Factory
// ----------------------------------------------------------------------------

export const DEFAULT_APP_SETTINGS: AppSettings = {
  lms: {
    autoDiscover: true,
    host: '',
    httpPort: 9000,
    cliPort: 9090,
    useHttps: false,
    username: '',
    password: '',
    activePlayerId: null,
    webviewSkin: 'material',
  },
  squeezelite: {
    enabled: true,
    autoStart: true,
    playerName: 'Squeezelite-JR',
    macAddress: '',
    outputDevice: '',
    filterWdmKs: true,
    wasapiExclusive: false,
    latencyMs: 100,
    streamBufferKb: 2048,
    outputBufferKb: 3445,
    idleTimeoutSec: 5,
    extraArgs: '',
  },
  avr: {
    enabled: false,
    host: '',
    port: 23,
    brand: 'denon',
    maxVolume: 75,
    autoPowerOnPlay: false,
    autoInputOnPlay: 'MPLAY',
    routeCtrlVolumeToAvr: false,
    pollIntervalMs: 10000,
  },
  wol: {
    enabled: false,
    macAddress: '',
    broadcastAddress: '255.255.255.255',
    port: 9,
    autoWakeOnStart: false,
  },
  windows: {
    runInBackground: true,
    startMinimized: false,
    startWithWindows: false,
    globalMediaKeys: true,
    ctrlVolumeHotkeys: true,
    preventMonitorSleep: 'while-playing',
    trackNotifications: true,
    trackNotificationsOnlyWhenUnfocused: true,
    zoomFactor: 1.0,
  },
  roomPresets: [],
};

// ----------------------------------------------------------------------------
// IPC Channel Registry (Single Source of Truth)
// ----------------------------------------------------------------------------

export const IPC_CHANNELS = {
  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_RESET: 'settings:reset',

  // LMS Discovery & Connection
  LMS_DISCOVER: 'lms:discover',
  LMS_CONNECT: 'lms:connect',
  LMS_DISCONNECT: 'lms:disconnect',
  LMS_GET_CONNECTION_STATE: 'lms:get-connection-state',
  LMS_TEST_CONNECTION: 'lms:test-connection',
  LMS_GET_WEBVIEW_URL: 'lms:get-webview-url',
  LMS_SEND_TELNET_COMMAND: 'lms:send-telnet-command',
  LMS_FETCH_ARTWORK_DATA_URL: 'lms:fetch-artwork-data-url',

  // LMS Players & Playback
  LMS_GET_PLAYERS: 'lms:get-players',
  LMS_SET_ACTIVE_PLAYER: 'lms:set-active-player',
  LMS_GET_PLAYER_STATUS: 'lms:get-player-status',
  LMS_PLAYBACK_CONTROL: 'lms:playback-control',
  LMS_SEEK: 'lms:seek',
  LMS_SET_VOLUME: 'lms:set-volume',
  LMS_ADJUST_VOLUME: 'lms:adjust-volume',
  LMS_SET_MUTE: 'lms:set-mute',
  LMS_SET_POWER: 'lms:set-power',
  LMS_SET_SHUFFLE: 'lms:set-shuffle',
  LMS_SET_REPEAT: 'lms:set-repeat',
  LMS_SYNC_PLAYERS: 'lms:sync-players',
  LMS_UNSYNC_PLAYER: 'lms:unsync-player',
  LMS_RENAME_PLAYER: 'lms:rename-player',
  LMS_TRIGGER_RESCAN: 'lms:trigger-rescan',
  LMS_SET_SLEEP_TIMER: 'lms:set-sleep-timer',
  LMS_GET_PLAYER_AUDIO_PREFS: 'lms:get-player-audio-prefs',
  LMS_SET_PLAYER_AUDIO_PREFS: 'lms:set-player-audio-prefs',

  // LMS Queue & Library
  LMS_GET_ALBUMS: 'lms:get-albums',
  LMS_GET_ALBUM_TRACKS: 'lms:get-album-tracks',
  LMS_GET_ARTISTS: 'lms:get-artists',
  LMS_GET_GENRES: 'lms:get-genres',
  LMS_GET_PLAYLISTS: 'lms:get-playlists',
  LMS_GET_PLAYLIST_TRACKS: 'lms:get-playlist-tracks',
  LMS_GET_FAVORITES: 'lms:get-favorites',
  LMS_GET_MUSIC_FOLDER: 'lms:get-music-folder',
  LMS_PLAY_FOLDER_ITEM: 'lms:play-folder-item',
  LMS_GET_RADIOS_AND_APPS: 'lms:get-radios-and-apps',
  LMS_GET_BROWSE_ITEMS: 'lms:get-browse-items',
  LMS_PLAY_BROWSE_ITEM: 'lms:play-browse-item',
  LMS_SEARCH: 'lms:search',
  LMS_QUEUE_ALBUM: 'lms:queue-album',
  LMS_PLAY_ALBUM_FROM_TRACK: 'lms:play-album-from-track',
  LMS_QUEUE_ARTIST: 'lms:queue-artist',
  LMS_QUEUE_TRACK: 'lms:queue-track',
  LMS_QUEUE_PLAYLIST: 'lms:queue-playlist',
  LMS_PLAY_FAVORITE: 'lms:play-favorite',
  LMS_JUMP_TO_QUEUE_INDEX: 'lms:jump-to-queue-index',
  LMS_REMOVE_QUEUE_INDEX: 'lms:remove-queue-index',
  LMS_MOVE_QUEUE_ITEM: 'lms:move-queue-item',
  LMS_GET_QUEUE_SLICE: 'lms:get-queue-slice',
  LMS_CLEAR_QUEUE: 'lms:clear-queue',
  LMS_SAVE_QUEUE_AS_PLAYLIST: 'lms:save-queue-as-playlist',

  // Squeezelite Local Player
  SQUEEZELITE_LIST_DEVICES: 'squeezelite:list-devices',
  SQUEEZELITE_GET_STATUS: 'squeezelite:get-status',
  SQUEEZELITE_START: 'squeezelite:start',
  SQUEEZELITE_STOP: 'squeezelite:stop',
  SQUEEZELITE_RESTART: 'squeezelite:restart',

  // Denon / Marantz AVR
  AVR_GET_STATE: 'avr:get-state',
  AVR_DISCOVER: 'avr:discover',
  AVR_CONNECT: 'avr:connect',
  AVR_DISCONNECT: 'avr:disconnect',
  AVR_REFRESH: 'avr:refresh',
  AVR_SET_POWER: 'avr:set-power',
  AVR_SET_VOLUME: 'avr:set-volume',
  AVR_VOLUME_STEP: 'avr:volume-step',
  AVR_SET_MUTE: 'avr:set-mute',
  AVR_SET_INPUT: 'avr:set-input',
  AVR_SET_SOUND_MODE: 'avr:set-sound-mode',
  AVR_SET_ZONE2_POWER: 'avr:set-zone2-power',
  AVR_SET_ZONE2_VOLUME: 'avr:set-zone2-volume',
  AVR_SET_ZONE2_MUTE: 'avr:set-zone2-mute',
  AVR_SET_ZONE2_INPUT: 'avr:set-zone2-input',
  AVR_SEND_RAW: 'avr:send-raw',

  // Wake-on-LAN & Native Windows
  WOL_SEND: 'wol:send',
  SYSTEM_TEST_NOTIFICATION: 'system:test-notification',
  SYSTEM_GET_APP_INFO: 'system:get-app-info',

  // Window & Zoom
  WINDOW_GET_STATE: 'window:get-state',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE_TOGGLE: 'window:maximize-toggle',
  WINDOW_CLOSE: 'window:close',
  WINDOW_SET_FULLSCREEN: 'window:set-fullscreen',
  WINDOW_TOGGLE_MINI_PLAYER: 'window:toggle-mini-player',
  WINDOW_TOGGLE_DEVTOOLS: 'window:toggle-devtools',
  WINDOW_SET_ZOOM: 'window:set-zoom',

  // Main -> Renderer Push Events
  EVENT_SETTINGS_CHANGED: 'event:settings-changed',
  EVENT_LMS_CONNECTION_CHANGED: 'event:lms-connection-changed',
  EVENT_LMS_PLAYERS_CHANGED: 'event:lms-players-changed',
  EVENT_LMS_STATUS_CHANGED: 'event:lms-status-changed',
  EVENT_LMS_TELNET_LOG: 'event:lms-telnet-log',
  EVENT_SQUEEZELITE_STATUS_CHANGED: 'event:squeezelite-status-changed',
  EVENT_AVR_STATE_CHANGED: 'event:avr-state-changed',
  EVENT_WINDOW_STATE_CHANGED: 'event:window-state-changed',
  EVENT_SHORTCUT_TRIGGERED: 'event:shortcut-triggered',
} as const;

export type Unsubscribe = () => void;

// ----------------------------------------------------------------------------
// Preload Bridge Interface Exposed on window.squeezeliteJr
// ----------------------------------------------------------------------------

export interface SqueezeliteJrApi {
  settings: {
    get: () => Promise<AppSettings>;
    update: (patch: DeepPartial<AppSettings>) => Promise<AppSettings>;
    reset: () => Promise<AppSettings>;
    onChanged: (cb: (settings: AppSettings) => void) => Unsubscribe;
  };
  lms: {
    discover: (timeoutMs?: number) => Promise<DiscoveredServer[]>;
    connect: (config?: Partial<LmsConfig>) => Promise<LmsConnectionState>;
    disconnect: () => Promise<void>;
    getConnectionState: () => Promise<LmsConnectionState>;
    testConnection: (config: Partial<LmsConfig>) => Promise<{
      ok: boolean;
      serverName?: string;
      version?: string;
      playerCount?: number;
      error?: string;
    }>;
    getWebviewUrl: (skin?: WebviewSkin) => Promise<string | null>;
    sendTelnetCommand: (command: string) => Promise<string>;
    fetchArtworkDataUrl: (url: string) => Promise<string | null>;

    getPlayers: (forceRefresh?: boolean) => Promise<LmsPlayer[]>;
    setActivePlayer: (playerId: string | null) => Promise<LmsPlayerStatus | null>;
    getPlayerStatus: (playerId?: string) => Promise<LmsPlayerStatus | null>;
    playbackControl: (action: PlaybackAction, playerId?: string) => Promise<void>;
    seek: (seconds: number, playerId?: string) => Promise<void>;
    setVolume: (volume: number, playerId?: string) => Promise<void>;
    adjustVolume: (delta: number, playerId?: string) => Promise<void>;
    setMute: (muted: boolean | 'toggle', playerId?: string) => Promise<void>;
    setPower: (power: boolean, playerId?: string) => Promise<void>;
    setShuffle: (mode: 0 | 1 | 2, playerId?: string) => Promise<void>;
    setRepeat: (mode: 0 | 1 | 2, playerId?: string) => Promise<void>;
    syncPlayers: (leaderPlayerId: string, joiningPlayerId: string) => Promise<void>;
    unsyncPlayer: (playerId: string) => Promise<void>;
    renamePlayer: (playerId: string, name: string) => Promise<void>;
    triggerRescan: (mode: 'rescan' | 'wipecache') => Promise<void>;
    setSleepTimer: (seconds: number, playerId?: string) => Promise<void>;
    getPlayerAudioPrefs: (playerId?: string) => Promise<PlayerAudioPrefs>;
    setPlayerAudioPrefs: (
      patch: Partial<PlayerAudioPrefs>,
      playerId?: string,
    ) => Promise<PlayerAudioPrefs>;

    getAlbums: (options?: AlbumQueryOptions) => Promise<PagedResult<LmsAlbum>>;
    getAlbumTracks: (albumId: string) => Promise<LmsTrack[]>;
    getArtists: (start?: number, limit?: number, search?: string) => Promise<PagedResult<LmsArtist>>;
    getGenres: (start?: number, limit?: number) => Promise<PagedResult<LmsGenre>>;
    getPlaylists: (start?: number, limit?: number) => Promise<PagedResult<LmsPlaylist>>;
    getPlaylistTracks: (playlistId: string) => Promise<LmsTrack[]>;
    getFavorites: (itemId?: string) => Promise<LmsFavorite[]>;
    getMusicFolder: (folderId?: string) => Promise<LmsFolderItem[]>;
    playFolderItem: (
      item: LmsFolderItem,
      cmd?: QueueCommand,
      playerId?: string,
    ) => Promise<void>;
    getRadiosAndApps: () => Promise<LmsRadioOrApp[]>;
    getBrowseItems: (cmd: string, itemId?: string) => Promise<LmsRadioOrApp[]>;
    playBrowseItem: (cmd: string, itemId: string, playerId?: string) => Promise<void>;
    search: (term: string, limit?: number) => Promise<LmsSearchResults>;

    queueAlbum: (albumId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
    playAlbumFromTrack: (
      albumId: string,
      trackIndex: number,
      playerId?: string,
    ) => Promise<void>;
    queueArtist: (artistId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
    queueTrack: (trackId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
    queuePlaylist: (playlistId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
    playFavorite: (favoriteId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
    jumpToQueueIndex: (index: number, playerId?: string) => Promise<void>;
    removeQueueIndex: (index: number, playerId?: string) => Promise<void>;
    moveQueueItem: (fromIndex: number, toIndex: number, playerId?: string) => Promise<void>;
    getQueueSlice: (start: number, limit: number, playerId?: string) => Promise<LmsTrack[]>;
    clearQueue: (playerId?: string) => Promise<void>;
    saveQueueAsPlaylist: (name: string, playerId?: string) => Promise<void>;

    onConnectionChanged: (cb: (state: LmsConnectionState) => void) => Unsubscribe;
    onPlayersChanged: (cb: (players: LmsPlayer[]) => void) => Unsubscribe;
    onStatusChanged: (cb: (status: LmsPlayerStatus | null) => void) => Unsubscribe;
    onTelnetLog: (cb: (entry: TelnetEventMessage) => void) => Unsubscribe;
  };
  squeezelite: {
    listDevices: (includeWdmKs?: boolean) => Promise<AudioOutputDevice[]>;
    getStatus: () => Promise<SqueezeliteStatus>;
    start: () => Promise<SqueezeliteStatus>;
    stop: () => Promise<SqueezeliteStatus>;
    restart: () => Promise<SqueezeliteStatus>;
    onStatusChanged: (cb: (status: SqueezeliteStatus) => void) => Unsubscribe;
  };
  avr: {
    getState: () => Promise<AvrState>;
    discover: (timeoutMs?: number) => Promise<DiscoveredAvr[]>;
    connect: (host?: string, port?: number) => Promise<AvrState>;
    disconnect: () => Promise<AvrState>;
    refresh: () => Promise<AvrState>;
    setPower: (on: boolean) => Promise<AvrState>;
    setVolume: (volume: number) => Promise<AvrState>;
    volumeStep: (direction: 'up' | 'down') => Promise<AvrState>;
    setMute: (muted: boolean | 'toggle') => Promise<AvrState>;
    setInput: (sourceCode: string) => Promise<AvrState>;
    setSoundMode: (modeCode: string) => Promise<AvrState>;
    setZone2Power: (on: boolean) => Promise<AvrState>;
    setZone2Volume: (volume: number) => Promise<AvrState>;
    setZone2Mute: (muted: boolean | 'toggle') => Promise<AvrState>;
    setZone2Input: (sourceCode: string) => Promise<AvrState>;
    sendRaw: (command: string) => Promise<string>;
    onStateChanged: (cb: (state: AvrState) => void) => Unsubscribe;
  };
  wol: {
    send: (macAddress?: string, broadcastAddress?: string, port?: number) => Promise<WolResult>;
  };
  system: {
    testNotification: () => Promise<boolean>;
    getAppInfo: () => Promise<{
      name: string;
      version: string;
      electronVersion: string;
      platform: string;
      arch: string;
    }>;
  };
  window: {
    getState: () => Promise<WindowState>;
    minimize: () => Promise<void>;
    toggleMaximize: () => Promise<void>;
    close: () => Promise<void>;
    setFullScreen: (fullScreen?: boolean) => Promise<void>;
    toggleMiniPlayer: (enabled?: boolean) => Promise<WindowState>;
    toggleDevTools: () => Promise<void>;
    setZoom: (zoomFactor: number) => Promise<number>;
    onStateChanged: (cb: (state: WindowState) => void) => Unsubscribe;
    onShortcut: (cb: (action: ShortcutAction) => void) => Unsubscribe;
  };
}
