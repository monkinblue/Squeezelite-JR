import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import * as Electron from 'electron';
import type {
  LmsPlayerStatus,
  LmsTrack,
  PlaybackAction,
  SleepPreventionMode,
  WindowsConfig,
} from '../../src/shared/types';

export interface WindowsNativeCallbacks {
  getMainWindow: () => Electron.BrowserWindow | null;
  onPlaybackAction: (action: PlaybackAction) => void;
  onVolumeDelta: (delta: number) => void;
  onToggleMute: () => void;
  onToggleRunInBackground: (enabled: boolean) => void;
  onRequestQuit: () => void;
  fetchArtworkBuffer?: (url: string) => Promise<Buffer | null>;
}

type ThumbarGlyph = 'prev' | 'play' | 'pause' | 'next';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Buffer): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createThumbarPngBuffer(glyph: ThumbarGlyph): Buffer {
  const size = 16;
  const rgba = Buffer.alloc(size * size * 4);

  const setPixel = (x: number, y: number, alpha = 255) => {
    if (x < 0 || x >= size || y < 0 || y >= size) {
      return;
    }
    const idx = (y * size + x) * 4;
    rgba[idx] = 245;
    rgba[idx + 1] = 245;
    rgba[idx + 2] = 245;
    rgba[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha)));
  };

  const fillRect = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        setPixel(x, y, 255);
      }
    }
  };

  const fillRightTriangle = (xStart: number, xEnd: number, yTop: number, yBottom: number) => {
    const cy = (yTop + yBottom) / 2;
    const maxHalf = (yBottom - yTop) / 2;
    const width = Math.max(1, xEnd - xStart);
    for (let x = xStart; x <= xEnd; x += 1) {
      const t = (x - xStart) / width;
      const half = maxHalf * (1 - t);
      for (let y = yTop; y <= yBottom; y += 1) {
        const dist = Math.abs(y - cy) - half;
        if (dist <= 0) {
          setPixel(x, y, 255);
        } else if (dist < 0.75) {
          setPixel(x, y, (1 - dist / 0.75) * 255);
        }
      }
    }
  };

  const fillLeftTriangle = (xTip: number, xBase: number, yTop: number, yBottom: number) => {
    const cy = (yTop + yBottom) / 2;
    const maxHalf = (yBottom - yTop) / 2;
    const width = Math.max(1, xBase - xTip);
    for (let x = xTip; x <= xBase; x += 1) {
      const t = (xBase - x) / width;
      const half = maxHalf * (1 - t);
      for (let y = yTop; y <= yBottom; y += 1) {
        const dist = Math.abs(y - cy) - half;
        if (dist <= 0) {
          setPixel(x, y, 255);
        } else if (dist < 0.75) {
          setPixel(x, y, (1 - dist / 0.75) * 255);
        }
      }
    }
  };

  switch (glyph) {
    case 'play':
      fillRightTriangle(4, 12, 3, 12);
      break;
    case 'pause':
      fillRect(4, 3, 6, 12);
      fillRect(9, 3, 11, 12);
      break;
    case 'prev':
      fillRect(3, 3, 4, 12);
      fillLeftTriangle(5, 12, 3, 12);
      break;
    case 'next':
      fillRightTriangle(3, 10, 3, 12);
      fillRect(11, 3, 12, 12);
      break;
  }

  return encodeRgbaPng(size, size, rgba);
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

function resolveAssetPath(filename: string): string | null {
  const candidates: string[] = [];
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;

  try {
    if (Electron.app?.isPackaged && typeof resourcesPath === 'string') {
      candidates.push(path.join(resourcesPath, 'assets', filename));
    }
    if (typeof Electron.app?.getAppPath === 'function') {
      candidates.push(path.join(Electron.app.getAppPath(), 'assets', filename));
    }
  } catch {
    // ignore outside Electron runtime
  }

  candidates.push(path.join(process.cwd(), 'assets', filename));
  candidates.push(path.resolve(__dirname, '..', 'assets', filename));
  candidates.push(path.resolve(__dirname, '..', '..', 'assets', filename));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

export class WindowsNativeService {
  private readonly callbacks: WindowsNativeCallbacks;

  private tray: Electron.Tray | null = null;
  private latestStatus: LmsPlayerStatus | null = null;
  private latestPlayerName = 'Squeezelite-JR';
  private runInBackground = true;

  private registeredShortcuts = new Set<string>();
  private powerSaveBlockerId: number | null = null;

  private lastNotifiedTrackKey: string | null = null;
  private activeNotification: Electron.Notification | null = null;
  private thumbarIconCache: Partial<Record<ThumbarGlyph, Electron.NativeImage>> = {};
  private lastThumbarPlaying: boolean | null = null;

  constructor(callbacks: WindowsNativeCallbacks) {
    this.callbacks = callbacks;
  }

  public initTray(runInBackground = true): void {
    this.runInBackground = runInBackground;

    if (this.tray && !this.tray.isDestroyed()) {
      this.rebuildTrayUi();
      return;
    }

    const trayIcon = this.loadAssetIcon('tray-icon.png');
    const tray = new Electron.Tray(trayIcon);
    tray.setToolTip('Squeezelite-JR');

    tray.on('click', () => {
      this.restoreAndFocusMainWindow();
    });
    tray.on('double-click', () => {
      this.restoreAndFocusMainWindow();
    });

    this.tray = tray;
    this.rebuildTrayUi();
  }

  public updateTray(
    status: LmsPlayerStatus | null,
    playerName?: string | null,
    runInBackground?: boolean,
  ): void {
    this.latestStatus = status;
    if (typeof playerName === 'string' && playerName.trim().length > 0) {
      this.latestPlayerName = playerName.trim();
    } else if (status?.playerName) {
      this.latestPlayerName = status.playerName;
    }
    if (typeof runInBackground === 'boolean') {
      this.runInBackground = runInBackground;
    }

    if (this.tray && !this.tray.isDestroyed()) {
      this.rebuildTrayUi();
    }

    const isPlaying = status?.mode === 'play';
    if (this.lastThumbarPlaying !== isPlaying) {
      this.updateThumbarButtons(isPlaying);
    }
  }

  public syncGlobalShortcuts(windowsConfig: WindowsConfig): void {
    this.unregisterAllShortcuts();

    if (windowsConfig.globalMediaKeys) {
      this.registerShortcut('MediaPlayPause', () => {
        this.callbacks.onPlaybackAction('toggle');
      });
      this.registerShortcut('MediaNextTrack', () => {
        this.callbacks.onPlaybackAction('next');
      });
      this.registerShortcut('MediaPreviousTrack', () => {
        this.callbacks.onPlaybackAction('prev');
      });
      this.registerShortcut('MediaStop', () => {
        this.callbacks.onPlaybackAction('stop');
      });
    }

    if (windowsConfig.ctrlVolumeHotkeys) {
      // Hardware VolumeUp/VolumeDown may be reserved by Windows/OEM drivers on some systems.
      this.registerShortcut('CommandOrControl+VolumeUp', () => {
        this.callbacks.onVolumeDelta(5);
      });
      this.registerShortcut('CommandOrControl+VolumeDown', () => {
        this.callbacks.onVolumeDelta(-5);
      });
      // Guaranteed keyboard fallback volume hotkeys.
      this.registerShortcut('CommandOrControl+Alt+Up', () => {
        this.callbacks.onVolumeDelta(5);
      });
      this.registerShortcut('CommandOrControl+Alt+Down', () => {
        this.callbacks.onVolumeDelta(-5);
      });
    }
  }

  public syncPowerSaveBlocker(mode: SleepPreventionMode, isPlaying: boolean): void {
    const shouldBlock =
      mode === 'always' || (mode === 'while-playing' && isPlaying);

    if (shouldBlock) {
      const alreadyActive =
        this.powerSaveBlockerId !== null &&
        Electron.powerSaveBlocker.isStarted(this.powerSaveBlockerId);
      if (!alreadyActive) {
        this.powerSaveBlockerId = Electron.powerSaveBlocker.start(
          'prevent-display-sleep',
        );
      }
      return;
    }

    if (this.powerSaveBlockerId !== null) {
      try {
        if (Electron.powerSaveBlocker.isStarted(this.powerSaveBlockerId)) {
          Electron.powerSaveBlocker.stop(this.powerSaveBlockerId);
        }
      } catch {
        // ignore if already stopped
      }
      this.powerSaveBlockerId = null;
    }
  }

  public syncLoginItem(enabled: boolean): void {
    if (process.platform !== 'win32') {
      return;
    }
    try {
      Electron.app.setLoginItemSettings({
        openAtLogin: enabled,
        args: ['--autostart'],
      });
    } catch (err) {
      console.warn('[WindowsNativeService] Failed to update login item settings:', err);
    }
  }

  public async notifyNewTrack(
    track: LmsTrack | null,
    playerName: string,
    config: WindowsConfig,
  ): Promise<boolean> {
    if (!track) {
      this.lastNotifiedTrackKey = null;
      return false;
    }

    const trackKey = `${track.id || ''}|${track.title || ''}|${track.artist || ''}|${track.album || ''}`;
    if (trackKey === this.lastNotifiedTrackKey) {
      return false;
    }
    this.lastNotifiedTrackKey = trackKey;

    if (!config.trackNotifications) {
      return false;
    }

    if (!Electron.Notification.isSupported()) {
      return false;
    }

    const win = this.callbacks.getMainWindow();
    if (
      config.trackNotificationsOnlyWhenUnfocused &&
      win &&
      !win.isDestroyed() &&
      win.isFocused()
    ) {
      return false;
    }

    let icon: Electron.NativeImage | undefined;
    if (track.artworkUrl && this.callbacks.fetchArtworkBuffer) {
      try {
        const buffer = await this.callbacks.fetchArtworkBuffer(track.artworkUrl);
        if (buffer && buffer.length > 0) {
          const artworkImage = Electron.nativeImage.createFromBuffer(buffer);
          if (!artworkImage.isEmpty()) {
            icon = artworkImage.resize({ width: 64, height: 64, quality: 'good' });
          }
        }
      } catch {
        // Fall back to app icon if artwork fetch fails
      }
    }

    if (!icon) {
      const appIcon = this.loadAssetIcon('icon.png');
      if (!appIcon.isEmpty()) {
        icon = appIcon.resize({ width: 64, height: 64, quality: 'good' });
      }
    }

    const title = track.title?.trim() || 'Now Playing';
    const metaParts = [track.artist?.trim(), track.album?.trim()].filter(
      (part): part is string => Boolean(part),
    );
    const body =
      metaParts.length > 0
        ? metaParts.join(' — ')
        : playerName.trim() || 'Squeezelite-JR';

    try {
      const notification = new Electron.Notification({
        title,
        body,
        subtitle: playerName.trim() || undefined,
        icon,
        silent: true,
      });

      notification.on('click', () => {
        this.restoreAndFocusMainWindow();
      });

      this.closeActiveNotification();
      this.activeNotification = notification;
      notification.show();
      return true;
    } catch (err) {
      console.warn('[WindowsNativeService] Failed to display track notification:', err);
      return false;
    }
  }

  public async sendTestNotification(): Promise<boolean> {
    if (!Electron.Notification.isSupported()) {
      return false;
    }

    const appIcon = this.loadAssetIcon('icon.png');
    const icon = !appIcon.isEmpty()
      ? appIcon.resize({ width: 64, height: 64, quality: 'good' })
      : undefined;

    try {
      const notification = new Electron.Notification({
        title: 'Squeezelite-JR',
        body: 'Track notifications are active and ready.',
        icon,
        silent: true,
      });
      notification.on('click', () => {
        this.restoreAndFocusMainWindow();
      });
      this.closeActiveNotification();
      this.activeNotification = notification;
      notification.show();
      return true;
    } catch (err) {
      console.warn('[WindowsNativeService] Failed to send test notification:', err);
      return false;
    }
  }

  public updateThumbarButtons(isPlaying: boolean): void {
    if (process.platform !== 'win32') {
      return;
    }

    const win = this.callbacks.getMainWindow();
    if (!win || win.isDestroyed()) {
      return;
    }

    try {
      const ok = win.setThumbarButtons([
        {
          tooltip: 'Previous Track',
          icon: this.getThumbarIcon('prev'),
          click: () => {
            this.callbacks.onPlaybackAction('prev');
          },
        },
        {
          tooltip: isPlaying ? 'Pause' : 'Play',
          icon: this.getThumbarIcon(isPlaying ? 'pause' : 'play'),
          click: () => {
            this.callbacks.onPlaybackAction('toggle');
          },
        },
        {
          tooltip: 'Next Track',
          icon: this.getThumbarIcon('next'),
          click: () => {
            this.callbacks.onPlaybackAction('next');
          },
        },
      ]);

      if (ok) {
        this.lastThumbarPlaying = isPlaying;
      }
    } catch (err) {
      console.warn('[WindowsNativeService] Failed to update taskbar thumbar buttons:', err);
    }
  }

  public dispose(): void {
    this.unregisterAllShortcuts();

    if (this.powerSaveBlockerId !== null) {
      try {
        if (Electron.powerSaveBlocker.isStarted(this.powerSaveBlockerId)) {
          Electron.powerSaveBlocker.stop(this.powerSaveBlockerId);
        }
      } catch {
        // ignore
      }
      this.powerSaveBlockerId = null;
    }

    if (this.tray) {
      try {
        if (!this.tray.isDestroyed()) {
          this.tray.destroy();
        }
      } catch {
        // ignore
      }
      this.tray = null;
    }

    this.closeActiveNotification();
    this.thumbarIconCache = {};
    this.lastThumbarPlaying = null;
  }

  private closeActiveNotification(): void {
    if (this.activeNotification) {
      try {
        this.activeNotification.close();
      } catch {
        // ignore
      }
      this.activeNotification = null;
    }
  }

  private rebuildTrayUi(): void {
    if (!this.tray || this.tray.isDestroyed()) {
      return;
    }

    const status = this.latestStatus;
    const playerName = status?.playerName || this.latestPlayerName || 'Squeezelite-JR';
    const track = status?.currentTrack ?? null;
    const isPlaying = status?.mode === 'play';
    const isMuted = Boolean(status?.muted);

    let tooltip = `Squeezelite-JR — ${playerName}`;
    if (track?.title) {
      const artistSuffix = track.artist ? ` - ${track.artist}` : '';
      tooltip = `Squeezelite-JR (${playerName})\n${track.title}${artistSuffix}`;
    }
    this.tray.setToolTip(truncateText(tooltip, 127));

    const headerLabel = track?.title
      ? truncateText(`${playerName}: ${track.title}`, 58)
      : truncateText(`${playerName} — Idle`, 58);

    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: headerLabel,
        enabled: false,
      },
    ];

    if (track?.artist) {
      template.push({
        label: truncateText(`  ${track.artist}`, 58),
        enabled: false,
      });
    }

    template.push(
      {
        label: 'Show / Hide Squeezelite-JR',
        click: () => {
          this.toggleMainWindowVisibility();
        },
      },
      { type: 'separator' },
      {
        label: isPlaying ? 'Pause' : 'Play / Pause',
        click: () => {
          this.callbacks.onPlaybackAction('toggle');
        },
      },
      {
        label: 'Previous Track',
        click: () => {
          this.callbacks.onPlaybackAction('prev');
        },
      },
      {
        label: 'Next Track',
        click: () => {
          this.callbacks.onPlaybackAction('next');
        },
      },
      {
        label: isMuted ? 'Unmute' : 'Mute Toggle',
        click: () => {
          this.callbacks.onToggleMute();
        },
      },
      { type: 'separator' },
      {
        label: 'Run in Background',
        type: 'checkbox',
        checked: this.runInBackground,
        click: (menuItem) => {
          this.runInBackground = menuItem.checked;
          this.callbacks.onToggleRunInBackground(menuItem.checked);
        },
      },
      {
        label: 'Quit Squeezelite-JR',
        click: () => {
          this.callbacks.onRequestQuit();
        },
      },
    );

    const contextMenu = Electron.Menu.buildFromTemplate(template);
    this.tray.setContextMenu(contextMenu);
  }

  private restoreAndFocusMainWindow(): void {
    const win = this.callbacks.getMainWindow();
    if (!win || win.isDestroyed()) {
      return;
    }
    if (win.isMinimized()) {
      win.restore();
    }
    if (!win.isVisible()) {
      win.show();
    }
    win.focus();
  }

  private toggleMainWindowVisibility(): void {
    const win = this.callbacks.getMainWindow();
    if (!win || win.isDestroyed()) {
      return;
    }
    if (win.isVisible() && !win.isMinimized()) {
      win.hide();
    } else {
      this.restoreAndFocusMainWindow();
    }
  }

  private registerShortcut(accelerator: string, handler: () => void): void {
    try {
      const ok = Electron.globalShortcut.register(accelerator, handler);
      if (ok) {
        this.registeredShortcuts.add(accelerator);
      }
    } catch {
      // Some accelerators (e.g. hardware VolumeUp/VolumeDown) can fail on certain Windows configs
    }
  }

  private unregisterAllShortcuts(): void {
    for (const accelerator of this.registeredShortcuts) {
      try {
        Electron.globalShortcut.unregister(accelerator);
      } catch {
        // ignore if app is quitting or shortcut already unregistered
      }
    }
    this.registeredShortcuts.clear();
  }

  private loadAssetIcon(filename: string): Electron.NativeImage {
    const assetPath = resolveAssetPath(filename);
    if (!assetPath) {
      return Electron.nativeImage.createEmpty();
    }
    try {
      const image = Electron.nativeImage.createFromPath(assetPath);
      return image.isEmpty() ? Electron.nativeImage.createEmpty() : image;
    } catch {
      return Electron.nativeImage.createEmpty();
    }
  }

  private getThumbarIcon(glyph: ThumbarGlyph): Electron.NativeImage {
    const cached = this.thumbarIconCache[glyph];
    if (cached && !cached.isEmpty()) {
      return cached;
    }
    const pngBuffer = createThumbarPngBuffer(glyph);
    const image = Electron.nativeImage.createFromBuffer(pngBuffer);
    this.thumbarIconCache[glyph] = image;
    return image;
  }
}
