import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../src/shared/types';
import {
  SettingsStore,
  deepMergeSettings,
  generateVirtualMac,
} from '../electron/services/settingsStore';
import { buildMagicPacket, normalizeMacAddress } from '../electron/services/wol';

describe('Wake-on-LAN & SettingsStore', () => {
  it('normalizes MAC addresses across common formats and rejects invalid ones', () => {
    expect(normalizeMacAddress('aa-bb-cc-dd-ee-ff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMacAddress('aabbccddeeff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMacAddress('01:23:45:67:89:ab')).toBe('01:23:45:67:89:AB');
    expect(normalizeMacAddress('not-a-mac')).toBeNull();
    expect(normalizeMacAddress('AA:BB:CC')).toBeNull();
  });

  it('builds a valid 102-byte Wake-on-LAN Magic Packet', () => {
    const packet = buildMagicPacket('AA:BB:CC:DD:EE:FF');
    expect(packet.length).toBe(102);

    // First 6 bytes must be 0xFF
    for (let i = 0; i < 6; i += 1) {
      expect(packet[i]).toBe(0xff);
    }
    // Next 16 repetitions of 6-byte MAC
    const expectedMac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff];
    for (let rep = 0; rep < 16; rep += 1) {
      for (let b = 0; b < 6; b += 1) {
        expect(packet[6 + rep * 6 + b]).toBe(expectedMac[b]);
      }
    }
  });

  it('generates locally-administered unicast virtual MACs', () => {
    const mac = generateVirtualMac();
    expect(mac).toMatch(/^02:[0-9a-f]{2}:[0-9a-f]{2}:[0-9a-f]{2}:[0-9a-f]{2}:[0-9a-f]{2}$/);
  });

  it('persists, merges, and reloads settings atomically via SettingsStore', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqjr-settings-'));
    const filePath = path.join(tmpDir, 'settings.json');

    try {
      const store = new SettingsStore({ filePath });
      const loaded = store.load();
      expect(loaded.squeezelite.filterWdmKs).toBe(true);
      expect(loaded.squeezelite.macAddress).toMatch(/^02:/);

      const updated = store.update({
        lms: { host: '192.168.1.100', httpPort: 9002 },
        avr: {
          enabled: true,
          host: '192.168.1.200',
          maxVolume: 70,
          routeCtrlVolumeToAvr: true,
        },
        windows: {
          zoomFactor: 1.25,
          windowBounds: { x: 120, y: 80, width: 1440, height: 900, isMaximized: false },
        },
        roomPresets: [
          {
            id: 'preset-downstairs',
            name: 'Downstairs',
            leaderId: '02:11:22:33:44:55',
            memberIds: ['02:11:22:33:44:55', '02:11:22:33:44:66'],
            createdAt: 1700000000000,
          },
        ],
      });

      expect(updated.lms.host).toBe('192.168.1.100');
      expect(updated.lms.cliPort).toBe(DEFAULT_APP_SETTINGS.lms.cliPort);
      expect(updated.avr.maxVolume).toBe(70);
      expect(updated.avr.routeCtrlVolumeToAvr).toBe(true);
      expect(updated.windows.zoomFactor).toBe(1.25);
      expect(updated.windows.windowBounds).toEqual({
        x: 120,
        y: 80,
        width: 1440,
        height: 900,
        isMaximized: false,
      });
      expect(updated.roomPresets).toHaveLength(1);
      expect(updated.roomPresets[0].name).toBe('Downstairs');

      const reloadedStore = new SettingsStore({ filePath });
      const reloaded = reloadedStore.load();
      expect(reloaded.lms.host).toBe('192.168.1.100');
      expect(reloaded.squeezelite.macAddress).toBe(loaded.squeezelite.macAddress);
      expect(reloaded.avr.routeCtrlVolumeToAvr).toBe(true);
      expect(reloaded.windows.zoomFactor).toBe(1.25);
      expect(reloaded.windows.windowBounds).toEqual({
        x: 120,
        y: 80,
        width: 1440,
        height: 900,
        isMaximized: false,
      });
      expect(reloaded.roomPresets).toHaveLength(1);
      expect(reloaded.roomPresets[0].memberIds).toEqual([
        '02:11:22:33:44:55',
        '02:11:22:33:44:66',
      ]);

      const merged = deepMergeSettings(DEFAULT_APP_SETTINGS, {
        wol: { enabled: true, macAddress: 'AA:BB:CC:DD:EE:FF' },
      });
      expect(merged.wol.enabled).toBe(true);
      expect(merged.wol.port).toBe(9);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
