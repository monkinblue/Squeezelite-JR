import type {
  AlbumQueryOptions,
  LmsAlbum,
  LmsArtist,
  LmsConfig,
  LmsFavorite,
  LmsGenre,
  LmsLibraryStats,
  LmsPlayer,
  LmsPlayerStatus,
  LmsPlaylist,
  LmsSearchResults,
  LmsTrack,
  PagedResult,
  PlaybackAction,
  PlaybackMode,
  QueueCommand,
} from '../../src/shared/types';
import { normalizeMacAddress } from './wol';

export interface LmsServerStatusResult {
  serverName: string;
  serverVersion: string;
  serverUuid: string;
  libraryStats: LmsLibraryStats;
  players: LmsPlayer[];
}

export interface ArtworkUrlParams {
  coverId?: string;
  artworkTrackId?: string;
  artworkUrl?: string;
  size?: number;
}

type RawRecord = Record<string, unknown>;

const TRACK_TAGS = 'tags:acdefgiIjKlmnopqrstuvwxzyT';
const DEFAULT_HTTP_PORT = 9000;
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_ARTWORK_SIZE = 500;

function stripHostProtocol(host: string): string {
  return host
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
}

function formatHostForUrl(host: string): string {
  const cleaned = stripHostProtocol(host);
  if (cleaned.includes(':') && !cleaned.startsWith('[')) {
    return `[${cleaned}]`;
  }
  return cleaned;
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    return trimmed === '1' || trimmed === 'true' || trimmed === 'yes';
  }
  return false;
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toOptionalPositiveInt(value: unknown): number | undefined {
  const parsed = Math.floor(toNumber(value, 0));
  return parsed > 0 ? parsed : undefined;
}

function toOptionalPositiveNumber(value: unknown): number | undefined {
  const parsed = toNumber(value, 0);
  return parsed > 0 ? parsed : undefined;
}

function toOptionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : undefined;
}

function toPlaybackMode(value: unknown, isPlayingFallback = false): PlaybackMode {
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'play' || lower === 'pause' || lower === 'stop') {
      return lower;
    }
  }
  return isPlayingFallback ? 'play' : 'stop';
}

function toTriState(value: unknown): 0 | 1 | 2 {
  const num = Math.floor(toNumber(value, 0));
  if (num === 1) {
    return 1;
  }
  if (num === 2) {
    return 2;
  }
  return 0;
}

function parsePlayerIp(rawIp: unknown): string {
  const str = toOptionalString(rawIp) ?? '';
  // LMS often returns IPv4 as "192.168.1.50:54321"
  const ipv4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(str);
  return ipv4PortMatch ? ipv4PortMatch[1] : str;
}

function parseSyncSlaves(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parseVolumeAndMute(rawVolume: unknown, rawMuting?: unknown): {
  volume: number;
  muted: boolean;
} {
  const numeric = toNumber(rawVolume, 0);
  const muted = numeric < 0 || toBoolean(rawMuting);
  const volume = Math.min(100, Math.max(0, Math.round(Math.abs(numeric))));
  return { volume, muted };
}

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getArrayProp(obj: RawRecord, key: string): RawRecord[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isRecord);
}

/**
 * Typed HTTP/HTTPS JSON-RPC client for Lyrion Music Server (`/jsonrpc.js`).
 */
export class LmsJsonRpcClient {
  private host = '';
  private httpPort = DEFAULT_HTTP_PORT;
  private useHttps = false;
  private username = '';
  private password = '';
  private readonly defaultTimeoutMs: number;
  private requestCounter = 0;

  constructor(config?: Partial<LmsConfig>, timeoutMs = DEFAULT_TIMEOUT_MS) {
    this.defaultTimeoutMs = timeoutMs;
    if (config) {
      this.updateConfig(config);
    }
  }

  updateConfig(config: Partial<LmsConfig>): void {
    if (config.host !== undefined) {
      this.host = stripHostProtocol(config.host);
    }
    if (config.httpPort !== undefined && Number.isFinite(config.httpPort)) {
      this.httpPort = Math.floor(config.httpPort);
    }
    if (config.useHttps !== undefined) {
      this.useHttps = Boolean(config.useHttps);
    }
    if (config.username !== undefined) {
      this.username = config.username;
    }
    if (config.password !== undefined) {
      this.password = config.password;
    }
  }

  getBaseUrl(): string {
    if (!this.host) {
      return '';
    }
    const protocol = this.useHttps ? 'https' : 'http';
    const port = this.httpPort || DEFAULT_HTTP_PORT;
    return `${protocol}://${formatHostForUrl(this.host)}:${port}`;
  }

  private getAuthHeader(): string | null {
    if (!this.username && !this.password) {
      return null;
    }
    const encoded = Buffer.from(`${this.username}:${this.password}`, 'utf8').toString('base64');
    return `Basic ${encoded}`;
  }

  async request<T = RawRecord>(
    playerId: string,
    command: (string | number)[],
    timeoutMs = this.defaultTimeoutMs,
  ): Promise<T> {
    const baseUrl = this.getBaseUrl();
    if (!baseUrl) {
      throw new Error('LMS server host is not configured');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(500, timeoutMs));

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const auth = this.getAuthHeader();
    if (auth) {
      headers.Authorization = auth;
    }

    this.requestCounter = (this.requestCounter + 1) % 1_000_000 || 1;

    try {
      const response = await fetch(`${baseUrl}/jsonrpc.js`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: this.requestCounter,
          method: 'slim.request',
          params: [playerId, command],
        }),
        signal: controller.signal,
      });

      if (response.status === 401) {
        throw new Error('LMS authentication failed (HTTP 401 Unauthorized)');
      }
      if (!response.ok) {
        throw new Error(`LMS JSON-RPC HTTP error ${response.status} ${response.statusText}`.trim());
      }

      const payload = (await response.json()) as { result?: T; error?: unknown };
      if (payload.error !== undefined && payload.error !== null) {
        const errMsg =
          typeof payload.error === 'string'
            ? payload.error
            : JSON.stringify(payload.error);
        throw new Error(`LMS JSON-RPC error: ${errMsg}`);
      }

      return (payload.result ?? {}) as T;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`LMS JSON-RPC request timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Builds a clean artwork URL for LMS `/music/<id>/cover_<size>x<size>_o`, resolves relative
   * LMS paths against the LMS base URL, and preserves external http(s):// stream artwork URLs.
   */
  buildArtworkUrl(params: ArtworkUrlParams): string | undefined {
    const rawUrl = params.artworkUrl?.trim();
    const rawId = (params.artworkTrackId ?? params.coverId)?.trim();
    const validId = rawId && rawId !== '0' ? rawId : undefined;
    const size =
      params.size !== undefined && Number.isFinite(params.size) && params.size > 0
        ? Math.round(params.size)
        : DEFAULT_ARTWORK_SIZE;

    // Always preserve external remote stream URLs and inline data URIs
    if (rawUrl && (/^https?:\/\//i.test(rawUrl) || /^data:/i.test(rawUrl))) {
      return rawUrl;
    }

    const baseUrl = this.getBaseUrl();

    // For negative/unindexed remote coverIds where LMS also supplied a relative artwork_url
    // (such as imageproxy/...), prefer resolving artwork_url.
    if (rawUrl && (!validId || validId.startsWith('-'))) {
      if (!baseUrl) {
        return rawUrl;
      }
      const normalizedPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
      try {
        return new URL(normalizedPath, `${baseUrl}/`).toString();
      } catch {
        return `${baseUrl}${normalizedPath}`;
      }
    }

    if (validId) {
      const path = `/music/${encodeURIComponent(validId)}/cover_${size}x${size}_o`;
      return baseUrl ? `${baseUrl}${path}` : path;
    }

    if (rawUrl) {
      if (!baseUrl) {
        return rawUrl;
      }
      const normalizedPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
      try {
        return new URL(normalizedPath, `${baseUrl}/`).toString();
      } catch {
        return `${baseUrl}${normalizedPath}`;
      }
    }

    return undefined;
  }

  /**
   * Fetches artwork as a base64 data URL, attaching HTTP Basic Auth headers only when the
   * target URL belongs to the configured LMS server.
   */
  async fetchArtworkDataUrl(url: string): Promise<string | null> {
    const trimmed = url.trim();
    if (!trimmed) {
      return null;
    }
    if (/^data:/i.test(trimmed)) {
      return trimmed;
    }

    const baseUrl = this.getBaseUrl();
    let resolvedUrl = trimmed;
    if (!/^https?:\/\//i.test(trimmed)) {
      if (!baseUrl) {
        return null;
      }
      const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
      resolvedUrl = `${baseUrl}${normalizedPath}`;
    }

    const headers: Record<string, string> = {};
    const auth = this.getAuthHeader();
    if (auth && baseUrl) {
      try {
        const targetOrigin = new URL(resolvedUrl).origin;
        const lmsOrigin = new URL(baseUrl).origin;
        if (targetOrigin === lmsOrigin) {
          headers.Authorization = auth;
        }
      } catch {
        // Skip auth header if URL cannot be parsed
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.defaultTimeoutMs);

    try {
      const response = await fetch(resolvedUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        return null;
      }

      const contentTypeHeader = response.headers.get('content-type') ?? 'image/jpeg';
      const contentType = contentTypeHeader.split(';')[0].trim() || 'image/jpeg';
      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength === 0) {
        return null;
      }

      const base64 = Buffer.from(arrayBuffer).toString('base64');
      return `data:${contentType};base64,${base64}`;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // --------------------------------------------------------------------------
  // Server & Player Status
  // --------------------------------------------------------------------------

  async getServerStatus(localMac?: string): Promise<LmsServerStatusResult> {
    const res = await this.request<RawRecord>('', ['serverstatus', 0, 100]);

    const normalizedLocalMac = localMac ? normalizeMacAddress(localMac) : null;

    const scanning = toBoolean(res.rescan);
    const progressName = toOptionalString(res.progressname);
    const progressDone = toOptionalPositiveNumber(res.progressdone);
    const progressTotal = toOptionalPositiveNumber(res.progresstotal);
    let scanProgress: string | undefined;
    if (scanning) {
      if (progressName && progressDone !== undefined && progressTotal !== undefined) {
        scanProgress = `${progressName} (${progressDone}/${progressTotal})`;
      } else if (progressName) {
        scanProgress = progressName;
      } else if (progressDone !== undefined && progressTotal !== undefined) {
        scanProgress = `${progressDone}/${progressTotal}`;
      }
    }

    const libraryStats: LmsLibraryStats = {
      totalTracks: Math.floor(toNumber(res['info total songs'], 0)),
      totalAlbums: Math.floor(toNumber(res['info total albums'], 0)),
      totalArtists: Math.floor(toNumber(res['info total artists'], 0)),
      totalGenres: Math.floor(toNumber(res['info total genres'], 0)),
      totalDuration: toNumber(res['info total duration'], 0),
      scanning,
      ...(scanProgress ? { scanProgress } : {}),
    };

    const rawPlayers = getArrayProp(res, 'players_loop');
    const basePlayers: LmsPlayer[] = rawPlayers.map((item) => {
      const id = String(item.playerid ?? '');
      const normalizedPlayerMac = normalizeMacAddress(id);
      const isPlaying = toBoolean(item.isplaying);
      const connected = toBoolean(item.connected ?? 1);
      const power = toBoolean(item.power ?? 0);

      return {
        id,
        name: toOptionalString(item.name) ?? id,
        model: toOptionalString(item.model) ?? 'unknown',
        modelName: toOptionalString(item.modelname) ?? toOptionalString(item.model) ?? 'Player',
        ip: parsePlayerIp(item.ip),
        connected,
        power,
        isPlaying,
        mode: isPlaying ? 'play' : 'stop',
        volume: 50,
        muted: false,
        syncMaster: null,
        syncSlaves: [],
        isLocal: Boolean(
          normalizedLocalMac &&
            normalizedPlayerMac &&
            normalizedLocalMac === normalizedPlayerMac,
        ),
        canPowerOff: toBoolean(item.canpoweroff ?? 1),
      };
    });

    // Enrich connected players with live volume, mute, mode, and sync topology in parallel
    const enrichedPlayers = await Promise.all(
      basePlayers.map(async (player): Promise<LmsPlayer> => {
        if (!player.id || !player.connected) {
          return player;
        }
        try {
          const status = await this.request<RawRecord>(player.id, ['status', 0, 0], 4000);
          const { volume, muted } = parseVolumeAndMute(
            status['mixer volume'],
            status['mixer muting'],
          );
          const mode = toPlaybackMode(status.mode, player.isPlaying);
          const syncMaster = toOptionalString(status.sync_master) ?? null;
          const syncSlaves = parseSyncSlaves(status.sync_slaves);

          return {
            ...player,
            power: status.power !== undefined ? toBoolean(status.power) : player.power,
            mode,
            isPlaying: mode === 'play',
            volume,
            muted,
            syncMaster,
            syncSlaves,
          };
        } catch {
          return player;
        }
      }),
    );

    let serverName =
      toOptionalString(res.server_name) ??
      toOptionalString(res.libraryname) ??
      '';

    if (!serverName) {
      try {
        const prefRes = await this.request<RawRecord>('', ['pref', 'libraryname', '?'], 2500);
        serverName = toOptionalString(prefRes._p2) ?? '';
      } catch {
        // Optional preference lookup failed; fall back cleanly
      }
    }

    return {
      serverName: serverName || 'Lyrion Music Server',
      serverVersion: toOptionalString(res.version) ?? '',
      serverUuid: toOptionalString(res.uuid) ?? '',
      libraryStats,
      players: enrichedPlayers,
    };
  }

  async getPlayerStatus(playerId: string, queueLimit = 100): Promise<LmsPlayerStatus> {
    const res = await this.request<RawRecord>(playerId, [
      'status',
      0,
      queueLimit,
      TRACK_TAGS,
    ]);

    const mode = toPlaybackMode(res.mode);
    const power = toBoolean(res.power ?? 0);
    const { volume, muted } = parseVolumeAndMute(res['mixer volume'], res['mixer muting']);
    const shuffle = toTriState(res['playlist shuffle']);
    const repeat = toTriState(res['playlist repeat']);
    const playlistTracks = Math.floor(toNumber(res.playlist_tracks, 0));

    const hasCurIndex =
      res.playlist_cur_index !== undefined &&
      res.playlist_cur_index !== null &&
      String(res.playlist_cur_index).trim() !== '';
    const parsedCurIndex = hasCurIndex ? Math.floor(toNumber(res.playlist_cur_index, -1)) : -1;
    const playlistCurIndex = Number.isFinite(parsedCurIndex) ? parsedCurIndex : -1;

    const rawQueue = getArrayProp(res, 'playlist_loop');
    const queue: LmsTrack[] = rawQueue.map((item, idx) => this.parseTrack(item, idx));

    let currentTrack: LmsTrack | null = null;
    if (playlistCurIndex >= 0) {
      currentTrack =
        queue.find((track) => track.playlistIndex === playlistCurIndex) ??
        (playlistCurIndex < queue.length ? queue[playlistCurIndex] : null);
    }

    // If the currently playing index is beyond the fetched queue window, fetch that single track
    if (!currentTrack && playlistCurIndex >= queue.length && playlistTracks > queue.length) {
      try {
        const currentRes = await this.request<RawRecord>(
          playerId,
          ['status', '-', 1, TRACK_TAGS],
          4000,
        );
        const currentLoop = getArrayProp(currentRes, 'playlist_loop');
        if (currentLoop.length > 0) {
          currentTrack = this.parseTrack(currentLoop[0], playlistCurIndex);
        }
      } catch {
        // Fall through to remoteMeta / queue[0] fallback
      }
    }

    const remoteMeta = isRecord(res.remoteMeta) ? res.remoteMeta : null;
    const currentStreamTitle = toOptionalString(res.current_title);

    if (remoteMeta) {
      const parsedRemote = this.parseTrack(remoteMeta, playlistCurIndex >= 0 ? playlistCurIndex : 0);
      if (!currentTrack) {
        currentTrack = parsedRemote;
      } else {
        currentTrack = {
          ...currentTrack,
          title:
            toOptionalString(remoteMeta.title) ??
            currentStreamTitle ??
            currentTrack.title,
          artist: toOptionalString(remoteMeta.artist) ?? currentTrack.artist,
          album: toOptionalString(remoteMeta.album) ?? currentTrack.album,
          artworkUrl: parsedRemote.artworkUrl ?? currentTrack.artworkUrl,
          coverId: parsedRemote.coverId ?? currentTrack.coverId,
          bitrate: parsedRemote.bitrate ?? currentTrack.bitrate,
          type: parsedRemote.type ?? currentTrack.type,
        };
      }
    } else if (!currentTrack && queue.length > 0) {
      currentTrack = queue[0];
    }

    if (currentTrack && currentStreamTitle && toBoolean(res.remote)) {
      currentTrack = {
        ...currentTrack,
        title: currentStreamTitle,
      };
    }

    const syncMaster = toOptionalString(res.sync_master);
    const syncSlaves = parseSyncSlaves(res.sync_slaves);
    const selfLower = playerId.toLowerCase();
    const syncedSet = new Set<string>();
    if (syncMaster && syncMaster.toLowerCase() !== selfLower) {
      syncedSet.add(syncMaster);
    }
    for (const slave of syncSlaves) {
      if (slave.toLowerCase() !== selfLower) {
        syncedSet.add(slave);
      }
    }

    const time = Math.max(0, toNumber(res.time, 0));
    const duration = Math.max(0, toNumber(res.duration, currentTrack?.duration ?? 0));
    const rate = res.rate !== undefined ? toNumber(res.rate, 1) : mode === 'play' ? 1 : 0;

    return {
      playerId,
      playerName: toOptionalString(res.player_name) ?? playerId,
      power,
      mode,
      time,
      duration,
      volume,
      muted,
      shuffle,
      repeat,
      playlistTracks,
      playlistCurIndex,
      currentTrack,
      queue,
      syncedWith: Array.from(syncedSet),
      rate,
      updatedAt: Date.now(),
    };
  }

  // --------------------------------------------------------------------------
  // Playback & Player Controls
  // --------------------------------------------------------------------------

  async playbackControl(playerId: string, action: PlaybackAction): Promise<void> {
    let command: (string | number)[];
    switch (action) {
      case 'play':
        command = ['play'];
        break;
      case 'pause':
        command = ['pause', '1'];
        break;
      case 'toggle':
        command = ['pause'];
        break;
      case 'stop':
        command = ['stop'];
        break;
      case 'next':
        command = ['playlist', 'index', '+1'];
        break;
      case 'prev':
        command = ['playlist', 'index', '-1'];
        break;
    }
    await this.request(playerId, command);
  }

  async seek(playerId: string, seconds: number): Promise<void> {
    const target = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    await this.request(playerId, ['time', target]);
  }

  async setVolume(playerId: string, volume: number): Promise<void> {
    const clamped = Math.min(100, Math.max(0, Math.round(volume)));
    await this.request(playerId, ['mixer', 'volume', clamped]);
  }

  async adjustVolume(playerId: string, delta: number): Promise<void> {
    const rounded = Math.round(delta);
    const formatted = rounded >= 0 ? `+${rounded}` : `${rounded}`;
    await this.request(playerId, ['mixer', 'volume', formatted]);
  }

  async setMute(playerId: string, muted: boolean | 'toggle'): Promise<void> {
    const arg = muted === 'toggle' ? 'toggle' : muted ? 1 : 0;
    await this.request(playerId, ['mixer', 'muting', arg]);
  }

  async setPower(playerId: string, power: boolean): Promise<void> {
    await this.request(playerId, ['power', power ? 1 : 0]);
  }

  async setShuffle(playerId: string, mode: 0 | 1 | 2): Promise<void> {
    await this.request(playerId, ['playlist', 'shuffle', mode]);
  }

  async setRepeat(playerId: string, mode: 0 | 1 | 2): Promise<void> {
    await this.request(playerId, ['playlist', 'repeat', mode]);
  }

  async syncPlayers(masterId: string, targetId: string): Promise<void> {
    await this.request(masterId, ['sync', targetId]);
  }

  async unsyncPlayer(playerId: string): Promise<void> {
    await this.request(playerId, ['sync', '-']);
  }

  async renamePlayer(playerId: string, name: string): Promise<void> {
    await this.request(playerId, ['name', name]);
  }

  // --------------------------------------------------------------------------
  // Library Queries
  // --------------------------------------------------------------------------

  async getAlbums(options?: AlbumQueryOptions): Promise<PagedResult<LmsAlbum>> {
    const start = Math.max(0, Math.floor(options?.start ?? 0));
    const limit = Math.max(1, Math.floor(options?.limit ?? 60));

    const command: (string | number)[] = ['albums', start, limit, 'tags:aljytSS'];

    if (options?.sort) {
      command.push(`sort:${options.sort}`);
    }
    if (options?.search?.trim()) {
      command.push(`search:${options.search.trim()}`);
    }
    if (options?.artistId) {
      command.push(`artist_id:${options.artistId}`);
    }
    if (options?.genreId) {
      command.push(`genre_id:${options.genreId}`);
    }
    if (options?.year) {
      command.push(`year:${options.year}`);
    }

    const res = await this.request<RawRecord>('', command);
    const items = getArrayProp(res, 'albums_loop').map((item) => this.parseAlbum(item));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getAlbumTracks(albumId: string): Promise<LmsTrack[]> {
    const res = await this.request<RawRecord>('', [
      'tracks',
      0,
      200,
      `album_id:${albumId}`,
      TRACK_TAGS,
      'sort:tracknum',
    ]);
    const rows = getArrayProp(res, 'titles_loop');
    const source = rows.length > 0 ? rows : getArrayProp(res, 'tracks_loop');
    return source.map((item, idx) => this.parseTrack(item, idx));
  }

  async getArtists(start = 0, limit = 100, search?: string): Promise<PagedResult<LmsArtist>> {
    const command: (string | number)[] = [
      'artists',
      Math.max(0, Math.floor(start)),
      Math.max(1, Math.floor(limit)),
    ];
    if (search?.trim()) {
      command.push(`search:${search.trim()}`);
    }

    const res = await this.request<RawRecord>('', command);
    const items: LmsArtist[] = getArrayProp(res, 'artists_loop').map((item) => ({
      id: String(item.id ?? ''),
      name: toOptionalString(item.artist) ?? toOptionalString(item.name) ?? 'Unknown Artist',
      albumCount: toOptionalPositiveInt(item.albums),
    }));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getGenres(start = 0, limit = 100): Promise<PagedResult<LmsGenre>> {
    const res = await this.request<RawRecord>('', [
      'genres',
      Math.max(0, Math.floor(start)),
      Math.max(1, Math.floor(limit)),
    ]);
    const items: LmsGenre[] = getArrayProp(res, 'genres_loop').map((item) => ({
      id: String(item.id ?? ''),
      name: toOptionalString(item.genre) ?? toOptionalString(item.name) ?? 'Unknown Genre',
      albumCount: toOptionalPositiveInt(item.albums),
    }));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getPlaylists(start = 0, limit = 100): Promise<PagedResult<LmsPlaylist>> {
    const res = await this.request<RawRecord>('', [
      'playlists',
      Math.max(0, Math.floor(start)),
      Math.max(1, Math.floor(limit)),
      'tags:u',
    ]);
    const items: LmsPlaylist[] = getArrayProp(res, 'playlists_loop').map((item) =>
      this.parsePlaylist(item),
    );
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getPlaylistTracks(playlistId: string): Promise<LmsTrack[]> {
    const res = await this.request<RawRecord>('', [
      'playlists',
      'tracks',
      0,
      500,
      `playlist_id:${playlistId}`,
      TRACK_TAGS,
    ]);
    const rows = getArrayProp(res, 'playlisttracks_loop');
    const source = rows.length > 0 ? rows : getArrayProp(res, 'titles_loop');
    return source.map((item, idx) => this.parseTrack(item, idx));
  }

  async getFavorites(itemId?: string): Promise<LmsFavorite[]> {
    const command: (string | number)[] = ['favorites', 'items', 0, 200, 'want_url:1'];
    if (itemId !== undefined && itemId !== '') {
      command.push(`item_id:${itemId}`);
    }

    const res = await this.request<RawRecord>('', command);
    return getArrayProp(res, 'loop_loop').map((item) => {
      const rawImage = toOptionalString(item.image);
      return {
        id: String(item.id ?? ''),
        name: toOptionalString(item.name) ?? toOptionalString(item.title) ?? 'Favorite',
        type: toOptionalString(item.type) ?? 'unknown',
        image: rawImage ? this.buildArtworkUrl({ artworkUrl: rawImage }) : undefined,
        hasItems: toBoolean(item.hasitems ?? 0),
        isAudio: toBoolean(item.isaudio ?? 0),
        url: toOptionalString(item.url),
      };
    });
  }

  async search(term: string, limit = 25): Promise<LmsSearchResults> {
    const trimmed = term.trim();
    if (!trimmed) {
      return { albums: [], artists: [], tracks: [], playlists: [] };
    }

    const maxItems = Math.max(1, Math.floor(limit));

    const [albumsRes, artistsRes, tracksRes, playlistsRes] = await Promise.allSettled([
      this.getAlbums({ start: 0, limit: maxItems, search: trimmed }),
      this.getArtists(0, maxItems, trimmed),
      this.request<RawRecord>('', ['tracks', 0, maxItems, `search:${trimmed}`, TRACK_TAGS]),
      this.request<RawRecord>('', ['playlists', 0, maxItems, `search:${trimmed}`, 'tags:u']),
    ]);

    if (
      albumsRes.status === 'rejected' &&
      artistsRes.status === 'rejected' &&
      tracksRes.status === 'rejected' &&
      playlistsRes.status === 'rejected'
    ) {
      throw albumsRes.reason;
    }

    const albums = albumsRes.status === 'fulfilled' ? albumsRes.value.items : [];
    const artists = artistsRes.status === 'fulfilled' ? artistsRes.value.items : [];
    const tracks =
      tracksRes.status === 'fulfilled'
        ? getArrayProp(tracksRes.value, 'titles_loop').map((item, idx) =>
            this.parseTrack(item, idx),
          )
        : [];
    const playlists =
      playlistsRes.status === 'fulfilled'
        ? getArrayProp(playlistsRes.value, 'playlists_loop').map((item) =>
            this.parsePlaylist(item),
          )
        : [];

    return { albums, artists, tracks, playlists };
  }

  // --------------------------------------------------------------------------
  // Queue Mutations
  // --------------------------------------------------------------------------

  async queueAlbum(playerId: string, albumId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `album_id:${albumId}`]);
  }

  async queueArtist(playerId: string, artistId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `artist_id:${artistId}`]);
  }

  async queueTrack(playerId: string, trackId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `track_id:${trackId}`]);
  }

  async queuePlaylist(
    playerId: string,
    playlistId: string,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    await this.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `playlist_id:${playlistId}`]);
  }

  async playFavorite(
    playerId: string,
    favoriteId: string,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    const favoriteAction = cmd === 'load' ? 'play' : cmd;
    await this.request(playerId, [
      'favorites',
      'playlist',
      favoriteAction,
      `item_id:${favoriteId}`,
    ]);
  }

  async jumpToQueueIndex(playerId: string, index: number): Promise<void> {
    await this.request(playerId, ['playlist', 'index', Math.max(0, Math.floor(index))]);
  }

  async removeQueueIndex(playerId: string, index: number): Promise<void> {
    await this.request(playerId, ['playlist', 'delete', Math.max(0, Math.floor(index))]);
  }

  async clearQueue(playerId: string): Promise<void> {
    await this.request(playerId, ['playlist', 'clear']);
  }

  async saveQueueAsPlaylist(playerId: string, name: string): Promise<void> {
    await this.request(playerId, ['playlist', 'save', name]);
  }

  // --------------------------------------------------------------------------
  // Internal Parsers
  // --------------------------------------------------------------------------

  private parseAlbum(raw: RawRecord): LmsAlbum {
    const artworkTrackId = toOptionalString(raw.artwork_track_id);
    const rawArtworkUrl = toOptionalString(raw.artwork_url);

    return {
      id: String(raw.id ?? ''),
      title: toOptionalString(raw.album) ?? toOptionalString(raw.title) ?? 'Unknown Album',
      artist: toOptionalString(raw.artist) ?? 'Various Artists',
      artistId: toOptionalString(raw.artist_id),
      year: toOptionalPositiveInt(raw.year),
      artworkTrackId,
      artworkUrl: this.buildArtworkUrl({
        artworkTrackId,
        artworkUrl: rawArtworkUrl,
      }),
      trackCount: toOptionalPositiveInt(raw.track_count ?? raw.tracks),
      compilation:
        raw.compilation !== undefined ? toBoolean(raw.compilation) : undefined,
    };
  }

  private parsePlaylist(raw: RawRecord): LmsPlaylist {
    return {
      id: String(raw.id ?? ''),
      name: toOptionalString(raw.playlist) ?? toOptionalString(raw.name) ?? 'Untitled Playlist',
      url: toOptionalString(raw.url),
      trackCount: toOptionalPositiveInt(raw.tracks),
    };
  }

  private parseTrack(raw: RawRecord, fallbackIndex?: number): LmsTrack {
    const coverId = toOptionalString(raw.coverid);
    const artworkTrackId = toOptionalString(raw.artwork_track_id);
    const rawArtworkUrl = toOptionalString(raw.artwork_url);

    const rawPlaylistIndex = raw['playlist index'];
    const playlistIndex =
      rawPlaylistIndex !== undefined && rawPlaylistIndex !== null && String(rawPlaylistIndex) !== ''
        ? Math.floor(toNumber(rawPlaylistIndex, fallbackIndex ?? 0))
        : fallbackIndex;

    const id =
      toOptionalString(raw.id) ??
      toOptionalString(raw.track_id) ??
      toOptionalString(raw.url) ??
      String(playlistIndex ?? '');

    return {
      id,
      title: toOptionalString(raw.title) ?? toOptionalString(raw.track) ?? 'Unknown Title',
      artist:
        toOptionalString(raw.artist) ??
        toOptionalString(raw.trackartist) ??
        toOptionalString(raw.albumartist) ??
        toOptionalString(raw.composer) ??
        'Unknown Artist',
      album: toOptionalString(raw.album) ?? '',
      albumId: toOptionalString(raw.album_id),
      artistId: toOptionalString(raw.artist_id),
      genre: toOptionalString(raw.genre),
      year: toOptionalPositiveInt(raw.year),
      trackNumber: toOptionalPositiveInt(raw.tracknum),
      discNumber: toOptionalPositiveInt(raw.disc),
      duration: Math.max(0, toNumber(raw.duration, 0)),
      coverId: coverId ?? artworkTrackId,
      artworkUrl: this.buildArtworkUrl({
        coverId,
        artworkTrackId,
        artworkUrl: rawArtworkUrl,
      }),
      bitrate: toOptionalString(raw.bitrate),
      sampleRate: toOptionalPositiveNumber(raw.samplerate),
      sampleSize: toOptionalPositiveNumber(raw.samplesize),
      type: toOptionalString(raw.type),
      url: toOptionalString(raw.url),
      playlistIndex,
    };
  }
}
