import type {
  AlbumQueryOptions,
  AppSettings,
  AvrState,
  DeepPartial,
  DiscoveredServer,
  LmsAlbum,
  LmsArtist,
  LmsConfig,
  LmsConnectionState,
  LmsFavorite,
  LmsGenre,
  LmsPlayer,
  LmsPlayerStatus,
  LmsPlaylist,
  LmsSearchResults,
  LmsTrack,
  PagedResult,
  PlaybackAction,
  QueueCommand,
  SqueezeliteStatus,
  TelnetEventMessage,
  UiView,
  WebviewSkin,
  WindowState,
} from '@shared/types';

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
}

export interface AppContextValue {
  // Core state
  settings: AppSettings;
  connection: LmsConnectionState;
  players: LmsPlayer[];
  activePlayerId: string | null;
  activePlayer: LmsPlayer | null;
  playerStatus: LmsPlayerStatus | null;
  interpolatedTime: number;
  squeezeliteStatus: SqueezeliteStatus;
  avrState: AvrState;
  windowState: WindowState;
  discoveredServers: DiscoveredServer[];
  isDiscovering: boolean;
  telnetLogs: TelnetEventMessage[];

  // UI state
  activeView: UiView;
  setActiveView: (view: UiView) => void;
  webviewSkin: WebviewSkin;
  setWebviewSkin: (skin: WebviewSkin) => void;
  webviewReloadToken: number;
  triggerReload: () => void;
  avrDrawerOpen: boolean;
  setAvrDrawerOpen: (open: boolean) => void;
  queueDrawerOpen: boolean;
  setQueueDrawerOpen: (open: boolean) => void;
  selectedAlbum: LmsAlbum | null;
  setSelectedAlbum: (album: LmsAlbum | null) => void;
  demoMode: boolean;
  setDemoMode: (enabled: boolean) => void;
  isElectron: boolean;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Actions
  updateSettings: (patch: DeepPartial<AppSettings>) => Promise<AppSettings>;
  resetSettings: () => Promise<AppSettings>;
  discoverServers: () => Promise<DiscoveredServer[]>;
  connectLms: (config?: Partial<LmsConfig>) => Promise<LmsConnectionState>;
  disconnectLms: () => Promise<void>;
  selectPlayer: (playerId: string) => Promise<void>;
  playbackControl: (action: PlaybackAction, playerId?: string) => Promise<void>;
  seek: (seconds: number, playerId?: string) => Promise<void>;
  setVolume: (volume: number, playerId?: string) => Promise<void>;
  adjustVolume: (delta: number, playerId?: string) => Promise<void>;
  setMute: (muted: boolean | 'toggle', playerId?: string) => Promise<void>;
  setPower: (power: boolean, playerId?: string) => Promise<void>;
  setShuffle: (mode: 0 | 1 | 2, playerId?: string) => Promise<void>;
  setRepeat: (mode: 0 | 1 | 2, playerId?: string) => Promise<void>;
  syncPlayers: (masterId: string, targetId: string) => Promise<void>;
  unsyncPlayer: (playerId: string) => Promise<void>;
  renamePlayer: (playerId: string, name: string) => Promise<void>;

  // Library & Queue actions (automatically serve Demo Mode when enabled)
  getAlbums: (options?: AlbumQueryOptions) => Promise<PagedResult<LmsAlbum>>;
  getAlbumTracks: (albumId: string) => Promise<LmsTrack[]>;
  getArtists: (start?: number, limit?: number, search?: string) => Promise<PagedResult<LmsArtist>>;
  getGenres: (start?: number, limit?: number) => Promise<PagedResult<LmsGenre>>;
  getPlaylists: (start?: number, limit?: number) => Promise<PagedResult<LmsPlaylist>>;
  getPlaylistTracks: (playlistId: string) => Promise<LmsTrack[]>;
  getFavorites: (itemId?: string) => Promise<LmsFavorite[]>;
  searchLibrary: (term: string, limit?: number) => Promise<LmsSearchResults>;
  queueAlbum: (albumId: string, cmd?: QueueCommand) => Promise<void>;
  queueArtist: (artistId: string, cmd?: QueueCommand) => Promise<void>;
  queueTrack: (trackId: string, cmd?: QueueCommand) => Promise<void>;
  queuePlaylist: (playlistId: string, cmd?: QueueCommand) => Promise<void>;
  playFavorite: (favoriteId: string, cmd?: QueueCommand) => Promise<void>;
  jumpToQueueIndex: (index: number) => Promise<void>;
  removeQueueIndex: (index: number) => Promise<void>;
  clearQueue: () => Promise<void>;
  saveQueueAsPlaylist: (name: string) => Promise<void>;

  // Zoom & AVR quick actions
  setZoom: (factor: number) => Promise<void>;
  avrSetPower: (on: boolean) => Promise<void>;
  avrSetVolume: (volume: number) => Promise<void>;
  avrVolumeStep: (direction: 'up' | 'down') => Promise<void>;
  avrSetMute: (muted: boolean | 'toggle') => Promise<void>;
  avrSetInput: (sourceCode: string) => Promise<void>;
  avrSetSoundMode: (modeCode: string) => Promise<void>;
  avrRefresh: () => Promise<void>;
}
