import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../src/shared/types';
import {
  SqueezeliteManager,
  buildSqueezeliteArgs,
  parseAudioDevicesOutput,
  resolveSqueezeliteBinaryPath,
  tokenizeExtraArgs,
} from '../electron/services/squeezeliteProcess';

const SAMPLE_WINDOWS_OUTPUT = `Output devices:
  4 - Primary Sound Driver [Windows DirectSound]
  6 - Headphones (Bose PC Desktop Controller) [Windows DirectSound]
  16 - Microsoft Sound Mapper - Output [MME]
  24 - Headphones (Bose PC Desktop Controller) [Windows WASAPI]
  30 - Speakers (High Definition Audio Device) [Windows WASAPI]
  41 - Output (NVIDIA High Definition Audio) [Windows WDM-KS]
  54 - Headphones (Bose PC Desktop Controller) [Windows WDM-KS]
`;

describe('Squeezelite Process & Audio Device Manager', () => {
  it('parses squeezelite-win.exe -l output and flags WDM-KS / WASAPI / DirectSound', () => {
    const devices = parseAudioDevicesOutput(SAMPLE_WINDOWS_OUTPUT);
    expect(devices).toHaveLength(7);

    expect(devices[0]).toMatchObject({
      id: '4',
      name: 'Primary Sound Driver',
      hostApi: 'Windows DirectSound',
      isDirectSound: true,
      isWasapi: false,
      isWdmKs: false,
    });

    const wasapi = devices.find((d) => d.id === '24');
    expect(wasapi).toMatchObject({
      name: 'Headphones (Bose PC Desktop Controller)',
      hostApi: 'Windows WASAPI',
      isWasapi: true,
      isWdmKs: false,
    });

    const wdmKsDevices = devices.filter((d) => d.isWdmKs);
    expect(wdmKsDevices).toHaveLength(2);
    expect(wdmKsDevices.map((d) => d.id)).toEqual(['41', '54']);
  });

  it('builds valid squeezelite CLI args including WASAPI exclusive and quoted extra args', () => {
    const args = buildSqueezeliteArgs(
      {
        ...DEFAULT_APP_SETTINGS.squeezelite,
        playerName: 'Desk HiFi',
        macAddress: '02:11:22:33:44:55',
        outputDevice: '24',
        wasapiExclusive: true,
        latencyMs: 60,
        streamBufferKb: 4096,
        outputBufferKb: 8192,
        idleTimeoutSec: 10,
        extraArgs: '-r 44100-192000 -f "C:\\temp\\sq log.txt"',
      },
      '192.168.1.50',
    );

    expect(args).toEqual([
      '-n',
      'Desk HiFi',
      '-M',
      'Squeezelite-JR',
      '-m',
      '02:11:22:33:44:55',
      '-o',
      '24',
      '-s',
      '192.168.1.50',
      '-a',
      '60:1',
      '-b',
      '4096:8192',
      '-C',
      '10',
      '-r',
      '44100-192000',
      '-f',
      'C:\\temp\\sq log.txt',
    ]);
  });

  it('tokenizes extra args with single and double quotes cleanly', () => {
    expect(tokenizeExtraArgs(`-d output=debug -n "My Player" -x 'a b'`)).toEqual([
      '-d',
      'output=debug',
      '-n',
      'My Player',
      '-x',
      'a b',
    ]);
  });

  it('resolves binary path for both dev and packaged production environments', () => {
    const devPath = resolveSqueezeliteBinaryPath({ isPackaged: false });
    expect(devPath).toBe(path.join(process.cwd(), 'bin', 'squeezelite-win.exe'));

    const packagedPath = resolveSqueezeliteBinaryPath({
      isPackaged: true,
      resourcesPath: 'C:\\Program Files\\Squeezelite-JR\\resources',
    });
    expect(packagedPath).toBe(
      path.join('C:\\Program Files\\Squeezelite-JR\\resources', 'bin', 'squeezelite-win.exe'),
    );
  });

  it('enumerates real Windows devices from ./bin/squeezelite-win.exe and filters WDM-KS by default', async () => {
    const binPath = resolveSqueezeliteBinaryPath();
    expect(fs.existsSync(binPath)).toBe(true);

    const manager = new SqueezeliteManager({ binaryPath: binPath });
    const filtered = await manager.listDevices(false);
    const all = await manager.listDevices(true);

    expect(all.length).toBeGreaterThan(0);
    expect(filtered.every((d) => !d.isWdmKs)).toBe(true);
    expect(all.length).toBeGreaterThanOrEqual(filtered.length);
  });
});
