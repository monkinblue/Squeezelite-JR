import { EventEmitter } from 'node:events';
import {
  DEFAULT_APP_SETTINGS,
  type AlbumQueryOptions,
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
  type PlaybackMode,
  type PlayerAudioPrefs,
  type QueueCommand,
  type TelnetEventMessage,
  type WebviewSkin,
} from '../../src/shared/types';
import { discoverLmsServers } from './discovery';
import { LmsJsonRpcClient } from './lmsJsonRpc';
import { LmsTelnetClient } from './lmsTelnet';
import { normalizeMacAddress } from './wol';

export interface LmsConnectionTestResult {
  ok: boolean;
  serverName?: string;
  version?: string;
  playerCount?: number;
  error?: string;
}

export interface LmsNewTrackEvent {
  player: LmsPlayer;
  track: LmsTrack;
}

const POLL_STATUS_PLAYING_MS = 2500;
const POLL_STATUS_IDLE_MS = 5000;
const POLL_PLAYERS_MS = 10000;
const TELNET_DIRTY_DEBOUNCE_MS = 150;
const MAX_CONSECUTIVE_POLL_FAILURES = 3;
const INITIAL_RECONNECT_DELAY_MS = 3000;
const MAX_RECONNECT_DELAY_MS = 30000;

export function computeReconnectDelayMs(attempt: number): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  return Math.min(
    MAX_RECONNECT_DELAY_MS,
    INITIAL_RECONNECT_DELAY_MS * Math.pow(2, safeAttempt - 1),
  );
}

function buildTrackFingerprint(track: LmsTrack): string {
  return [track.id, track.title, track.artist, track.album].join('\u0000');
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * High-level coordinator combining LMS JSON-RPC (HTTP/HTTPS), SlimProto UDP auto-discovery,
 * persistent Telnet CLI event streaming (port 9090), smart adaptive polling, and track/playback
 * change detection.
 */
export class LmsManager extends EventEmitter {
  private config: LmsConfig;
  private readonly rpc: LmsJsonRpcClient;
  private readonly telnet: LmsTelnetClient;

  private connectionState: LmsConnectionState;
  private players: LmsPlayer[] = [];
  private activePlayerId: string | null = null;
  private activePlayerStatus: LmsPlayerStatus | null = null;
  private localPlayerMac: string | null = null;

  private lastNotifiedTrackKey: string | null = null;
  private lastPlaybackMode: PlaybackMode | null = null;

  private statusPollTimer: NodeJS.Timeout | null = null;
  private playersPollTimer: NodeJS.Timeout | null = null;
  private dirtyDebounceTimer: NodeJS.Timeout | null = null;
  private playersDirtyDebounceTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  private pollingActive = false;
  private autoReconnectAllowed = false;
  private reconnectAttempt = 0;
  private consecutivePollFailures = 0;
  private connectSeq = 0;
  private statusSeq = 0;
  private disposed = false;

  constructor(initialConfig?: Partial<LmsConfig>) {
    super();

    this.config = {
      ...DEFAULT_APP_SETTINGS.lms,
      ...initialConfig,
    };
    this.activePlayerId = this.config.activePlayerId;

    this.rpc = new LmsJsonRpcClient(this.config);
    this.telnet = new LmsTelnetClient();
    this.telnet.configure({
      host: this.config.host,
      port: this.config.cliPort,
      username: this.config.username,
      password: this.config.password,
    });

    this.connectionState = {
      status: 'disconnected',
      host: this.config.host,
      httpPort: this.config.httpPort,
      cliPort: this.config.cliPort,
      useHttps: this.config.useHttps,
      serverName: '',
      serverVersion: '',
      serverUuid: '',
      telnetConnected: false,
      error: null,
      lastUpdated: Date.now(),
      libraryStats: null,
      reconnecting: false,
      reconnectAttempt: 0,
      nextRetryAt: null,
    };

    this.wireTelnetEvents();
  }

  // --------------------------------------------------------------------------
  // Configuration & Lifecycle
  // --------------------------------------------------------------------------

  setUseArtworkProxy(enabled: boolean): void {
    this.rpc.setUseArtworkProxy(enabled);
  }

  getArtworkRequestHeaders(targetUrl: string): Record<string, string> {
    return this.rpc.getArtworkRequestHeaders(targetUrl);
  }

  setLocalPlayerMac(mac: string | null): void {
    this.localPlayerMac = mac ? normalizeMacAddress(mac) : null;

    if (this.players.length > 0) {
      let changed = false;
      this.players = this.players.map((player) => {
        const playerMac = normalizeMacAddress(player.id);
        const isLocal = Boolean(
          this.localPlayerMac && playerMac && this.localPlayerMac === playerMac,
        );
        if (player.isLocal !== isLocal) {
          changed = true;
          return { ...player, isLocal };
        }
        return player;
      });

      if (changed) {
        this.emit('playersChanged', this.getPlayers());
      }

      if (!this.activePlayerId) {
        const localPlayer = this.players.find((p) => p.isLocal);
        if (localPlayer) {
          this.activePlayerId = localPlayer.id;
          void this.refreshActiveStatus();
        }
      }
    }
  }

  configure(config: Partial<LmsConfig>): void {
    this.config = {
      ...this.config,
      ...config,
    };

    if (config.activePlayerId !== undefined) {
      this.activePlayerId = config.activePlayerId;
    }

    this.rpc.updateConfig(this.config);
    this.telnet.configure({
      host: this.config.host,
      port: this.config.cliPort,
      username: this.config.username,
      password: this.config.password,
    });
  }

  async connect(
    overrideConfig?: Partial<LmsConfig>,
    options?: { isAutoRetry?: boolean },
  ): Promise<LmsConnectionState> {
    if (this.disposed) {
      return this.getConnectionState();
    }

    const seq = ++this.connectSeq;
    this.clearReconnectTimer();
    this.stopPolling();
    this.telnet.disconnect();

    if (overrideConfig) {
      this.configure(overrideConfig);
    }

    if (!options?.isAutoRetry) {
      this.reconnectAttempt = 0;
    }

    this.autoReconnectAllowed = Boolean(this.config.host.trim() || this.config.autoDiscover);

    if (!this.config.host.trim() && this.config.autoDiscover) {
      this.updateConnectionState({
        status: 'discovering',
        error: null,
        reconnecting: Boolean(options?.isAutoRetry),
      });

      const found = await discoverLmsServers();
      if (seq !== this.connectSeq || this.disposed) {
        return this.getConnectionState();
      }

      if (found.length === 0) {
        this.updateConnectionState({
          status: 'error',
          telnetConnected: false,
          error: 'No Lyrion Music Server found on the local network',
        });
        this.scheduleReconnect();
        return this.getConnectionState();
      }

      const primary = found[0];
      this.configure({
        host: primary.ip,
        httpPort: primary.httpPort,
        cliPort: primary.cliPort,
      });
    }

    if (!this.config.host.trim()) {
      this.autoReconnectAllowed = false;
      this.updateConnectionState({
        status: 'disconnected',
        host: '',
        telnetConnected: false,
        error: 'No LMS server host configured',
        reconnecting: false,
        reconnectAttempt: 0,
        nextRetryAt: null,
      });
      return this.getConnectionState();
    }

    this.updateConnectionState({
      status: 'connecting',
      host: this.config.host,
      httpPort: this.config.httpPort,
      cliPort: this.config.cliPort,
      useHttps: this.config.useHttps,
      telnetConnected: false,
      error: null,
      reconnecting: Boolean(options?.isAutoRetry),
    });

    try {
      const serverStatus = await this.rpc.getServerStatus(this.localPlayerMac ?? undefined);
      if (seq !== this.connectSeq || this.disposed) {
        return this.getConnectionState();
      }

      this.consecutivePollFailures = 0;
      this.reconnectAttempt = 0;
      this.clearReconnectTimer();
      this.players = serverStatus.players;
      this.reconcileActivePlayer();

      this.updateConnectionState({
        status: 'connected',
        host: this.config.host,
        httpPort: this.config.httpPort,
        cliPort: this.config.cliPort,
        useHttps: this.config.useHttps,
        serverName: serverStatus.serverName,
        serverVersion: serverStatus.serverVersion,
        serverUuid: serverStatus.serverUuid,
        libraryStats: serverStatus.libraryStats,
        error: null,
        reconnecting: false,
        reconnectAttempt: 0,
        nextRetryAt: null,
      });

      this.emit('playersChanged', this.getPlayers());

      await this.refreshActiveStatus();
      if (seq !== this.connectSeq || this.disposed) {
        return this.getConnectionState();
      }

      this.telnet.connect({
        host: this.config.host,
        port: this.config.cliPort,
        username: this.config.username,
        password: this.config.password,
      });

      this.startPolling();
      return this.getConnectionState();
    } catch (err) {
      if (seq !== this.connectSeq || this.disposed) {
        return this.getConnectionState();
      }

      this.updateConnectionState({
        status: 'error',
        telnetConnected: false,
        error: getErrorMessage(err),
      });
      this.scheduleReconnect();
      return this.getConnectionState();
    }
  }

  async disconnect(): Promise<void> {
    this.autoReconnectAllowed = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.connectSeq += 1;
    this.statusSeq += 1;
    this.stopPolling();
    this.telnet.disconnect();

    this.players = [];
    this.activePlayerStatus = null;
    this.lastNotifiedTrackKey = null;
    this.lastPlaybackMode = null;
    this.consecutivePollFailures = 0;

    this.updateConnectionState({
      status: 'disconnected',
      telnetConnected: false,
      error: null,
      reconnecting: false,
      reconnectAttempt: 0,
      nextRetryAt: null,
    });

    this.emit('playersChanged', []);
    this.emit('statusChanged', null);
  }

  async discover(timeoutMs = 2500): Promise<DiscoveredServer[]> {
    return discoverLmsServers(timeoutMs);
  }

  async testConnection(config: Partial<LmsConfig>): Promise<LmsConnectionTestResult> {
    const merged: LmsConfig = {
      ...this.config,
      ...config,
    };
    if (!merged.host.trim()) {
      return { ok: false, error: 'Host address is required' };
    }

    const probeClient = new LmsJsonRpcClient(merged, 5000);
    try {
      const status = await probeClient.getServerStatus(this.localPlayerMac ?? undefined);
      return {
        ok: true,
        serverName: status.serverName,
        version: status.serverVersion,
        playerCount: status.players.length,
      };
    } catch (err) {
      return {
        ok: false,
        error: getErrorMessage(err),
      };
    }
  }

  getConnectionState(): LmsConnectionState {
    return { ...this.connectionState };
  }

  getWebviewUrl(skin?: WebviewSkin): string | null {
    const baseUrl = this.rpc.getBaseUrl();
    if (!baseUrl) {
      return null;
    }
    const targetSkin = skin ?? this.config.webviewSkin ?? 'material';
    if (targetSkin === 'classic') {
      return `${baseUrl}/`;
    }
    const playerParam = this.activePlayerId
      ? `?player=${encodeURIComponent(this.activePlayerId)}`
      : '';
    return `${baseUrl}/material/${playerParam}`;
  }

  getPlayers(): LmsPlayer[] {
    return this.players.map((p) => ({ ...p, syncSlaves: [...p.syncSlaves] }));
  }

  getActivePlayerId(): string | null {
    return this.activePlayerId;
  }

  getActivePlayerStatus(): LmsPlayerStatus | null {
    return this.activePlayerStatus;
  }

  async setActivePlayer(playerId: string | null): Promise<LmsPlayerStatus | null> {
    this.activePlayerId = playerId;
    this.config.activePlayerId = playerId;
    this.lastNotifiedTrackKey = null;
    this.lastPlaybackMode = null;

    if (!playerId) {
      this.statusSeq += 1;
      this.activePlayerStatus = null;
      this.emit('statusChanged', null);
      return null;
    }

    return this.refreshActiveStatus();
  }

  async getPlayerStatus(playerId?: string): Promise<LmsPlayerStatus | null> {
    const targetId = playerId ?? this.activePlayerId;
    if (!targetId || !this.config.host.trim()) {
      return null;
    }
    if (targetId === this.activePlayerId) {
      return this.refreshActiveStatus();
    }
    return this.rpc.getPlayerStatus(targetId);
  }

  async refreshAll(): Promise<void> {
    if (this.disposed || !this.config.host.trim()) {
      return;
    }

    try {
      const serverStatus = await this.rpc.getServerStatus(this.localPlayerMac ?? undefined);
      if (this.disposed) {
        return;
      }

      this.consecutivePollFailures = 0;
      this.players = serverStatus.players;
      this.reconcileActivePlayer();

      this.updateConnectionState({
        status: 'connected',
        serverName: serverStatus.serverName,
        serverVersion: serverStatus.serverVersion,
        serverUuid: serverStatus.serverUuid,
        libraryStats: serverStatus.libraryStats,
        error: null,
      });

      this.emit('playersChanged', this.getPlayers());
      await this.refreshActiveStatus();
    } catch (err) {
      this.handlePollError(err);
    }
  }

  async refreshActiveStatus(): Promise<LmsPlayerStatus | null> {
    if (this.disposed || !this.config.host.trim()) {
      return null;
    }

    const playerId = this.activePlayerId;
    if (!playerId) {
      if (this.activePlayerStatus !== null) {
        this.activePlayerStatus = null;
        this.emit('statusChanged', null);
      }
      return null;
    }

    const seq = ++this.statusSeq;

    try {
      const status = await this.rpc.getPlayerStatus(playerId);
      if (seq !== this.statusSeq || this.disposed) {
        return this.activePlayerStatus;
      }

      this.consecutivePollFailures = 0;
      if (this.connectionState.status === 'error') {
        this.updateConnectionState({
          status: 'connected',
          error: null,
        });
      }

      this.activePlayerStatus = status;
      this.syncPlayerSnapshotFromStatus(status);
      this.emit('statusChanged', status);

      // Detect transition into active playback (for AVR auto-power / auto-input hooks)
      if (status.mode === 'play' && this.lastPlaybackMode !== 'play') {
        this.emit('playbackStarted', status);
      }
      this.lastPlaybackMode = status.mode;

      // Detect actual track changes while playing without firing duplicates on polls
      if (status.mode === 'play' && status.currentTrack) {
        const fingerprint = buildTrackFingerprint(status.currentTrack);
        if (fingerprint !== this.lastNotifiedTrackKey) {
          this.lastNotifiedTrackKey = fingerprint;
          const player = this.resolvePlayerObject(status);
          const payload: LmsNewTrackEvent = {
            player,
            track: status.currentTrack,
          };
          this.emit('newTrack', payload);
        }
      } else if (status.mode === 'stop' || !status.currentTrack) {
        this.lastNotifiedTrackKey = null;
      }

      if (this.pollingActive) {
        this.scheduleStatusPoll();
      }

      return status;
    } catch (err) {
      if (seq === this.statusSeq) {
        this.handlePollError(err);
      }
      return this.activePlayerStatus;
    }
  }

  // --------------------------------------------------------------------------
  // Telnet & Artwork Helpers
  // --------------------------------------------------------------------------

  async sendTelnetCommand(command: string): Promise<string> {
    this.telnet.configure({
      host: this.config.host,
      port: this.config.cliPort,
      username: this.config.username,
      password: this.config.password,
    });
    return this.telnet.sendCommand(command);
  }

  async fetchArtworkDataUrl(url: string): Promise<string | null> {
    return this.rpc.fetchArtworkDataUrl(url);
  }

  // --------------------------------------------------------------------------
  // Playback & Player Controls
  // --------------------------------------------------------------------------

  async playbackControl(action: PlaybackAction, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.playbackControl(target, action);
    await this.refreshAfterMutation(target);
  }

  async seek(seconds: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.seek(target, seconds);
    await this.refreshAfterMutation(target);
  }

  async setVolume(volume: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.setVolume(target, volume);
    await this.refreshAfterMutation(target);
  }

  async adjustVolume(delta: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.adjustVolume(target, delta);
    await this.refreshAfterMutation(target);
  }

  async setMute(muted: boolean | 'toggle', playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.setMute(target, muted);
    await this.refreshAfterMutation(target);
  }

  async setPower(power: boolean, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.setPower(target, power);
    await this.refreshAfterMutation(target);
  }

  async setShuffle(mode: 0 | 1 | 2, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.setShuffle(target, mode);
    await this.refreshAfterMutation(target);
  }

  async setRepeat(mode: 0 | 1 | 2, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.setRepeat(target, mode);
    await this.refreshAfterMutation(target);
  }

  async syncPlayers(leaderPlayerId: string, joiningPlayerId: string): Promise<void> {
    await this.rpc.syncPlayers(leaderPlayerId, joiningPlayerId);
    await this.refreshAll();
  }

  async unsyncPlayer(roomId: string): Promise<void> {
    await this.rpc.unsyncPlayer(roomId);
    await this.refreshAll();
  }

  async renamePlayer(playerId: string, name: string): Promise<void> {
    await this.rpc.renamePlayer(playerId, name);
    await this.refreshAll();
  }

  async triggerRescan(mode: 'rescan' | 'wipecache' = 'rescan'): Promise<void> {
    await this.rpc.triggerRescan(mode);
    // Refresh server status shortly so scanning progress appears immediately
    setTimeout(() => {
      void this.refreshAll();
    }, 600);
  }

  async setSleepTimer(seconds: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.setSleepTimer(target, seconds);
    await this.refreshAfterMutation(target);
  }

  async getPlayerAudioPrefs(playerId?: string): Promise<PlayerAudioPrefs> {
    const target = this.requirePlayerId(playerId);
    return this.rpc.getPlayerAudioPrefs(target);
  }

  async setPlayerAudioPrefs(
    patch: Partial<PlayerAudioPrefs>,
    playerId?: string,
  ): Promise<PlayerAudioPrefs> {
    const target = this.requirePlayerId(playerId);
    return this.rpc.setPlayerAudioPrefs(target, patch);
  }

  // --------------------------------------------------------------------------
  // Library Queries
  // --------------------------------------------------------------------------

  async getAlbums(options?: AlbumQueryOptions): Promise<PagedResult<LmsAlbum>> {
    return this.rpc.getAlbums(options);
  }

  async getAlbumTracks(albumId: string): Promise<LmsTrack[]> {
    return this.rpc.getAlbumTracks(albumId);
  }

  async getArtists(start?: number, limit?: number, search?: string): Promise<PagedResult<LmsArtist>> {
    return this.rpc.getArtists(start, limit, search);
  }

  async getGenres(start?: number, limit?: number): Promise<PagedResult<LmsGenre>> {
    return this.rpc.getGenres(start, limit);
  }

  async getPlaylists(start?: number, limit?: number): Promise<PagedResult<LmsPlaylist>> {
    return this.rpc.getPlaylists(start, limit);
  }

  async getPlaylistTracks(playlistId: string): Promise<LmsTrack[]> {
    return this.rpc.getPlaylistTracks(playlistId);
  }

  async getFavorites(itemId?: string): Promise<LmsFavorite[]> {
    return this.rpc.getFavorites(itemId);
  }

  async getMusicFolder(folderId?: string): Promise<LmsFolderItem[]> {
    return this.rpc.getMusicFolder(folderId);
  }

  async playFolderItem(
    item: LmsFolderItem,
    cmd: QueueCommand = 'load',
    playerId?: string,
  ): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.playFolderItem(target, item, cmd);
    await this.refreshAfterMutation(target);
  }

  async getRadiosAndApps(): Promise<LmsRadioOrApp[]> {
    return this.rpc.getRadiosAndApps();
  }

  async getBrowseItems(cmd: string, itemId?: string): Promise<LmsRadioOrApp[]> {
    return this.rpc.getBrowseItems(cmd, itemId);
  }

  async playBrowseItem(cmd: string, itemId: string, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.playBrowseItem(target, cmd, itemId);
    await this.refreshAfterMutation(target);
  }

  async search(term: string, limit?: number): Promise<LmsSearchResults> {
    return this.rpc.search(term, limit);
  }

  // --------------------------------------------------------------------------
  // Queue Mutations
  // --------------------------------------------------------------------------

  async queueAlbum(albumId: string, cmd: QueueCommand = 'load', playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.queueAlbum(target, albumId, cmd);
    await this.refreshAfterMutation(target);
  }

  async playAlbumFromTrack(
    albumId: string,
    trackIndex: number,
    playerId?: string,
  ): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.playAlbumFromTrack(target, albumId, trackIndex);
    await this.refreshAfterMutation(target);
  }

  async queueArtist(artistId: string, cmd: QueueCommand = 'load', playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.queueArtist(target, artistId, cmd);
    await this.refreshAfterMutation(target);
  }

  async queueTrack(trackId: string, cmd: QueueCommand = 'load', playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.queueTrack(target, trackId, cmd);
    await this.refreshAfterMutation(target);
  }

  async queuePlaylist(
    playlistId: string,
    cmd: QueueCommand = 'load',
    playerId?: string,
  ): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.queuePlaylist(target, playlistId, cmd);
    await this.refreshAfterMutation(target);
  }

  async playFavorite(
    favoriteId: string,
    cmd: QueueCommand = 'load',
    playerId?: string,
  ): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.playFavorite(target, favoriteId, cmd);
    await this.refreshAfterMutation(target);
  }

  async getQueueSlice(start: number, limit = 100, playerId?: string): Promise<LmsTrack[]> {
    const target = this.requirePlayerId(playerId);
    return this.rpc.getQueueSlice(target, start, limit);
  }

  async jumpToQueueIndex(index: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.jumpToQueueIndex(target, index);
    await this.refreshAfterMutation(target);
  }

  async removeQueueIndex(index: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.removeQueueIndex(target, index);
    await this.refreshAfterMutation(target);
  }

  async moveQueueItem(fromIndex: number, toIndex: number, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.moveQueueItem(target, fromIndex, toIndex);
    await this.refreshAfterMutation(target);
  }

  async clearQueue(playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.clearQueue(target);
    await this.refreshAfterMutation(target);
  }

  async saveQueueAsPlaylist(name: string, playerId?: string): Promise<void> {
    const target = this.requirePlayerId(playerId);
    await this.rpc.saveQueueAsPlaylist(target, name);
    await this.refreshAfterMutation(target);
  }

  // --------------------------------------------------------------------------
  // Disposal
  // --------------------------------------------------------------------------

  dispose(): void {
    this.disposed = true;
    this.autoReconnectAllowed = false;
    this.clearReconnectTimer();
    this.connectSeq += 1;
    this.statusSeq += 1;
    this.stopPolling();
    this.telnet.dispose();
    this.removeAllListeners();
  }

  // --------------------------------------------------------------------------
  // Internal Coordination & Smart Polling
  // --------------------------------------------------------------------------

  private wireTelnetEvents(): void {
    this.telnet.on('connected', () => {
      if (this.disposed) {
        return;
      }
      this.updateConnectionState({ telnetConnected: true });
      if (this.pollingActive) {
        this.scheduleStatusPoll();
      }
    });

    this.telnet.on('disconnected', () => {
      if (this.disposed) {
        return;
      }
      this.updateConnectionState({ telnetConnected: false });
      if (this.pollingActive) {
        this.scheduleStatusPoll();
      }
    });

    this.telnet.on('event', (msg: TelnetEventMessage) => {
      if (this.disposed) {
        return;
      }
      this.emit('telnetLog', msg);
    });

    this.telnet.on('statusDirty', (msg: TelnetEventMessage) => {
      if (this.disposed || this.connectionState.status !== 'connected') {
        return;
      }
      const cmd = msg.command.toLowerCase();
      if (cmd === 'client' || cmd === 'sync' || cmd === 'prefset') {
        this.schedulePlayersDirtyRefresh();
      }
      this.scheduleStatusDirtyRefresh();
    });

    this.telnet.on('error', () => {
      // Handled internally via reconnect backoff; avoid unhandled EventEmitter error
    });
  }

  private startPolling(): void {
    if (this.disposed) {
      return;
    }
    this.pollingActive = true;
    this.scheduleStatusPoll();
    this.schedulePlayersPoll();
  }

  private stopPolling(): void {
    this.pollingActive = false;

    if (this.statusPollTimer) {
      clearTimeout(this.statusPollTimer);
      this.statusPollTimer = null;
    }
    if (this.playersPollTimer) {
      clearTimeout(this.playersPollTimer);
      this.playersPollTimer = null;
    }
    if (this.dirtyDebounceTimer) {
      clearTimeout(this.dirtyDebounceTimer);
      this.dirtyDebounceTimer = null;
    }
    if (this.playersDirtyDebounceTimer) {
      clearTimeout(this.playersDirtyDebounceTimer);
      this.playersDirtyDebounceTimer = null;
    }
  }

  private getStatusPollIntervalMs(): number {
    if (this.activePlayerStatus?.mode === 'play') {
      return POLL_STATUS_PLAYING_MS;
    }
    return POLL_STATUS_IDLE_MS;
  }

  private scheduleStatusPoll(): void {
    if (this.statusPollTimer) {
      clearTimeout(this.statusPollTimer);
      this.statusPollTimer = null;
    }
    if (!this.pollingActive || this.disposed) {
      return;
    }

    const delayMs = this.getStatusPollIntervalMs();
    this.statusPollTimer = setTimeout(() => {
      this.statusPollTimer = null;
      if (!this.pollingActive || this.disposed) {
        return;
      }
      void this.refreshActiveStatus().finally(() => {
        if (this.pollingActive && !this.disposed && !this.statusPollTimer) {
          this.scheduleStatusPoll();
        }
      });
    }, delayMs);
  }

  private schedulePlayersPoll(): void {
    if (this.playersPollTimer) {
      clearTimeout(this.playersPollTimer);
      this.playersPollTimer = null;
    }
    if (!this.pollingActive || this.disposed) {
      return;
    }

    this.playersPollTimer = setTimeout(() => {
      this.playersPollTimer = null;
      if (!this.pollingActive || this.disposed) {
        return;
      }
      void this.refreshPlayersOnly().finally(() => {
        if (this.pollingActive && !this.disposed) {
          this.schedulePlayersPoll();
        }
      });
    }, POLL_PLAYERS_MS);
  }

  private scheduleStatusDirtyRefresh(): void {
    if (this.dirtyDebounceTimer) {
      clearTimeout(this.dirtyDebounceTimer);
    }
    this.dirtyDebounceTimer = setTimeout(() => {
      this.dirtyDebounceTimer = null;
      if (!this.disposed && this.connectionState.status === 'connected') {
        void this.refreshActiveStatus();
      }
    }, TELNET_DIRTY_DEBOUNCE_MS);
  }

  private schedulePlayersDirtyRefresh(): void {
    if (this.playersDirtyDebounceTimer) {
      clearTimeout(this.playersDirtyDebounceTimer);
    }
    this.playersDirtyDebounceTimer = setTimeout(() => {
      this.playersDirtyDebounceTimer = null;
      if (!this.disposed && this.connectionState.status === 'connected') {
        void this.refreshPlayersOnly();
      }
    }, TELNET_DIRTY_DEBOUNCE_MS);
  }

  private async refreshPlayersOnly(): Promise<void> {
    if (this.disposed || !this.config.host.trim()) {
      return;
    }
    try {
      const serverStatus = await this.rpc.getServerStatus(this.localPlayerMac ?? undefined);
      if (this.disposed) {
        return;
      }
      this.consecutivePollFailures = 0;
      const previousActiveId = this.activePlayerId;
      this.players = serverStatus.players;
      this.reconcileActivePlayer();

      this.updateConnectionState({
        status: 'connected',
        serverName: serverStatus.serverName,
        serverVersion: serverStatus.serverVersion,
        serverUuid: serverStatus.serverUuid,
        libraryStats: serverStatus.libraryStats,
        error: null,
      });

      this.emit('playersChanged', this.getPlayers());

      if (this.activePlayerId && this.activePlayerId !== previousActiveId) {
        void this.refreshActiveStatus();
      }
    } catch (err) {
      this.handlePollError(err);
    }
  }

  private reconcileActivePlayer(): void {
    if (this.players.length === 0) {
      this.activePlayerId = null;
      return;
    }

    if (this.activePlayerId) {
      const existing = this.players.find(
        (p) => p.id.toLowerCase() === this.activePlayerId?.toLowerCase(),
      );
      if (existing) {
        this.activePlayerId = existing.id;
        return;
      }
    }

    if (this.config.activePlayerId) {
      const preferred = this.players.find(
        (p) => p.id.toLowerCase() === this.config.activePlayerId?.toLowerCase(),
      );
      if (preferred) {
        this.activePlayerId = preferred.id;
        return;
      }
    }

    const localConnected = this.players.find((p) => p.isLocal && p.connected);
    if (localConnected) {
      this.activePlayerId = localConnected.id;
      return;
    }

    const localAny = this.players.find((p) => p.isLocal);
    if (localAny) {
      this.activePlayerId = localAny.id;
      return;
    }

    const firstConnected = this.players.find((p) => p.connected);
    this.activePlayerId = firstConnected?.id ?? this.players[0].id;
  }

  private requirePlayerId(playerId?: string): string {
    const resolved = playerId ?? this.activePlayerId;
    if (!resolved) {
      throw new Error('No active LMS player selected');
    }
    return resolved;
  }

  private async refreshAfterMutation(targetPlayerId: string): Promise<void> {
    if (
      this.activePlayerId &&
      targetPlayerId.toLowerCase() === this.activePlayerId.toLowerCase()
    ) {
      await this.refreshActiveStatus();
    } else {
      await this.refreshPlayersOnly();
    }
  }

  private syncPlayerSnapshotFromStatus(status: LmsPlayerStatus): void {
    const idx = this.players.findIndex(
      (p) => p.id.toLowerCase() === status.playerId.toLowerCase(),
    );
    if (idx === -1) {
      return;
    }
    const existing = this.players[idx];
    const changed =
      existing.power !== status.power ||
      existing.mode !== status.mode ||
      existing.volume !== status.volume ||
      existing.muted !== status.muted ||
      existing.name !== status.playerName;

    if (changed) {
      this.players[idx] = {
        ...existing,
        name: status.playerName || existing.name,
        power: status.power,
        mode: status.mode,
        isPlaying: status.mode === 'play',
        volume: status.volume,
        muted: status.muted,
      };
      this.emit('playersChanged', this.getPlayers());
    }
  }

  private resolvePlayerObject(status: LmsPlayerStatus): LmsPlayer {
    const found = this.players.find(
      (p) => p.id.toLowerCase() === status.playerId.toLowerCase(),
    );
    if (found) {
      return { ...found, syncSlaves: [...found.syncSlaves] };
    }

    const normalizedMac = normalizeMacAddress(status.playerId);
    return {
      id: status.playerId,
      name: status.playerName || status.playerId,
      model: 'unknown',
      modelName: 'Player',
      ip: '',
      connected: true,
      power: status.power,
      isPlaying: status.mode === 'play',
      mode: status.mode,
      volume: status.volume,
      muted: status.muted,
      syncMaster: null,
      syncSlaves: [],
      isLocal: Boolean(
        this.localPlayerMac && normalizedMac && this.localPlayerMac === normalizedMac,
      ),
      canPowerOff: true,
    };
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed || !this.autoReconnectAllowed) {
      return;
    }
    this.clearReconnectTimer();
    this.reconnectAttempt += 1;
    const delayMs = computeReconnectDelayMs(this.reconnectAttempt);
    const nextRetryAt = Date.now() + delayMs;

    this.updateConnectionState({
      reconnecting: true,
      reconnectAttempt: this.reconnectAttempt,
      nextRetryAt,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed || !this.autoReconnectAllowed) {
        return;
      }
      void this.connect(undefined, { isAutoRetry: true });
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private handlePollError(err: unknown): void {
    if (this.disposed) {
      return;
    }
    this.consecutivePollFailures += 1;
    if (
      this.consecutivePollFailures >= MAX_CONSECUTIVE_POLL_FAILURES &&
      this.connectionState.status === 'connected'
    ) {
      this.stopPolling();
      this.telnet.disconnect();
      this.updateConnectionState({
        status: 'error',
        telnetConnected: false,
        error: getErrorMessage(err),
      });
      this.scheduleReconnect();
    }
  }

  private updateConnectionState(patch: Partial<LmsConnectionState>): void {
    this.connectionState = {
      ...this.connectionState,
      ...patch,
      lastUpdated: Date.now(),
    };
    this.emit('connectionChanged', this.getConnectionState());
  }
}
