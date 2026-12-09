import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as Electron from 'electron';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type DeepPartial,
  type RoomPreset,
} from '../../src/shared/types';

export interface SettingsStoreOptions {
  filePath?: string;
}

interface EncryptedField {
  __encrypted: string;
}

interface DiskAppSettings extends Omit<AppSettings, 'lms'> {
  lms: Omit<AppSettings['lms'], 'password'> & {
    password: string | EncryptedField;
  };
}

function getElectronApp(): typeof Electron.app | undefined {
  const mod = Electron as Partial<typeof Electron> | undefined;
  return mod && typeof mod.app?.getPath === 'function' ? mod.app : undefined;
}

function getElectronSafeStorage(): typeof Electron.safeStorage | undefined {
  const mod = Electron as Partial<typeof Electron> | undefined;
  return mod && typeof mod.safeStorage?.isEncryptionAvailable === 'function'
    ? mod.safeStorage
    : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEncryptedField(value: unknown): value is EncryptedField {
  return (
    isPlainObject(value) &&
    typeof value.__encrypted === 'string' &&
    value.__encrypted.length > 0
  );
}

function sanitizeRoomPresets(value: unknown): RoomPreset[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: RoomPreset[] = [];
  for (const item of value) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const leaderId = typeof item.leaderId === 'string' ? item.leaderId.trim() : '';
    const rawMembers = Array.isArray(item.memberIds) ? item.memberIds : [];
    const memberIds = Array.from(
      new Set(
        rawMembers
          .filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
          .map((m) => m.trim()),
      ),
    );
    if (!id || !name || !leaderId) continue;
    if (!memberIds.includes(leaderId)) {
      memberIds.unshift(leaderId);
    }
    const createdAt =
      typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
        ? item.createdAt
        : Date.now();
    result.push({ id, name, leaderId, memberIds, createdAt });
  }
  return result;
}

function cloneRoomPresets(presets: RoomPreset[] | undefined): RoomPreset[] {
  if (!Array.isArray(presets)) {
    return [];
  }
  return presets.map((preset) => ({
    ...preset,
    memberIds: [...preset.memberIds],
  }));
}

function cloneSettings(settings: AppSettings): AppSettings {
  return {
    lms: { ...settings.lms },
    squeezelite: { ...settings.squeezelite },
    avr: { ...settings.avr },
    wol: { ...settings.wol },
    windows: {
      ...settings.windows,
      ...(settings.windows.windowBounds
        ? { windowBounds: { ...settings.windows.windowBounds } }
        : {}),
    },
    roomPresets: cloneRoomPresets(settings.roomPresets),
  };
}

function mergeSection<T extends object>(base: T, patch: DeepPartial<T> | undefined): T {
  const result = { ...base } as Record<string, unknown>;
  if (!isPlainObject(patch)) {
    return result as T;
  }

  for (const [key, patchValue] of Object.entries(patch)) {
    if (patchValue === undefined) {
      continue;
    }
    const baseValue = result[key];
    if (isPlainObject(baseValue) && isPlainObject(patchValue)) {
      result[key] = mergeSection(baseValue, patchValue);
    } else if (Array.isArray(patchValue)) {
      result[key] = [...patchValue];
    } else {
      result[key] = patchValue;
    }
  }

  return result as T;
}

/**
 * Generates a locally-administered, unicast MAC address (02:xx:xx:xx:xx:xx)
 * using cryptographically strong random bytes so LMS stably identifies this
 * local Squeezelite-JR instance across restarts.
 */
export function generateVirtualMac(): string {
  const bytes = crypto.randomBytes(5);
  const octets = ['02'];
  for (let i = 0; i < bytes.length; i += 1) {
    octets.push(bytes[i].toString(16).padStart(2, '0'));
  }
  return octets.join(':');
}

/**
 * Pure deep-merge helper for AppSettings. Never mutates `base` or `patch`.
 */
export function deepMergeSettings(
  base: AppSettings,
  patch: DeepPartial<AppSettings>,
): AppSettings {
  const next = cloneSettings(base);
  if (!isPlainObject(patch)) {
    return next;
  }

  return {
    lms: mergeSection(next.lms, patch.lms),
    squeezelite: mergeSection(next.squeezelite, patch.squeezelite),
    avr: mergeSection(next.avr, patch.avr),
    wol: mergeSection(next.wol, patch.wol),
    windows: mergeSection(next.windows, patch.windows),
    roomPresets:
      patch.roomPresets !== undefined
        ? sanitizeRoomPresets(patch.roomPresets)
        : next.roomPresets,
  };
}

export class SettingsStore extends EventEmitter {
  private customFilePath: string | null;
  private resolvedFilePath: string | null = null;
  private settings: AppSettings;
  private loaded = false;

  constructor(options?: string | SettingsStoreOptions) {
    super();
    if (typeof options === 'string') {
      this.customFilePath = options;
    } else {
      this.customFilePath = options?.filePath ?? null;
    }
    this.settings = cloneSettings(DEFAULT_APP_SETTINGS);
  }

  public getFilePath(): string {
    if (this.customFilePath) {
      return this.customFilePath;
    }
    if (!this.resolvedFilePath) {
      const electronApp = getElectronApp();
      const baseDir = electronApp
        ? electronApp.getPath('userData')
        : path.join(os.tmpdir(), 'squeezelite-jr');
      this.resolvedFilePath = path.join(baseDir, 'settings.json');
    }
    return this.resolvedFilePath;
  }

  public load(): AppSettings {
    const filePath = this.getFilePath();
    let rawDisk: unknown = null;
    let fileExists = false;

    if (fs.existsSync(filePath)) {
      fileExists = true;
      try {
        const content = fs.readFileSync(filePath, 'utf8');
        if (content.trim().length > 0) {
          rawDisk = JSON.parse(content);
        }
      } catch (err) {
        console.warn('[SettingsStore] Failed to parse settings file, using defaults:', err);
        rawDisk = null;
      }
    }

    let decryptedPassword: string | undefined;
    let needsSave = !fileExists;

    if (isPlainObject(rawDisk) && isPlainObject(rawDisk.lms)) {
      const rawPassword = rawDisk.lms.password;
      if (isEncryptedField(rawPassword)) {
        decryptedPassword = this.decryptPassword(rawPassword.__encrypted);
      } else if (typeof rawPassword === 'string') {
        decryptedPassword = rawPassword;
        // If encryption is now available and a plaintext password was stored, re-save encrypted.
        if (rawPassword.length > 0 && this.canEncrypt()) {
          needsSave = true;
        }
      }
    }

    const sanitizedPatch = this.sanitizeDiskPatch(rawDisk, decryptedPassword);
    this.settings = deepMergeSettings(DEFAULT_APP_SETTINGS, sanitizedPatch);

    if (!this.settings.squeezelite.macAddress || !this.settings.squeezelite.macAddress.trim()) {
      this.settings.squeezelite.macAddress = generateVirtualMac();
      needsSave = true;
    }

    this.loaded = true;

    if (needsSave) {
      this.saveToDisk(this.settings);
    }

    return cloneSettings(this.settings);
  }

  public get(): AppSettings {
    if (!this.loaded) {
      return this.load();
    }
    return cloneSettings(this.settings);
  }

  public update(patch: DeepPartial<AppSettings>): AppSettings {
    if (!this.loaded) {
      this.load();
    }

    const merged = deepMergeSettings(this.settings, patch);
    if (!merged.squeezelite.macAddress || !merged.squeezelite.macAddress.trim()) {
      merged.squeezelite.macAddress = generateVirtualMac();
    }

    this.settings = merged;
    this.saveToDisk(this.settings);

    const snapshot = cloneSettings(this.settings);
    this.emit('changed', snapshot);
    return cloneSettings(snapshot);
  }

  public reset(): AppSettings {
    const fresh = cloneSettings(DEFAULT_APP_SETTINGS);
    fresh.squeezelite.macAddress = generateVirtualMac();

    this.settings = fresh;
    this.loaded = true;
    this.saveToDisk(this.settings);

    const snapshot = cloneSettings(this.settings);
    this.emit('changed', snapshot);
    return cloneSettings(snapshot);
  }

  private canEncrypt(): boolean {
    try {
      const storage = getElectronSafeStorage();
      return Boolean(storage && storage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  private encryptPassword(password: string): string | EncryptedField {
    if (!password) {
      return '';
    }
    if (!this.canEncrypt()) {
      return password;
    }
    try {
      const storage = getElectronSafeStorage();
      if (!storage) {
        return password;
      }
      const encrypted = storage.encryptString(password);
      return { __encrypted: encrypted.toString('base64') };
    } catch (err) {
      console.warn('[SettingsStore] safeStorage.encryptString failed, falling back to plaintext:', err);
      return password;
    }
  }

  private decryptPassword(base64Payload: string): string {
    if (!this.canEncrypt()) {
      console.warn('[SettingsStore] Encrypted password found but safeStorage is unavailable.');
      return '';
    }
    try {
      const storage = getElectronSafeStorage();
      if (!storage) {
        return '';
      }
      const buffer = Buffer.from(base64Payload, 'base64');
      return storage.decryptString(buffer);
    } catch (err) {
      console.warn('[SettingsStore] Failed to decrypt stored LMS password:', err);
      return '';
    }
  }

  private sanitizeDiskPatch(
    rawDisk: unknown,
    decryptedPassword: string | undefined,
  ): DeepPartial<AppSettings> {
    if (!isPlainObject(rawDisk)) {
      return {};
    }

    const patch: DeepPartial<AppSettings> = {};

    if (isPlainObject(rawDisk.lms)) {
      const lmsCopy: Record<string, unknown> = { ...rawDisk.lms };
      if (decryptedPassword !== undefined) {
        lmsCopy.password = decryptedPassword;
      } else if (isEncryptedField(lmsCopy.password)) {
        lmsCopy.password = '';
      }
      patch.lms = lmsCopy as DeepPartial<AppSettings['lms']>;
    }

    if (isPlainObject(rawDisk.squeezelite)) {
      patch.squeezelite = { ...rawDisk.squeezelite } as DeepPartial<AppSettings['squeezelite']>;
    }

    if (isPlainObject(rawDisk.avr)) {
      patch.avr = { ...rawDisk.avr } as DeepPartial<AppSettings['avr']>;
    }

    if (isPlainObject(rawDisk.wol)) {
      patch.wol = { ...rawDisk.wol } as DeepPartial<AppSettings['wol']>;
    }

    if (isPlainObject(rawDisk.windows)) {
      patch.windows = { ...rawDisk.windows } as DeepPartial<AppSettings['windows']>;
    }

    if (Array.isArray(rawDisk.roomPresets)) {
      patch.roomPresets = sanitizeRoomPresets(rawDisk.roomPresets);
    }

    return patch;
  }

  private serializeForDisk(settings: AppSettings): DiskAppSettings {
    const cloned = cloneSettings(settings);
    return {
      ...cloned,
      lms: {
        ...cloned.lms,
        password: this.encryptPassword(cloned.lms.password),
      },
    };
  }

  private saveToDisk(settings: AppSettings): void {
    const targetPath = this.getFilePath();
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });

    const payload = JSON.stringify(this.serializeForDisk(settings), null, 2);
    const tmpName = `.${path.basename(targetPath)}.${process.pid}.${Date.now()}.${crypto
      .randomBytes(4)
      .toString('hex')}.tmp`;
    const tmpPath = path.join(dir, tmpName);

    try {
      fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      try {
        fs.renameSync(tmpPath, targetPath);
      } catch (renameErr) {
        // On Windows, transient AV/indexer locks can occasionally cause EPERM/EBUSY on rename.
        const code = (renameErr as NodeJS.ErrnoException)?.code;
        if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
          fs.copyFileSync(tmpPath, targetPath);
          try {
            fs.unlinkSync(tmpPath);
          } catch {
            // ignore cleanup failure
          }
        } else {
          throw renameErr;
        }
      }
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath);
        }
      } catch {
        // ignore cleanup failure
      }
      throw err;
    }
  }
}
