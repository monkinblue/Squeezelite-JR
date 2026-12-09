import dgram from 'node:dgram';
import type { WolResult } from '../../src/shared/types';
import { getBroadcastAddresses } from './discovery';

const COLON_OR_DASH_MAC_RE = /^([0-9a-fA-F]{2})[:-]([0-9a-fA-F]{2})[:-]([0-9a-fA-F]{2})[:-]([0-9a-fA-F]{2})[:-]([0-9a-fA-F]{2})[:-]([0-9a-fA-F]{2})$/;
const BARE_MAC_RE = /^[0-9a-fA-F]{12}$/;

/**
 * Normalizes a MAC address (accepting ':', '-', or bare 12 hex characters)
 * into uppercase colon-separated form AA:BB:CC:DD:EE:FF. Returns null if invalid.
 */
export function normalizeMacAddress(mac: string): string | null {
  if (typeof mac !== 'string') {
    return null;
  }

  const trimmed = mac.trim();
  if (!trimmed) {
    return null;
  }

  const separatedMatch = COLON_OR_DASH_MAC_RE.exec(trimmed);
  if (separatedMatch) {
    return separatedMatch.slice(1, 7).join(':').toUpperCase();
  }

  if (BARE_MAC_RE.test(trimmed)) {
    const upper = trimmed.toUpperCase();
    const pairs: string[] = [];
    for (let i = 0; i < 12; i += 2) {
      pairs.push(upper.slice(i, i + 2));
    }
    return pairs.join(':');
  }

  return null;
}

/**
 * Constructs a standard 102-byte Wake-on-LAN magic packet:
 * 6 bytes of 0xFF followed by 16 repetitions of the 6-byte target MAC address.
 */
export function buildMagicPacket(mac: string): Buffer {
  const normalized = normalizeMacAddress(mac);
  if (!normalized) {
    throw new Error(`Invalid MAC address: "${mac}"`);
  }

  const macBytes = Buffer.from(
    normalized.split(':').map((octet) => Number.parseInt(octet, 16)),
  );

  const packet = Buffer.alloc(102);
  packet.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i += 1) {
    macBytes.copy(packet, 6 + i * 6);
  }
  return packet;
}

function sendUdpPacket(
  socket: dgram.Socket,
  packet: Buffer,
  target: string,
  port: number,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      socket.send(packet, 0, packet.length, port, target, (err) => {
        resolve(!err);
      });
    } catch {
      resolve(false);
    }
  });
}

/**
 * Sends a Wake-on-LAN magic packet via UDP4 broadcast.
 * When broadcastAddress is '255.255.255.255', also broadcasts to each local IPv4 subnet.
 */
export async function sendWakeOnLan(
  mac: string,
  broadcastAddress = '255.255.255.255',
  port = 9,
): Promise<WolResult> {
  const normalizedMac = normalizeMacAddress(mac);
  if (!normalizedMac) {
    return {
      ok: false,
      macAddress: mac,
      broadcastTargets: [],
      error: `Invalid MAC address: "${mac}"`,
    };
  }

  const resolvedPort = Math.floor(port);
  if (!Number.isFinite(resolvedPort) || resolvedPort < 1 || resolvedPort > 65535) {
    return {
      ok: false,
      macAddress: normalizedMac,
      broadcastTargets: [],
      error: `Invalid Wake-on-LAN UDP port: ${port}`,
    };
  }

  const packet = buildMagicPacket(normalizedMac);
  const trimmedBroadcast = broadcastAddress.trim() || '255.255.255.255';
  const targets =
    trimmedBroadcast === '255.255.255.255'
      ? getBroadcastAddresses()
      : [trimmedBroadcast];

  const socket = dgram.createSocket('udp4');

  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        socket.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        socket.removeListener('error', onError);
        resolve();
      };
      socket.once('error', onError);
      socket.once('listening', onListening);
      socket.bind(0);
    });

    socket.setBroadcast(true);

    const succeededTargets: string[] = [];
    for (const target of targets) {
      const sent = await sendUdpPacket(socket, packet, target, resolvedPort);
      if (sent) {
        succeededTargets.push(target);
      }
    }

    if (succeededTargets.length === 0) {
      return {
        ok: false,
        macAddress: normalizedMac,
        broadcastTargets: [],
        error: `Failed to send Wake-on-LAN packet to targets: ${targets.join(', ')}`,
      };
    }

    return {
      ok: true,
      macAddress: normalizedMac,
      broadcastTargets: succeededTargets,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      macAddress: normalizedMac,
      broadcastTargets: [],
      error: message,
    };
  } finally {
    try {
      socket.removeAllListeners();
      socket.close();
    } catch {
      // Socket already closed
    }
  }
}
