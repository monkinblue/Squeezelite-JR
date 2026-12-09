import dgram from 'node:dgram';
import os from 'node:os';
import type { DiscoveredServer } from '../../src/shared/types';

export const SLIMPROTO_DISCOVERY_PORT = 3483;

const DEFAULT_HTTP_PORT = 9000;
const DEFAULT_CLI_PORT = 9090;
const DISCOVERY_PROBE_PAYLOAD = 'eIPAD\0NAME\0JSON\0CLIP\0VERS\0UUID\0';

/**
 * Constructs the standard SlimProto TLV discovery probe packet for Lyrion Music Server (LMS).
 */
export function buildDiscoveryPacket(): Buffer {
  return Buffer.from(DISCOVERY_PROBE_PAYLOAD, 'ascii');
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) {
    return null;
  }
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number.parseInt(part, 10);
    if (octet < 0 || octet > 255) {
      return null;
    }
    result = ((result << 8) | octet) >>> 0;
  }
  return result;
}

function intToIpv4(value: number): string {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ].join('.');
}

function isValidIpString(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed === '0.0.0.0') {
    return false;
  }
  if (ipv4ToInt(trimmed) !== null) {
    return true;
  }
  // Allow IPv6 literals if LMS responds with one
  return trimmed.includes(':') && /^[0-9a-fA-F:]+$/.test(trimmed);
}

function parsePortTlv(valueBuf: Buffer, fallback: number): number {
  if (valueBuf.length === 0) {
    return fallback;
  }

  const ascii = valueBuf.toString('ascii').replace(/\0+$/g, '').trim();
  if (/^\d+$/.test(ascii)) {
    const parsed = Number.parseInt(ascii, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) {
      return parsed;
    }
    return fallback;
  }

  if (valueBuf.length === 2) {
    const port = valueBuf.readUInt16BE(0);
    if (port >= 1 && port <= 65535) {
      return port;
    }
  }

  return fallback;
}

function readCleanUtf8(valueBuf: Buffer): string {
  return valueBuf.toString('utf8').replace(/\0+$/g, '').trim();
}

/**
 * Parses a SlimProto TLV discovery response packet (starts with ASCII 'E' / 0x45).
 * Returns null if the buffer is not a valid SlimProto discovery response.
 */
export function parseDiscoveryResponse(
  buffer: Buffer,
  remoteIp: string,
): DiscoveredServer | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 1 || buffer[0] !== 0x45) {
    return null;
  }

  let ipad = '';
  let name = '';
  let httpPort = DEFAULT_HTTP_PORT;
  let cliPort = DEFAULT_CLI_PORT;
  let version = '';
  let uuid = '';

  let offset = 1;
  let parsedTags = 0;

  while (offset + 5 <= buffer.length) {
    const tag = buffer.toString('ascii', offset, offset + 4);
    const len = buffer.readUInt8(offset + 4);
    offset += 5;

    if (offset + len > buffer.length) {
      break;
    }

    // Validate tag consists of printable ASCII characters
    if (!/^[\x20-\x7e]{4}$/.test(tag)) {
      break;
    }

    const valueBuf = buffer.subarray(offset, offset + len);
    offset += len;
    parsedTags += 1;

    switch (tag) {
      case 'IPAD': {
        const candidate = readCleanUtf8(valueBuf);
        if (isValidIpString(candidate)) {
          ipad = candidate;
        }
        break;
      }
      case 'NAME': {
        name = readCleanUtf8(valueBuf);
        break;
      }
      case 'JSON': {
        httpPort = parsePortTlv(valueBuf, DEFAULT_HTTP_PORT);
        break;
      }
      case 'CLIP': {
        cliPort = parsePortTlv(valueBuf, DEFAULT_CLI_PORT);
        break;
      }
      case 'VERS': {
        version = readCleanUtf8(valueBuf);
        break;
      }
      case 'UUID': {
        uuid = readCleanUtf8(valueBuf);
        break;
      }
      default:
        break;
    }
  }

  // Reject malformed non-empty packets that started with 'E' but contained zero valid TLVs
  if (buffer.length > 1 && parsedTags === 0) {
    return null;
  }

  const resolvedIp = ipad || remoteIp.trim();
  if (!resolvedIp) {
    return null;
  }

  return {
    ip: resolvedIp,
    name: name || 'Lyrion Music Server',
    httpPort,
    cliPort,
    version,
    uuid,
    discoveredAt: Date.now(),
  };
}

/**
 * Computes deduplicated IPv4 subnet broadcast addresses across all active non-internal
 * network interfaces, always including the limited broadcast address 255.255.255.255.
 */
export function getBroadcastAddresses(): string[] {
  const targets = new Set<string>();
  const interfaces = os.networkInterfaces();

  for (const entries of Object.values(interfaces)) {
    if (!entries) {
      continue;
    }
    for (const entry of entries) {
      if (entry.internal || entry.family !== 'IPv4') {
        continue;
      }
      const ipInt = ipv4ToInt(entry.address);
      const maskInt = ipv4ToInt(entry.netmask);
      if (ipInt === null || maskInt === null) {
        continue;
      }
      const broadcastInt = (ipInt | ~maskInt) >>> 0;
      targets.add(intToIpv4(broadcastInt));
    }
  }

  targets.add('255.255.255.255');
  return Array.from(targets);
}

/**
 * Broadcasts SlimProto UDP discovery probes on port 3483 and collects responding LMS servers.
 * Sends probes immediately and again after 400ms for reliability; never rejects on socket errors.
 */
export function discoverLmsServers(timeoutMs = 2500): Promise<DiscoveredServer[]> {
  const clampedTimeout = Math.max(200, Math.floor(timeoutMs));

  return new Promise<DiscoveredServer[]>((resolve) => {
    const discovered = new Map<string, DiscoveredServer>();
    let settled = false;
    let finishTimer: NodeJS.Timeout | null = null;
    let retryTimer: NodeJS.Timeout | null = null;
    let socket: dgram.Socket | null = null;

    const cleanupAndResolve = () => {
      if (settled) {
        return;
      }
      settled = true;

      if (finishTimer) {
        clearTimeout(finishTimer);
        finishTimer = null;
      }
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (socket) {
        const sock = socket;
        socket = null;
        try {
          sock.removeAllListeners();
          sock.close();
        } catch {
          // Socket already closed
        }
      }

      resolve(Array.from(discovered.values()));
    };

    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch {
      cleanupAndResolve();
      return;
    }

    const packet = buildDiscoveryPacket();
    const broadcastTargets = getBroadcastAddresses();

    const sendProbes = () => {
      if (!socket || settled) {
        return;
      }
      for (const target of broadcastTargets) {
        try {
          socket.send(packet, 0, packet.length, SLIMPROTO_DISCOVERY_PORT, target, () => {
            // Ignore per-interface send errors (e.g. ENETUNREACH / EHOSTUNREACH on virtual adapters)
          });
        } catch {
          // Ignore synchronous send errors
        }
      }
    };

    socket.on('error', () => {
      cleanupAndResolve();
    });

    socket.on('message', (msg, rinfo) => {
      const server = parseDiscoveryResponse(msg, rinfo.address);
      if (!server) {
        return;
      }
      const dedupeKey = server.uuid || `${server.ip}:${server.httpPort}`;
      discovered.set(dedupeKey, server);
    });

    socket.on('listening', () => {
      if (!socket || settled) {
        return;
      }
      try {
        socket.setBroadcast(true);
      } catch {
        // Proceed even if setBroadcast throws on restricted adapters
      }

      sendProbes();

      if (clampedTimeout > 450) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          sendProbes();
        }, 400);
      }
    });

    finishTimer = setTimeout(cleanupAndResolve, clampedTimeout);

    try {
      socket.bind(0);
    } catch {
      cleanupAndResolve();
    }
  });
}
