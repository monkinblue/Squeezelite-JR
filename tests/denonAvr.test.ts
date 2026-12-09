import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DenonAvrClient,
  denonVolumeToDb,
  extractXmlTag,
  formatDenonVolumeCommand,
  formatZone2VolumeCommand,
  parseAvrMessage,
  parseDenonVolumeToken,
  parseSsdpHeaders,
} from '../electron/services/denonAvr';

describe('Denon / Marantz AVR Protocol', () => {
  let mockServer: net.Server | null = null;
  let client: DenonAvrClient | null = null;

  afterEach(async () => {
    if (client) {
      client.dispose();
      client = null;
    }
    if (mockServer) {
      await new Promise<void>((resolve) => mockServer!.close(() => resolve()));
      mockServer = null;
    }
  });

  it('parses Denon 2-digit and 3-digit half-dB volume tokens accurately', () => {
    expect(parseDenonVolumeToken('00')).toBe(0);
    expect(parseDenonVolumeToken('50')).toBe(50);
    expect(parseDenonVolumeToken('505')).toBe(50.5);
    expect(parseDenonVolumeToken('005')).toBe(0.5);
    expect(parseDenonVolumeToken('98')).toBe(98);
    expect(parseDenonVolumeToken('99')).toBeNull();
    expect(parseDenonVolumeToken('503')).toBeNull();
    expect(parseDenonVolumeToken('MAX')).toBeNull();
  });

  it('converts volume to dB and formats MV commands cleanly', () => {
    expect(denonVolumeToDb(80)).toBe(0);
    expect(denonVolumeToDb(0)).toBe(-80);
    expect(denonVolumeToDb(47.5)).toBe(-32.5);
    expect(denonVolumeToDb(98)).toBe(18);

    expect(formatDenonVolumeCommand(50)).toBe('MV50');
    expect(formatDenonVolumeCommand(50.5)).toBe('MV505');
    expect(formatDenonVolumeCommand(8)).toBe('MV08');
    expect(formatDenonVolumeCommand(8.5)).toBe('MV085');
    expect(formatDenonVolumeCommand(120)).toBe('MV98');
  });

  it('parses AVR status lines for Power, Zone, Volume, Mute, Input, and Sound Mode', () => {
    expect(parseAvrMessage('PWON')).toEqual({ power: 'ON' });
    expect(parseAvrMessage('PWSTANDBY')).toEqual({ power: 'STANDBY' });
    expect(parseAvrMessage('ZMON')).toEqual({ mainZonePower: 'ON' });
    expect(parseAvrMessage('MV525')).toEqual({ volume: 52.5, volumeDb: -27.5 });
    expect(parseAvrMessage('MVMAX 80')).toBeNull();
    expect(parseAvrMessage('MUON')).toEqual({ muted: true });
    expect(parseAvrMessage('MUOFF')).toEqual({ muted: false });
    expect(parseAvrMessage('SIMPLAY')).toEqual({ inputSource: 'MPLAY' });
    expect(parseAvrMessage('MSPURE DIRECT')).toEqual({ soundMode: 'PURE DIRECT' });

    // Zone 2 parsing
    expect(parseAvrMessage('Z2ON')).toEqual({ zone2Power: 'ON' });
    expect(parseAvrMessage('Z2OFF')).toEqual({ zone2Power: 'STANDBY' });
    expect(parseAvrMessage('Z2MUON')).toEqual({ zone2Muted: true });
    expect(parseAvrMessage('Z2MUOFF')).toEqual({ zone2Muted: false });
    expect(parseAvrMessage('Z245')).toEqual({ zone2Volume: 45, zone2VolumeDb: -35 });
    expect(parseAvrMessage('Z2CD')).toEqual({ zone2InputSource: 'CD' });
    expect(parseAvrMessage('Z2MPLAY')).toEqual({ zone2InputSource: 'MPLAY' });
    expect(parseAvrMessage('Z2FAVORITE1')).toBeNull();
    expect(formatZone2VolumeCommand(42)).toBe('Z242');
    expect(formatZone2VolumeCommand(8)).toBe('Z208');
  });

  it('parses SSDP response headers and UPnP description XML tags for AVR auto-discovery', () => {
    const rawSsdp = [
      'HTTP/1.1 200 OK',
      'CACHE-CONTROL: max-age=1800',
      'LOCATION: http://192.168.1.40:60006/upnp/desc/aios_device/aios_device.xml',
      'ST: urn:schemas-denon-com:device:ACT-Denon:1',
      'SERVER: Linux/3.x UPnP/1.0 Denon/1.0',
      '',
    ].join('\r\n');

    const headers = parseSsdpHeaders(rawSsdp);
    expect(headers.location).toBe(
      'http://192.168.1.40:60006/upnp/desc/aios_device/aios_device.xml',
    );
    expect(headers.st).toContain('ACT-Denon');

    const xml = `
      <root><device>
        <friendlyName>Living Room &amp; Denon</friendlyName>
        <manufacturer>Denon</manufacturer>
        <modelName>AVR-X3800H</modelName>
      </device></root>
    `;
    expect(extractXmlTag(xml, 'friendlyName')).toBe('Living Room & Denon');
    expect(extractXmlTag(xml, 'manufacturer')).toBe('Denon');
    expect(extractXmlTag(xml, 'modelName')).toBe('AVR-X3800H');
  });

  it('connects to a mock TCP Denon AVR, parses telemetry, and enforces safety maxVolume', async () => {
    const receivedCommands: string[] = [];

    mockServer = net.createServer((socket) => {
      socket.on('error', () => {
        // Ignore ECONNRESET when client tears down socket at end of test
      });
      let buf = '';
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        const parts = buf.split('\r');
        buf = parts.pop() ?? '';
        for (const cmd of parts) {
          if (!cmd) continue;
          receivedCommands.push(cmd);
          if (cmd === 'PW?') socket.write('PWON\r');
          else if (cmd === 'ZM?') socket.write('ZMON\r');
          else if (cmd === 'MV?') socket.write('MV455\r');
          else if (cmd === 'MU?') socket.write('MUOFF\r');
          else if (cmd === 'SI?') socket.write('SICD\r');
          else if (cmd === 'MS?') socket.write('MSSTEREO\r');
          else if (cmd === 'SIMPLAY') socket.write('SIMPLAY\r');
          else if (cmd.startsWith('MV')) socket.write(`${cmd}\r`);
        }
      });
    });

    await new Promise<void>((resolve) => mockServer!.listen(0, '127.0.0.1', () => resolve()));
    const address = mockServer.address() as net.AddressInfo;

    client = new DenonAvrClient({
      enabled: true,
      host: '127.0.0.1',
      port: address.port,
      brand: 'denon',
      maxVolume: 65,
      autoPowerOnPlay: true,
      autoInputOnPlay: 'MPLAY',
      pollIntervalMs: 60_000,
    });

    const connected = await client.connect();
    expect(connected.connected).toBe(true);

    const refreshed = await client.refresh();
    expect(refreshed.power).toBe('ON');
    expect(refreshed.volume).toBe(45.5);
    expect(refreshed.volumeDb).toBe(-34.5);
    expect(refreshed.inputSource).toBe('CD');
    expect(refreshed.soundMode).toBe('STEREO');

    // Attempt to set volume above safety cap (85 > 65)
    const capped = await client.setVolume(85);
    expect(capped.volume).toBe(65);

    // Change input source
    const switched = await client.setInput('MPLAY');
    expect(switched.inputSource).toBe('MPLAY');

    // Allow loopback TCP socket data event to flush to mock server
    await new Promise((r) => setTimeout(r, 40));
    expect(receivedCommands).toContain('MV65');
    expect(receivedCommands).not.toContain('MV85');
    expect(receivedCommands).toContain('SIMPLAY');
  });
});
