import fs from 'node:fs';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  ipcMain,
  nativeImage,
  protocol,
  screen,
  shell,
  type WebContents,
} from 'electron';
import {
  IPC_CHANNELS,
  type AlbumQueryOptions,
  type AppSettings,
  type DeepPartial,
  type LmsConfig,
  type LmsFolderItem,
  type LmsPlayerStatus,
  type PlaybackAction,
  type PlayerAudioPrefs,
  type QueueCommand,
  type ShortcutAction,
  type SqueezeliteConfig,
  type WebviewSkin,
  type WindowBounds,
  type WindowState,
} from '../src/shared/types';
import { DenonAvrClient, discoverDenonAvrs } from './services/denonAvr';
import { LmsManager, type LmsNewTrackEvent } from './services/lmsManager';
import { SettingsStore } from './services/settingsStore';
import { SqueezeliteManager } from './services/squeezeliteProcess';
import { WindowsNativeService } from './services/windowsNative';
import { sendWakeOnLan } from './services/wol';

// Register custom privileged scheme for authenticated LMS artwork proxy before app ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'lms-art',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
]);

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
let isMiniPlayer = false;
let savedNormalBounds: {
  x: number;
  y: number;
  width: number;
  height: number;
  isMaximized: boolean;
} | null = null;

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
      isMiniPlayer,
      zoomFactor: currentZoomFactor,
    };
  }
  return {
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: mainWindow.isFullScreen(),
    isMiniPlayer,
    zoomFactor: currentZoomFactor,
  };
}

function toggleMiniPlayerMode(forceEnabled?: boolean): WindowState {
  if (!mainWindow || mainWindow.isDestroyed()) {
    isMiniPlayer = false;
    return getWindowState();
  }

  const nextEnabled = typeof forceEnabled === 'boolean' ? forceEnabled : !isMiniPlayer;
  if (nextEnabled === isMiniPlayer) {
    return getWindowState();
  }

  if (nextEnabled) {
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
    const wasMaximized = mainWindow.isMaximized();
    const normal = mainWindow.getNormalBounds();
    savedNormalBounds = {
      x: normal.x,
      y: normal.y,
      width: Math.max(960, normal.width),
      height: Math.max(620, normal.height),
      isMaximized: wasMaximized,
    };
    if (wasMaximized) {
      mainWindow.unmaximize();
    }

    isMiniPlayer = true;
    const display = screen.getDisplayMatching(normal);
    const workArea = display.workArea;
    const miniWidth = 420;
    const miniHeight = 112;
    const targetX = Math.max(workArea.x, workArea.x + workArea.width - miniWidth - 24);
    const targetY = Math.max(workArea.y, workArea.y + workArea.height - miniHeight - 24);

    mainWindow.setMinimumSize(380, 96);
    mainWindow.setResizable(false);
    mainWindow.setAlwaysOnTop(true, 'floating');
    mainWindow.setBounds(
      { x: targetX, y: targetY, width: miniWidth, height: miniHeight },
      false,
    );
  } else {
    isMiniPlayer = false;
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(960, 620);

    const restore = savedNormalBounds;
    if (restore) {
      mainWindow.setBounds(
        {
          x: restore.x,
          y: restore.y,
          width: Math.max(960, restore.width),
          height: Math.max(620, restore.height),
        },
        false,
      );
      if (restore.isMaximized) {
        mainWindow.maximize();
      }
    } else {
      mainWindow.setSize(1360, 860, false);
      mainWindow.center();
    }
  }

  emitWindowState();
  return getWindowState();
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
      if (lower === 'm' && input.shift) {
        event.preventDefault();
        toggleMiniPlayerMode();
        return;
      }
      if (lower === 'k' && !input.shift) {
        trigger('command-palette');
        return;
      }
      if (lower === 'a' && input.shift) {
        trigger('toggle-avr');
        return;
      }
    }
  });
}

function isBoundsVisibleOnAnyDisplay(bounds: WindowBounds): boolean {
  if (typeof bounds.x !== 'number' || typeof bounds.y !== 'number') {
    return false;
  }
  const displays = screen.getAllDisplays();
  const minVisibleMargin = 60;
  return displays.some(({ workArea }) => {
    const overlapX =
      Math.min(bounds.x! + bounds.width, workArea.x + workArea.width) -
      Math.max(bounds.x!, workArea.x);
    const overlapY =
      Math.min(bounds.y! + bounds.height, workArea.y + workArea.height) -
      Math.max(bounds.y!, workArea.y);
    return overlapX >= minVisibleMargin && overlapY >= minVisibleMargin;
  });
}

let saveBoundsTimer: NodeJS.Timeout | null = null;

function schedulePersistWindowBounds(win: BrowserWindow): void {
  if (saveBoundsTimer) {
    clearTimeout(saveBoundsTimer);
  }
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null;
    if (!win || win.isDestroyed() || win.isFullScreen() || isMiniPlayer) {
      return;
    }
    const normal = win.getNormalBounds();
    if (normal.width < 400 || normal.height < 100) {
      return;
    }
    const nextBounds: WindowBounds = {
      x: normal.x,
      y: normal.y,
      width: normal.width,
      height: normal.height,
      isMaximized: win.isMaximized(),
    };
    settingsStore.update({ windows: { windowBounds: nextBounds } });
  }, 450);
  saveBoundsTimer.unref?.();
}

function createMainWindow(settings: AppSettings): BrowserWindow {
  const iconPath = resolveAssetPath('icon.png');
  const windowIcon = iconPath ? nativeImage.createFromPath(iconPath) : undefined;

  const savedBounds = settings.windows.windowBounds;
  const width =
    savedBounds && Number.isFinite(savedBounds.width)
      ? Math.max(960, Math.round(savedBounds.width))
      : 1360;
  const height =
    savedBounds && Number.isFinite(savedBounds.height)
      ? Math.max(620, Math.round(savedBounds.height))
      : 860;
  const hasVisiblePosition = Boolean(savedBounds && isBoundsVisibleOnAnyDisplay(savedBounds));

  const win = new BrowserWindow({
    width,
    height,
    ...(hasVisiblePosition && savedBounds ? { x: savedBounds.x, y: savedBounds.y } : {}),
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

    if (savedBounds?.isMaximized && !shouldStartHidden) {
      win.maximize();
    }

    if (!shouldStartHidden) {
      win.show();
    }

    windowsNative?.updateThumbarButtons(
      lmsManager.getActivePlayerStatus()?.mode === 'play',
    );
    emitWindowState();
  });

  win.on('maximize', () => {
    emitWindowState();
    schedulePersistWindowBounds(win);
  });
  win.on('unmaximize', () => {
    emitWindowState();
    schedulePersistWindowBounds(win);
  });
  win.on('resize', () => {
    schedulePersistWindowBounds(win);
  });
  win.on('move', () => {
    schedulePersistWindowBounds(win);
  });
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
      const currentSettings = settingsStore.get();
      if (
        currentSettings.avr.enabled &&
        currentSettings.avr.routeCtrlVolumeToAvr &&
        avrClient.getState().connected
      ) {
        const direction = delta >= 0 ? 'up' : 'down';
        void avrClient.volumeStep(direction).catch((err) => {
          console.warn('[main] AVR volume hotkey failed:', err);
        });
        return;
      }
      void lmsManager.adjustVolume(delta).catch((err) => {
        console.warn('[main] Volume hotkey failed:', err);
      });
    },
    onToggleMute: () => {
      const currentSettings = settingsStore.get();
      if (
        currentSettings.avr.enabled &&
        currentSettings.avr.routeCtrlVolumeToAvr &&
        avrClient.getState().connected
      ) {
        void avrClient.setMute('toggle').catch((err) => {
          console.warn('[main] AVR mute hotkey failed:', err);
        });
        return;
      }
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
  ipcMain.handle(IPC_CHANNELS.LMS_GET_PLAYERS, async (_event, forceRefresh?: boolean) => {
    if (forceRefresh) {
      await lmsManager.refreshAll();
    }
    return lmsManager.getPlayers();
  });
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
  ipcMain.handle(
    IPC_CHANNELS.LMS_SYNC_PLAYERS,
    (_event, leaderPlayerId: string, joiningPlayerId: string) =>
      lmsManager.syncPlayers(leaderPlayerId, joiningPlayerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_UNSYNC_PLAYER, (_event, playerId: string) =>
    lmsManager.unsyncPlayer(playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_RENAME_PLAYER, (_event, playerId: string, name: string) =>
    lmsManager.renamePlayer(playerId, name),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_TRIGGER_RESCAN,
    (_event, mode: 'rescan' | 'wipecache') => lmsManager.triggerRescan(mode),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_SET_SLEEP_TIMER,
    (_event, seconds: number, playerId?: string) => lmsManager.setSleepTimer(seconds, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_PLAYER_AUDIO_PREFS, (_event, playerId?: string) =>
    lmsManager.getPlayerAudioPrefs(playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_SET_PLAYER_AUDIO_PREFS,
    (_event, patch: Partial<PlayerAudioPrefs>, playerId?: string) =>
      lmsManager.setPlayerAudioPrefs(patch, playerId),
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
  ipcMain.handle(IPC_CHANNELS.LMS_GET_MUSIC_FOLDER, (_event, folderId?: string) =>
    lmsManager.getMusicFolder(folderId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_PLAY_FOLDER_ITEM,
    (_event, item: LmsFolderItem, cmd?: QueueCommand, playerId?: string) =>
      lmsManager.playFolderItem(item, cmd, playerId),
  );
  ipcMain.handle(IPC_CHANNELS.LMS_GET_RADIOS_AND_APPS, () => lmsManager.getRadiosAndApps());
  ipcMain.handle(IPC_CHANNELS.LMS_GET_BROWSE_ITEMS, (_event, cmd: string, itemId?: string) =>
    lmsManager.getBrowseItems(cmd, itemId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_PLAY_BROWSE_ITEM,
    (_event, cmd: string, itemId: string, playerId?: string) =>
      lmsManager.playBrowseItem(cmd, itemId, playerId),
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
    IPC_CHANNELS.LMS_PLAY_ALBUM_FROM_TRACK,
    (_event, albumId: string, trackIndex: number, playerId?: string) =>
      lmsManager.playAlbumFromTrack(albumId, trackIndex, playerId),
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
  ipcMain.handle(
    IPC_CHANNELS.LMS_MOVE_QUEUE_ITEM,
    (_event, fromIndex: number, toIndex: number, playerId?: string) =>
      lmsManager.moveQueueItem(fromIndex, toIndex, playerId),
  );
  ipcMain.handle(
    IPC_CHANNELS.LMS_GET_QUEUE_SLICE,
    (_event, start: number, limit: number, playerId?: string) =>
      lmsManager.getQueueSlice(start, limit, playerId),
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
  ipcMain.handle(IPC_CHANNELS.AVR_DISCOVER, (_event, timeoutMs?: number) =>
    discoverDenonAvrs(timeoutMs),
  );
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
  ipcMain.handle(IPC_CHANNELS.AVR_SET_ZONE2_POWER, (_event, on: boolean) =>
    avrClient.setZone2Power(on),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SET_ZONE2_VOLUME, (_event, volume: number) =>
    avrClient.setZone2Volume(volume),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SET_ZONE2_MUTE, (_event, muted: boolean | 'toggle') =>
    avrClient.setZone2Mute(muted),
  );
  ipcMain.handle(IPC_CHANNELS.AVR_SET_ZONE2_INPUT, (_event, sourceCode: string) =>
    avrClient.setZone2Input(sourceCode),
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
  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MINI_PLAYER, (_event, enabled?: boolean) =>
    toggleMiniPlayerMode(enabled),
  );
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

  // Register authenticated artwork proxy protocol (enables Basic Auth artwork & CORS-free canvas sampling)
  protocol.handle('lms-art', async (request) => {
    try {
      const parsed = new URL(request.url);
      const targetUrl = parsed.searchParams.get('url');
      if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
        return new Response('Invalid artwork URL', { status: 400 });
      }
      const headers = lmsManager.getArtworkRequestHeaders(targetUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const upstream = await fetch(targetUrl, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        if (!upstream.ok) {
          return new Response(null, { status: upstream.status });
        }
        const buf = await upstream.arrayBuffer();
        const contentType = upstream.headers.get('content-type') || 'image/jpeg';
        return new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
          },
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      return new Response(null, { status: 502 });
    }
  });

  wireServices();
  registerIpcHandlers();

  lmsManager.setUseArtworkProxy(true);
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
