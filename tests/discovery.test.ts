import { describe, expect, it } from 'vitest';
import {
  SLIMPROTO_DISCOVERY_PORT,
  buildDiscoveryPacket,
  getBroadcastAddresses,
  parseDiscoveryResponse,
} from '../electron/services/discovery';

function makeTlv(tag: string, value: string | Buffer): Buffer {
  const tagBuf = Buffer.from(tag, 'ascii');
  const valBuf = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
  const lenBuf = Buffer.from([valBuf.length]);
  return Buffer.concat([tagBuf, lenBuf, valBuf]);
}

describe('SlimProto UDP 3483 Discovery', () => {
  it('builds the standard LMS eIPAD TLV discovery probe packet', () => {
    const packet = buildDiscoveryPacket();
    expect(packet.toString('ascii')).toBe('eIPAD\0NAME\0JSON\0CLIP\0VERS\0UUID\0');
    expect(SLIMPROTO_DISCOVERY_PORT).toBe(3483);
  });

  it('parses standard ASCII TLV response from Lyrion Music Server', () => {
    const payload = Buffer.concat([
      Buffer.from('E', 'ascii'),
      makeTlv('IPAD', '192.168.1.42'),
      makeTlv('NAME', 'Studio Lyrion'),
      makeTlv('JSON', '9000'),
      makeTlv('CLIP', '9090'),
      makeTlv('VERS', '9.0.2'),
      makeTlv('UUID', 'deadbeef-1234-5678-9abc-def012345678'),
    ]);

    const parsed = parseDiscoveryResponse(payload, '192.168.1.99');
    expect(parsed).not.toBeNull();
    expect(parsed).toMatchObject({
      ip: '192.168.1.42',
      name: 'Studio Lyrion',
      httpPort: 9000,
      cliPort: 9090,
      version: '9.0.2',
      uuid: 'deadbeef-1234-5678-9abc-def012345678',
    });
  });

  it('falls back to remoteIp when IPAD is omitted and supports 2-byte big-endian ports', () => {
    const jsonPortBuf = Buffer.alloc(2);
    jsonPortBuf.writeUInt16BE(9001, 0);
    const cliPortBuf = Buffer.alloc(2);
    cliPortBuf.writeUInt16BE(9095, 0);

    const payload = Buffer.concat([
      Buffer.from('E', 'ascii'),
      makeTlv('NAME', 'BinaryPort LMS'),
      makeTlv('JSON', jsonPortBuf),
      makeTlv('CLIP', cliPortBuf),
      makeTlv('VERS', '8.5.1'),
    ]);

    const parsed = parseDiscoveryResponse(payload, '10.0.0.15');
    expect(parsed).not.toBeNull();
    expect(parsed?.ip).toBe('10.0.0.15');
    expect(parsed?.httpPort).toBe(9001);
    expect(parsed?.cliPort).toBe(9095);
    expect(parsed?.name).toBe('BinaryPort LMS');
  });

  it('rejects non-E packets gracefully', () => {
    expect(parseDiscoveryResponse(Buffer.from('dHELLO'), '127.0.0.1')).toBeNull();
    expect(parseDiscoveryResponse(Buffer.alloc(0), '127.0.0.1')).toBeNull();
  });

  it('always includes 255.255.255.255 in broadcast addresses', () => {
    const targets = getBroadcastAddresses();
    expect(targets).toContain('255.255.255.255');
  });
});
