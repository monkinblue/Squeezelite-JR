import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  ipcMain,
  nativeImage,
  shell,
  type WebContents,
} from 'electron';
import {
  IPC_CHANNELS,
  type AlbumQueryOptions,
  type AppSettings,
  type DeepPartial,
  type LmsConfig,
  type LmsPlayerStatus,
  type PlaybackAction,
  type QueueCommand,
  type ShortcutAction,
  type SqueezeliteConfig,
  type WebviewSkin,
  type WindowState,
} from '../src/shared/types';
import { DenonAvrClient } from './services/denonAvr';
import { LmsManager, type LmsNewTrackEvent } from './services/lmsManager';
import { SettingsStore } from './services/settingsStore';
import { SqueezeliteManager } from './services/squeezeliteProcess';
import { WindowsNativeService } from './services/windowsNative';
import { sendWakeOnLan } from './services/wol';

// Set Windows App User Model ID so native notifications display "Squeezelite-JR"
if (process.platform === 'win32') {
  app.setAppUserModelId('com.squeezelitejr.app');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let isQuitting = false;
let currentZoomFactor = 1.0;

const settingsStore = new SettingsStore();
const lmsManager = new LmsManager();
const squeezeliteManager = new SqueezeliteManager();
const avrClient = new DenonAvrClient();
let windowsNative: WindowsNativeService | null = null;
let lastSqueezeliteConfigSignature = '';

function resolveAssetPath(filename: string): string | null {
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    ...(app.isPackaged && resourcesPath ? [path.join(resourcesPath, 'assets', filename)] : []),
    path.join(app.getAppPath(), 'assets', filename),
    path.join(process.cwd(), 'assets', filename),
    path.resolve(__dirname, '..', 'assets', filename),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function broadcastToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function getWindowState(): WindowState {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return {
      isMaximized: false,
      isFullScreen: false,
      zoomFactor: currentZoomFactor,
    };
  }
  return {
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: mainWindow.isFullScreen(),
    zoomFactor: currentZoomFactor,
  };
}

function emitWindowState(): void {
  broadcastToRenderer(IPC_CHANNELS.EVENT_WINDOW_STATE_CHANGED, getWindowState());
}

function clampZoom(factor: number): number {
  const safe = Number.isFinite(factor) ? factor : 1.0;
  return Math.round(Math.max(0.5, Math.min(2.0, safe)) * 100) / 100;
}

function applyZoomFactor(factor: number, persist = true): number {
  const next = clampZoom(factor);
  currentZoomFactor = next;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(next);
  }
  if (persist) {
    const current = settingsStore.get();
    if (Math.abs(current.windows.zoomFactor - next) > 0.001) {
      settingsStore.update({ windows: { zoomFactor: next } });
    }
  }
  emitWindowState();
  return next;
}

function buildSqueezeliteRestartSignature(config: SqueezeliteConfig, lmsHost?: string): string {
  return JSON.stringify({
    playerName: config.playerName,
    macAddress: config.macAddress,
    outputDevice: config.outputDevice,
    wasapiExclusive: config.wasapiExclusive,
    latencyMs: config.latencyMs,
    streamBufferKb: config.streamBufferKb,
    outputBufferKb: config.outputBufferKb,
    idleTimeoutSec: config.idleTimeoutSec,
    extraArgs: config.extraArgs,
    lmsHost: lmsHost ?? '',
  });
}

function attachShortcutInterceptor(contents: WebContents): void {
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') {
      return;
    }

    const ctrlOrCmd = input.control || input.meta;
    const key = input.key;
    const lower = key.toLowerCase();

    const trigger = (action: ShortcutAction) => {
      event.preventDefault();
      broadcastToRenderer(IPC_CHANNELS.EVENT_SHORTCUT_TRIGGERED, action);
    };

    if (key === 'F5') {
      trigger('reload');
      return;
    }
    if (key === 'F10') {
      trigger('open-settings');
      return;
    }
    if (key === 'F11') {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
        emitWindowState();
      }
      broadcastToRenderer(IPC_CHANNELS.EVENT_SHORTCUT_TRIGGERED, 'toggle-fullscreen');
      return;
    }
    if (key === 'F12') {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.webContents.isDevToolsOpened()) {
          mainWindow.webContents.closeDevTools();
        } else {
          mainWindow.webContents.openDevTools({ mode: 'detach' });
        }
      }
      broadcastToRenderer(IPC_CHANNELS.EVENT_SHORTCUT_TRIGGERED, 'toggle-devtools');
      return;
    }

    if (ctrlOrCmd && !input.alt) {
      if (key === '=' || key === '+' || input.code === 'NumpadAdd') {
        trigger('zoom-in');
        return;
      }
      if (key === '-' || key === '_' || input.code === 'NumpadSubtract') {
        trigger('zoom-out');
        return;
      }
      if (key === '0' || input.code === 'Numpad0') {
        trigger('zoom-reset');
        return;
      }
      if (lower === 'm' && !input.shift) {
        trigger('toggle-webview');
        return;
      }
      if (lower === 'a' && input.shift) {
        trigger('toggle-avr');
        return;
      }
    }
  });
}

function createMainWindow(settings: AppSettings): BrowserWindow {
  const iconPath = resolveAssetPath('icon.png');
  const windowIcon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;

  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    title: 'Squeezelite-JR',
    backgroundColor: '#09090b',
    show: false,
    icon: windowIcon && !windowIcon.isEmpty() ? windowIcon : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: false,
    },
  });

  currentZoomFactor = clampZoom(settings.windows.zoomFactor);

  attachShortcutInterceptor(win.webContents);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.once('ready-to-show', () => {
    win.webContents.setZoomFactor(currentZoomFactor);

    const launchedWithAutostart = process.argv.includes('--autostart');
    const shouldStartHidden =
      settings.windows.startMinimized ||
      (launchedWithAutostart && settings.windows.runInBackground);

    if (!shouldStartHidden) {
      win.show();
    }

    windowsNative?.updateThumbarButtons(
      lmsManager.getActivePlayerStatus()?.mode === 'play',
    );
    emitWindowState();
  });

  win.on('maximize', () => emitWindowState());
  win.on('unmaximize', () => emitWindowState());
  win.on('enter-full-screen', () => emitWindowState());
  win.on('leave-full-screen', () => emitWindowState());

  win.on('close', (event) => {
    const current = settingsStore.get();
    if (!isQuitting && current.windows.runInBackground) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  return win;
}

function wireServices(): void {
  windowsNative = new WindowsNativeService({
    getMainWindow: () => mainWindow,
    onPlaybackAction: (action: PlaybackAction) => {
      void lmsManager.playbackControl(action).catch((err) => {
        console.warn('[main] Playback hotkey failed:', err);
      });
    },
    onVolumeDelta: (delta: number) => {
      void lmsManager.adjustVolume(delta).catch((err) => {
        console.warn('[main] Volume hotkey failed:', err);
      });
    },
    onToggleMute: () => {
      void lmsManager.setMute('toggle').catch((err) => {
        console.warn('[main] Mute toggle failed:', err);
      });
    },
    onToggleRunInBackground: (enabled: boolean) => {
      settingsStore.update({ windows: { runInBackground: enabled } });
    },
    onRequestQuit: () => {
      isQuitting = true;
      app.quit();
    },
    fetchArtworkBuffer: async (url: string) => {
      try {
        const dataUrl = await lmsManager.fetchArtworkDataUrl(url);
        if (!dataUrl) {
          return null;
        }
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) {
          return null;
        }
        return Buffer.from(dataUrl.slice(commaIdx + 1), 'base64');
      } catch {
        return null;
      }
    },
  });

  settingsStore.on('changed', (next: AppSettings) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_SETTINGS_CHANGED, next);

    lmsManager.setLocalPlayerMac(next.squeezelite.macAddress);
    lmsManager.configure(next.lms);

    const activeHost = lmsManager.getConnectionState().host || next.lms.host || undefined;
    squeezeliteManager.configure(next.squeezelite, activeHost);

    const nextSig = buildSqueezeliteRestartSignature(next.squeezelite, activeHost);
    const sqStatus = squeezeliteManager.getStatus();
    if (!next.squeezelite.enabled && (sqStatus.state === 'running' || sqStatus.state === 'starting')) {
      void squeezeliteManager.stop();
    } else if (
      next.squeezelite.enabled &&
      nextSig !== lastSqueezeliteConfigSignature &&
      (sqStatus.state === 'running' || sqStatus.state === 'starting')
    ) {
      void squeezeliteManager.restart();
    }
    lastSqueezeliteConfigSignature = nextSig;

    avrClient.configure(next.avr);

    const activeStatus = lmsManager.getActivePlayerStatus();
    const isPlaying = activeStatus?.mode === 'play';
    windowsNative?.syncGlobalShortcuts(next.windows);
    windowsNative?.syncPowerSaveBlocker(next.windows.preventMonitorSleep, isPlaying);
    windowsNative?.syncLoginItem(next.windows.startWithWindows);
    windowsNative?.updateTray(activeStatus, undefined, next.windows.runInBackground);

    const desiredZoom = clampZoom(next.windows.zoomFactor);
    if (Math.abs(desiredZoom - currentZoomFactor) > 0.001) {
      applyZoomFactor(desiredZoom, false);
    }
  });

  lmsManager.on('connectionChanged', (state) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_LMS_CONNECTION_CHANGED, state);

    if (state.status === 'connected' && state.host) {
      const current = settingsStore.get();
      squeezeliteManager.configure(current.squeezelite, state.host);
      lastSqueezeliteConfigSignature = buildSqueezeliteRestartSignature(
        current.squeezelite,
        state.host,
      );
    }
  });

  lmsManager.on('playersChanged', (players) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_LMS_PLAYERS_CHANGED, players);
  });

  lmsManager.on('statusChanged', (status: LmsPlayerStatus | null) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_LMS_STATUS_CHANGED, status);

    const current = settingsStore.get();
    const isPlaying = status?.mode === 'play';
    windowsNative?.updateTray(status, status?.playerName, current.windows.runInBackground);
    windowsNative?.syncPowerSaveBlocker(current.windows.preventMonitorSleep, isPlaying);
  });

  lmsManager.on('newTrack', ({ player, track }: LmsNewTrackEvent) => {
    const current = settingsStore.get();
    void windowsNative?.notifyNewTrack(track, player.name, current.windows);
  });

  lmsManager.on('playbackStarted', () => {
    void avrClient.handleLmsPlaybackStarted().catch((err) => {
      console.warn('[main] AVR auto-power on playback failed:', err);
    });
  });

  lmsManager.on('telnetLog', (entry) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_LMS_TELNET_LOG, entry);
  });

  squeezeliteManager.on('statusChanged', (status) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_SQUEEZELITE_STATUS_CHANGED, status);
  });

  avrClient.on('stateChanged', (state) => {
    broadcastToRenderer(IPC_CHANNELS.EVENT_AVR_STATE_CHANGED, state);
  });
}

function registerIpcHandlers(): void {
  // Settings
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => settingsStore.get());
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_event, patch: DeepPartial<AppSettings>) =>
    settingsStore.update(patch),
  );
  ipcMain.handle(IPC_CHANNELS.SETTINGS_RESET, () => settingsStore.reset());

  // LMS Discovery & Connection
  ipcMain.handle(IPC_CHANNELS.LMS_DISCOVER, (_event, timeoutMs?: number) =>
    lmsManager.discover(timeoutMs),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_CONNECT, async (_event, config?: Partial<LmsConfig>) => {
    if (config) {
      settingsStore.update({ lms: config });
    }
    const state = await lmsManager.connect(config);
    if (state.status === 'connected' && state.host) {
      const current = settingsStore.get();
      if (
        current.lms.host !== state.host ||
        current.lms.httpPort !== state.httpPort ||
        current.lms.cliPort !== state.cliPort
      ) {
        settingsStore.update({
          lms: {
            host: state.host,
            httpPort: state.httpPort,
            cliPort: state.cliPort,
          },
        });
      }
    }
    return state;
  });
  ipcMain.handle(IPC_CHANNELS.LMS_DISCONNECT, () => lmsManager.disconnect());
  ipcMain.handle(IPC_CHANNELS.LMS_GET_CONNECTION_STATE, () => lmsManager.getConnectionState());
  ipcMain.handle(IPC_CHANNELS.LMS_TEST_CONNECTION, (_event, config: Partial<LmsConfig>) =>
    lmsManager.testConnection(config),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_WEBVIEW_URL, (_event, skin?: WebviewSkin) =>
    lmsManager.getWebviewUrl(skin),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SEND_TELNET_COMMAND, (_event, command: string) =>
    lmsManager.sendTelnetCommand(command),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_FETCH_ARTWORK_DATA_URL, (_event, url: string) =>
    lmsManager.fetchArtworkDataUrl(url),
  );

  // LMS Players & Playback
  ipcMain.handle(IPC_CHANNELS.LMS_GET_PLAYERS, () => lmsManager.getPlayers());
  ipcMain.handle(IPC_CHANNELS.LMS_SET_ACTIVE_PLAYER, async (_event, playerId: string | null) => {
    const status = await lmsManager.setActivePlayer(playerId);
    settingsStore.update({ lms: { activePlayerId: playerId } });
    return status;
  });
  ipcMain.handle(IPC_CHANNELS.LMS_GET_PLAYER_STATUS, (_event, playerId?: string) =>
    lmsManager.getPlayerStatus(playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_PLAYBACK_CONTROL,
    (_event, action: PlaybackAction, playerId?: string) =>
      lmsManager.playbackControl(action, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SEEK, (_event, seconds: number, playerId?: string) =>
    lmsManager.seek(seconds, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SET_VOLUME, (_event, volume: number, playerId?: string) =>
    lmsManager.setVolume(volume, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_ADJUST_VOLUME, (_event, delta: number, playerId?: string) =>
    lmsManager.adjustVolume(delta, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_SET_MUTE,
    (_event, muted: boolean | 'toggle', playerId?: string) => lmsManager.setMute(muted, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SET_POWER, (_event, power: boolean, playerId?: string) =>
    lmsManager.setPower(power, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SET_SHUFFLE, (_event, mode: 0 | 1 | 2, playerId?: string) =>
    lmsManager.setShuffle(mode, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SET_REPEAT, (_event, mode: 0 | 1 | 2, playerId?: string) =>
    lmsManager.setRepeat(mode, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SYNC_PLAYERS, (_event, masterId: string, targetId: string) =>
    lmsManager.syncPlayers(masterId, targetId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_UNSYNC_PLAYER, (_event, playerId: string) =>
    lmsManager.unsyncPlayer(playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_RENAME_PLAYER, (_event, playerId: string, name: string) =>
    lmsManager.renamePlayer(playerId, name),
  );

  // LMS Queue & Library
  ipcMain.handle(IPC_CHANNELS.LMS_GET_ALBUMS, (_event, options?: AlbumQueryOptions) =>
    lmsManager.getAlbums(options),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_ALBUM_TRACKS, (_event, albumId: string) =>
    lmsManager.getAlbumTracks(albumId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_GET_ARTISTS,
    (_event, start?: number, limit?: number, search?: string) =>
      lmsManager.getArtists(start, limit, search),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_GENRES, (_event, start?: number, limit?: number) =>
    lmsManager.getGenres(start, limit),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_PLAYLISTS, (_event, start?: number, limit?: number) =>
    lmsManager.getPlaylists(start, limit),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_PLAYLIST_TRACKS, (_event, playlistId: string) =>
    lmsManager.getPlaylistTracks(playlistId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_FAVORITES, (_event, itemId?: string) =>
    lmsManager.getFavorites(itemId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_SEARCH, (_event, term: string, limit?: number) =>
    lmsManager.search(term, limit),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_QUEUE_ALBUM,
    (_event, albumId: string, cmd?: QueueCommand, playerId?: string) =>
      lmsManager.queueAlbum(albumId, cmd, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_QUEUE_ARTIST,
    (_event, artistId: string, cmd?: QueueCommand, playerId?: string) =>
      lmsManager.queueArtist(artistId, cmd, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_QUEUE_TRACK,
    (_event, trackId: string, cmd?: QueueCommand, playerId?: string) =>
      lmsManager.queueTrack(trackId, cmd, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_QUEUE_PLAYLIST,
    (_event, playlistId: string, cmd?: QueueCommand, playerId?: string) =>
      lmsManager.queuePlaylist(playlistId, cmd, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_PLAY_FAVORITE,
    (_event, favoriteId: string, cmd?: QueueCommand, playerId?: string) =>
      lmsManager.playFavorite(favoriteId, cmd, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_JUMP_TO_QUEUE_INDEX, (_event, index: number, playerId?: string) =>
    lmsManager.jumpToQueueIndex(index, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_REMOVE_QUEUE_INDEX,
    (_event, index: number, playerId?: string) => lmsManager.removeQueueIndex(index, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_CLEAR_QUEUE, (_event, playerId?: string) =>
    lmsManager.clearQueue(playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_SAVE_QUEUE_AS_PLAYLIST,
    (_event, name: string, playerId?: string) => lmsManager.saveQueueAsPlaylist(name, playerId),
  );

  // Squeezelite Local Player
  ipcMain.handle(IPC_CHANNELS.SQUEEZELITE_LIST_DEVICES, (_event, includeWdmKs?: boolean) =>
    squeezeliteManager.listDevices(Boolean(includeWdmKs)),
  );
  ipcMain.handle(IPC_CHANNELS.SQUEEZELITE_GET_STATUS, () => squeezeliteManager.getStatus());
  ipcMain.handle(IPC_CHANNELS.SQUEEZELITE_START, () => squeezeliteManager.start());
  ipcMain.handle(IPC_CHANNELS.SQUEEZELITE_STOP, () => squeezeliteManager.stop());
  ipcMain.handle(IPC_CHANNELS.SQUEEZELITE_RESTART, () => squeezeliteManager.restart());

  // Denon / Marantz AVR
  ipcMain.handle(IPC_CHANNELS.AVR_GET_STATE, () => avrClient.getState());
  ipcMain.handle(IPC_CHANNELS.AVR_CONNECT, (_event, host?: string, port?: number) =>
    avrClient.connect(host, port),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_DISCONNECT, () => avrClient.disconnect());
  ipcMain.handle(IPC_CHANNELS.AVR_REFRESH, () => avrClient.refresh());
  ipcMain.handle(IPC_CHANNELS.AVR_SET_POWER, (_event, on: boolean) => avrClient.setPower(on));
  ipcMain.handle(IPC_CHANNELS.AVR_SET_VOLUME, (_event, volume: number) =>
    avrClient.setVolume(volume),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_VOLUME_STEP, (_event, direction: 'up' | 'down') =>
    avrClient.volumeStep(direction),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SET_MUTE, (_event, muted: boolean | 'toggle') =>
    avrClient.setMute(muted),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SET_INPUT, (_event, sourceCode: string) =>
    avrClient.setInput(sourceCode),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SET_SOUND_MODE, (_event, modeCode: string) =>
    avrClient.setSoundMode(modeCode),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SEND_RAW, (_event, command: string) =>
    avrClient.sendRaw(command),
  );

  // Wake-on-LAN & System
  ipcMain.handle(
    IPC_CHANNELS.WOL_SEND,
    (_event, macAddress?: string, broadcastAddress?: string, port?: number) => {
      const wolConfig = settingsStore.get().wol;
      return sendWakeOnLan(
        macAddress ?? wolConfig.macAddress,
        broadcastAddress ?? wolConfig.broadcastAddress,
        port ?? wolConfig.port,
      );
    },
  );
  ipcMain.handle(IPC_CHANNELS.SYSTEM_TEST_NOTIFICATION, async () => {
    return (await windowsNative?.sendTestNotification()) ?? false;
  });
  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_APP_INFO, () => ({
    name: 'Squeezelite-JR',
    version: app.getVersion(),
    electronVersion: process.versions.electron,
    platform: process.platform,
    arch: process.arch,
  }));

  // Window & Zoom
  ipcMain.handle(IPC_CHANNELS.WINDOW_GET_STATE, () => getWindowState());
  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    mainWindow?.minimize();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE, () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    emitWindowState();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => {
    mainWindow?.close();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_SET_FULLSCREEN, (_event, fullScreen?: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    const target = typeof fullScreen === 'boolean' ? fullScreen : !mainWindow.isFullScreen();
    mainWindow.setFullScreen(target);
    emitWindowState();
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_DEVTOOLS, () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    if (mainWindow.webContents.isDevToolsOpened()) {
      mainWindow.webContents.closeDevTools();
    } else {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  });
  ipcMain.handle(IPC_CHANNELS.WINDOW_SET_ZOOM, (_event, zoomFactor: number) =>
    applyZoomFactor(zoomFactor, true),
  );
}

// Intercept F5/F10/F11/F12/Zoom AND handle HTTP Basic Auth inside embedded LMS <webview>
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    attachShortcutInterceptor(contents);

    contents.on('login', (loginEvent, _request, _authInfo, callback) => {
      const lms = settingsStore.get().lms;
      if (lms.username) {
        loginEvent.preventDefault();
        callback(lms.username, lms.password);
      }
    });
  }
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('window-all-closed', () => {
  const current = settingsStore.get();
  if (!current.windows.runInBackground && process.platform !== 'darwin') {
    isQuitting = true;
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  lmsManager.dispose();
  avrClient.dispose();
  windowsNative?.dispose();
  void squeezeliteManager.dispose();
});

app.whenReady().then(async () => {
  const settings = settingsStore.load();

  wireServices();
  registerIpcHandlers();

  lmsManager.setLocalPlayerMac(settings.squeezelite.macAddress);
  lmsManager.configure(settings.lms);

  const initialHost = settings.lms.host.trim() || undefined;
  squeezeliteManager.configure(settings.squeezelite, initialHost);
  lastSqueezeliteConfigSignature = buildSqueezeliteRestartSignature(
    settings.squeezelite,
    initialHost,
  );

  avrClient.configure(settings.avr);

  mainWindow = createMainWindow(settings);

  windowsNative?.initTray(settings.windows.runInBackground);
  windowsNative?.syncGlobalShortcuts(settings.windows);
  windowsNative?.syncPowerSaveBlocker(settings.windows.preventMonitorSleep, false);
  windowsNative?.syncLoginItem(settings.windows.startWithWindows);

  // Auto Wake-on-LAN if configured
  if (settings.wol.enabled && settings.wol.autoWakeOnStart && settings.wol.macAddress.trim()) {
    void sendWakeOnLan(
      settings.wol.macAddress,
      settings.wol.broadcastAddress,
      settings.wol.port,
    ).catch((err) => {
      console.warn('[main] Auto Wake-on-LAN failed:', err);
    });
  }

  // Start managed local squeezelite-win.exe player if enabled
  if (settings.squeezelite.enabled && settings.squeezelite.autoStart) {
    void squeezeliteManager.start();
  }

  // Auto-discover or connect to LMS
  if (settings.lms.host.trim() || settings.lms.autoDiscover) {
    void lmsManager.connect();
  }

  // Connect Denon/Marantz AVR if enabled
  if (settings.avr.enabled && settings.avr.host.trim()) {
    void avrClient.connect();
  }
});
