import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  IPC_CHANNELS,
  type AlbumQueryOptions,
  type AppSettings,
  type AvrState,
  type DeepPartial,
  type LmsConfig,
  type LmsConnectionState,
  type LmsFolderItem,
  type LmsPlayer,
  type LmsPlayerStatus,
  type PlaybackAction,
  type PlayerAudioPrefs,
  type QueueCommand,
  type ShortcutAction,
  type SqueezeliteJrApi,
  type SqueezeliteStatus,
  type TelnetEventMessage,
  type Unsubscribe,
  type WebviewSkin,
  type WindowState,
} from '../src/shared/types';

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: T) => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: SqueezeliteJrApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch: DeepPartial<AppSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    reset: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_RESET),
    onChanged: (cb) => subscribe<AppSettings>(IPC_CHANNELS.EVENT_SETTINGS_CHANGED, cb),
  },

  lms: {
    discover: (timeoutMs?: number) => ipcRenderer.invoke(IPC_CHANNELS.LMS_DISCOVER, timeoutMs),
    connect: (config?: Partial<LmsConfig>) => ipcRenderer.invoke(IPC_CHANNELS.LMS_CONNECT, config),
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.LMS_DISCONNECT),
    getConnectionState: () => ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_CONNECTION_STATE),
    testConnection: (config: Partial<LmsConfig>) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_TEST_CONNECTION, config),
    getWebviewUrl: (skin?: WebviewSkin) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_WEBVIEW_URL, skin),
    sendTelnetCommand: (command: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SEND_TELNET_COMMAND, command),
    fetchArtworkDataUrl: (url: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_FETCH_ARTWORK_DATA_URL, url),

    getPlayers: (forceRefresh?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_PLAYERS, forceRefresh),
    setActivePlayer: (playerId: string | null) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_ACTIVE_PLAYER, playerId),
    getPlayerStatus: (playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_PLAYER_STATUS, playerId),
    playbackControl: (action: PlaybackAction, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_PLAYBACK_CONTROL, action, playerId),
    seek: (seconds: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SEEK, seconds, playerId),
    setVolume: (volume: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_VOLUME, volume, playerId),
    adjustVolume: (delta: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_ADJUST_VOLUME, delta, playerId),
    setMute: (muted: boolean | 'toggle', playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_MUTE, muted, playerId),
    setPower: (power: boolean, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_POWER, power, playerId),
    setShuffle: (mode: 0 | 1 | 2, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_SHUFFLE, mode, playerId),
    setRepeat: (mode: 0 | 1 | 2, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_REPEAT, mode, playerId),
    syncPlayers: (leaderPlayerId: string, joiningPlayerId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SYNC_PLAYERS, leaderPlayerId, joiningPlayerId),
    unsyncPlayer: (playerId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_UNSYNC_PLAYER, playerId),
    renamePlayer: (playerId: string, name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_RENAME_PLAYER, playerId, name),
    triggerRescan: (mode: 'rescan' | 'wipecache') =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_TRIGGER_RESCAN, mode),
    setSleepTimer: (seconds: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_SLEEP_TIMER, seconds, playerId),
    getPlayerAudioPrefs: (playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_PLAYER_AUDIO_PREFS, playerId),
    setPlayerAudioPrefs: (patch: Partial<PlayerAudioPrefs>, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SET_PLAYER_AUDIO_PREFS, patch, playerId),

    getAlbums: (options?: AlbumQueryOptions) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_ALBUMS, options),
    getAlbumTracks: (albumId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_ALBUM_TRACKS, albumId),
    getArtists: (start?: number, limit?: number, search?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_ARTISTS, start, limit, search),
    getGenres: (start?: number, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_GENRES, start, limit),
    getPlaylists: (start?: number, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_PLAYLISTS, start, limit),
    getPlaylistTracks: (playlistId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_PLAYLIST_TRACKS, playlistId),
    getFavorites: (itemId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_FAVORITES, itemId),
    getMusicFolder: (folderId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_MUSIC_FOLDER, folderId),
    playFolderItem: (item: LmsFolderItem, cmd?: QueueCommand, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_PLAY_FOLDER_ITEM, item, cmd, playerId),
    getRadiosAndApps: () => ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_RADIOS_AND_APPS),
    getBrowseItems: (cmd: string, itemId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_BROWSE_ITEMS, cmd, itemId),
    playBrowseItem: (cmd: string, itemId: string, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_PLAY_BROWSE_ITEM, cmd, itemId, playerId),
    search: (term: string, limit?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SEARCH, term, limit),

    queueAlbum: (albumId: string, cmd?: QueueCommand, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_QUEUE_ALBUM, albumId, cmd, playerId),
    playAlbumFromTrack: (albumId: string, trackIndex: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_PLAY_ALBUM_FROM_TRACK, albumId, trackIndex, playerId),
    queueArtist: (artistId: string, cmd?: QueueCommand, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_QUEUE_ARTIST, artistId, cmd, playerId),
    queueTrack: (trackId: string, cmd?: QueueCommand, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_QUEUE_TRACK, trackId, cmd, playerId),
    queuePlaylist: (playlistId: string, cmd?: QueueCommand, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_QUEUE_PLAYLIST, playlistId, cmd, playerId),
    playFavorite: (favoriteId: string, cmd?: QueueCommand, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_PLAY_FAVORITE, favoriteId, cmd, playerId),
    jumpToQueueIndex: (index: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_JUMP_TO_QUEUE_INDEX, index, playerId),
    removeQueueIndex: (index: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_REMOVE_QUEUE_INDEX, index, playerId),
    moveQueueItem: (fromIndex: number, toIndex: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_MOVE_QUEUE_ITEM, fromIndex, toIndex, playerId),
    getQueueSlice: (start: number, limit: number, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_GET_QUEUE_SLICE, start, limit, playerId),
    clearQueue: (playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_CLEAR_QUEUE, playerId),
    saveQueueAsPlaylist: (name: string, playerId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LMS_SAVE_QUEUE_AS_PLAYLIST, name, playerId),

    onConnectionChanged: (cb) =>
      subscribe<LmsConnectionState>(IPC_CHANNELS.EVENT_LMS_CONNECTION_CHANGED, cb),
    onPlayersChanged: (cb) =>
      subscribe<LmsPlayer[]>(IPC_CHANNELS.EVENT_LMS_PLAYERS_CHANGED, cb),
    onStatusChanged: (cb) =>
      subscribe<LmsPlayerStatus | null>(IPC_CHANNELS.EVENT_LMS_STATUS_CHANGED, cb),
    onTelnetLog: (cb) =>
      subscribe<TelnetEventMessage>(IPC_CHANNELS.EVENT_LMS_TELNET_LOG, cb),
  },

  squeezelite: {
    listDevices: (includeWdmKs?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.SQUEEZELITE_LIST_DEVICES, includeWdmKs),
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SQUEEZELITE_GET_STATUS),
    start: () => ipcRenderer.invoke(IPC_CHANNELS.SQUEEZELITE_START),
    stop: () => ipcRenderer.invoke(IPC_CHANNELS.SQUEEZELITE_STOP),
    restart: () => ipcRenderer.invoke(IPC_CHANNELS.SQUEEZELITE_RESTART),
    onStatusChanged: (cb) =>
      subscribe<SqueezeliteStatus>(IPC_CHANNELS.EVENT_SQUEEZELITE_STATUS_CHANGED, cb),
  },

  avr: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.AVR_GET_STATE),
    discover: (timeoutMs?: number) => ipcRenderer.invoke(IPC_CHANNELS.AVR_DISCOVER, timeoutMs),
    connect: (host?: string, port?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.AVR_CONNECT, host, port),
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.AVR_DISCONNECT),
    refresh: () => ipcRenderer.invoke(IPC_CHANNELS.AVR_REFRESH),
    setPower: (on: boolean) => ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_POWER, on),
    setVolume: (volume: number) => ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_VOLUME, volume),
    volumeStep: (direction: 'up' | 'down') =>
      ipcRenderer.invoke(IPC_CHANNELS.AVR_VOLUME_STEP, direction),
    setMute: (muted: boolean | 'toggle') => ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_MUTE, muted),
    setInput: (sourceCode: string) => ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_INPUT, sourceCode),
    setSoundMode: (modeCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_SOUND_MODE, modeCode),
    setZone2Power: (on: boolean) => ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_ZONE2_POWER, on),
    setZone2Volume: (volume: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_ZONE2_VOLUME, volume),
    setZone2Mute: (muted: boolean | 'toggle') =>
      ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_ZONE2_MUTE, muted),
    setZone2Input: (sourceCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.AVR_SET_ZONE2_INPUT, sourceCode),
    sendRaw: (command: string) => ipcRenderer.invoke(IPC_CHANNELS.AVR_SEND_RAW, command),
    onStateChanged: (cb) => subscribe<AvrState>(IPC_CHANNELS.EVENT_AVR_STATE_CHANGED, cb),
  },

  wol: {
    send: (macAddress?: string, broadcastAddress?: string, port?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.WOL_SEND, macAddress, broadcastAddress, port),
  },

  system: {
    testNotification: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_TEST_NOTIFICATION),
    getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_GET_APP_INFO),
  },

  window: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_STATE),
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    setFullScreen: (fullScreen?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_FULLSCREEN, fullScreen),
    toggleMiniPlayer: (enabled?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MINI_PLAYER, enabled),
    toggleDevTools: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_DEVTOOLS),
    setZoom: (zoomFactor: number) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_ZOOM, zoomFactor),
    onStateChanged: (cb) => subscribe<WindowState>(IPC_CHANNELS.EVENT_WINDOW_STATE_CHANGED, cb),
    onShortcut: (cb) => subscribe<ShortcutAction>(IPC_CHANNELS.EVENT_SHORTCUT_TRIGGERED, cb),
  },
};

contextBridge.exposeInMainWorld('squeezeliteJr', api);
