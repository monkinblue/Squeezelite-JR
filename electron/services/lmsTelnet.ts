import { EventEmitter } from 'node:events';
import net from 'node:net';
import type { TelnetEventMessage } from '../../src/shared/types';

const PLAYER_MAC_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

const STATUS_DIRTY_COMMANDS = new Set<string>([
  'playlist',
  'pause',
  'play',
  'stop',
  'mixer',
  'power',
  'sync',
  'client',
  'prefset',
]);

const INITIAL_RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_DELAY_MS = 30000;
const KEEPALIVE_DELAY_MS = 15000;
const DEFAULT_CLI_PORT = 9090;

export interface LmsTelnetOptions {
  host: string;
  port?: number;
  username?: string;
  password?: string;
}

function safeDecodeToken(token: string): string {
  try {
    return decodeURIComponent(token);
  } catch {
    return token;
  }
}

/**
 * Parses a single LMS CLI (port 9090) line into a structured TelnetEventMessage.
 * Safely percent-decodes space-separated tokens and detects a leading MAC playerId.
 */
export function parseTelnetLine(rawLine: string): TelnetEventMessage | null {
  const trimmed = rawLine.replace(/\r?\n/g, '').trim();
  if (!trimmed) {
    return null;
  }

  const rawTokens = trimmed.split(/\s+/);
  const decodedTokens = rawTokens.map(safeDecodeToken);

  if (decodedTokens.length === 0) {
    return null;
  }

  const first = decodedTokens[0];
  if (PLAYER_MAC_RE.test(first) && decodedTokens.length >= 2) {
    return {
      timestamp: Date.now(),
      raw: trimmed,
      playerId: first.toLowerCase(),
      command: decodedTokens[1],
      args: decodedTokens.slice(2),
    };
  }

  return {
    timestamp: Date.now(),
    raw: trimmed,
    command: first,
    args: decodedTokens.slice(1),
  };
}

/**
 * Persistent TCP client for the Lyrion Music Server CLI / Telnet interface (default port 9090).
 * Subscribes via `listen 1`, emits real-time events and statusDirty signals, and reconnects with
 * exponential backoff (2s -> 4s -> 8s -> max 30s).
 */
export class LmsTelnetClient extends EventEmitter {
  private host = '';
  private port = DEFAULT_CLI_PORT;
  private username = '';
  private password = '';

  private socket: net.Socket | null = null;
  private lineBuffer = '';
  private connected = false;
  private shouldReconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private skipLoginOnNextConnect = false;
  private lastConnectAttemptAt = 0;
  private receivedLineThisSession = false;
  private disposed = false;

  configure(options: Partial<LmsTelnetOptions>): void {
    const credsChanged =
      (options.username !== undefined && options.username !== this.username) ||
      (options.password !== undefined && options.password !== this.password) ||
      (options.host !== undefined && options.host.trim() !== this.host);

    if (options.host !== undefined) {
      this.host = options.host.trim();
    }
    if (options.port !== undefined && Number.isFinite(options.port)) {
      this.port = Math.floor(options.port);
    }
    if (options.username !== undefined) {
      this.username = options.username;
    }
    if (options.password !== undefined) {
      this.password = options.password;
    }
    if (credsChanged) {
      this.skipLoginOnNextConnect = false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  connect(options?: Partial<LmsTelnetOptions>): void {
    if (this.disposed) {
      return;
    }
    if (options) {
      this.configure(options);
    }

    this.clearReconnectTimer();
    this.destroySocket(false);

    if (!this.host) {
      return;
    }

    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.destroySocket(true);
  }

  dispose(): void {
    this.disposed = true;
    this.disconnect();
    this.removeAllListeners();
  }

  /**
   * Sends a single CLI command over a dedicated short-lived TCP socket so responses
   * never interleave with `listen 1` broadcast traffic on the persistent connection.
   * Gracefully falls back to unauthenticated execution if local credentials exist
   * while LMS CLI authentication is disabled server-side.
   */
  async sendCommand(rawCommand: string, timeoutMs = 4000): Promise<string> {
    const command = rawCommand.replace(/[\r\n]+/g, ' ').trim();
    if (!command) {
      throw new Error('Telnet command must not be empty');
    }
    if (!this.host) {
      throw new Error('LMS Telnet host is not configured');
    }

    const useAuth =
      Boolean(this.username && this.password) &&
      !this.skipLoginOnNextConnect &&
      !command.toLowerCase().startsWith('login ');

    try {
      return await this.executeOneShot(command, useAuth, timeoutMs);
    } catch (err) {
      if (useAuth) {
        // Retry once without login in case LMS server does not have CLI auth enabled
        try {
          const fallbackResult = await this.executeOneShot(command, false, timeoutMs);
          this.skipLoginOnNextConnect = true;
          return fallbackResult;
        } catch {
          throw err;
        }
      }
      throw err;
    }
  }

  private executeOneShot(
    command: string,
    sendLoginFirst: boolean,
    timeoutMs: number,
  ): Promise<string> {
    const host = this.host;
    const port = this.port || DEFAULT_CLI_PORT;
    const username = this.username;
    const password = this.password;

    return new Promise<string>((resolve, reject) => {
      const sock = new net.Socket();
      let settled = false;
      let buffer = '';
      let awaitingLoginEcho = sendLoginFirst;

      const finish = (err: Error | null, result?: string) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        try {
          sock.removeAllListeners();
          sock.destroy();
        } catch {
          // Ignore close errors
        }
        if (err) {
          reject(err);
        } else {
          resolve(result ?? '');
        }
      };

      const timer = setTimeout(() => {
        finish(new Error(`LMS Telnet command timed out after ${timeoutMs}ms`));
      }, Math.max(500, timeoutMs));

      sock.setEncoding('utf8');

      sock.on('connect', () => {
        if (settled) {
          return;
        }
        if (awaitingLoginEcho) {
          sock.write(
            `login ${encodeURIComponent(username)} ${encodeURIComponent(password)}\n`,
          );
        } else {
          sock.write(`${command}\n`);
        }
      });

      sock.on('data', (chunk: string) => {
        if (settled) {
          return;
        }
        buffer += chunk;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) {
            continue;
          }
          if (awaitingLoginEcho) {
            awaitingLoginEcho = false;
            // Only treat as login echo if it starts with 'login'; otherwise return it directly
            if (/^login\b/i.test(trimmed)) {
              sock.write(`${command}\n`);
              continue;
            }
          }
          finish(null, trimmed);
          return;
        }
      });

      sock.on('error', (err) => {
        finish(err);
      });

      sock.on('close', () => {
        if (!settled) {
          const leftover = buffer.trim();
          if (leftover && !awaitingLoginEcho) {
            finish(null, leftover);
          } else {
            finish(
              new Error(
                awaitingLoginEcho
                  ? 'LMS Telnet rejected login credentials or closed during authentication'
                  : 'LMS Telnet connection closed before receiving a response',
              ),
            );
          }
        }
      });

      try {
        sock.connect(port, host);
      } catch (err) {
        finish(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private openSocket(): void {
    if (this.disposed || !this.shouldReconnect || !this.host) {
      return;
    }

    const sock = new net.Socket();
    this.socket = sock;
    this.lineBuffer = '';

    sock.setEncoding('utf8');
    sock.setKeepAlive(true, KEEPALIVE_DELAY_MS);

    sock.on('connect', () => {
      if (this.socket !== sock || this.disposed) {
        sock.destroy();
        return;
      }

      this.connected = true;
      this.reconnectAttempt = 0;
      this.lineBuffer = '';
      this.lastConnectAttemptAt = Date.now();
      this.receivedLineThisSession = false;

      if (this.username && this.password && !this.skipLoginOnNextConnect) {
        sock.write(
          `login ${encodeURIComponent(this.username)} ${encodeURIComponent(this.password)}\n`,
        );
      }
      sock.write('listen 1\n');

      this.emit('connected');
    });

    sock.on('data', (chunk: string) => {
      if (this.socket !== sock || this.disposed) {
        return;
      }

      this.lineBuffer += chunk;
      const lines = this.lineBuffer.split(/\r?\n/);
      this.lineBuffer = lines.pop() ?? '';

      for (const line of lines) {
        if (line.trim()) {
          this.receivedLineThisSession = true;
        }
        this.handleIncomingLine(line);
      }
    });

    sock.on('error', (err: Error) => {
      if (this.socket !== sock) {
        return;
      }
      if (this.listenerCount('error') > 0) {
        this.emit('error', err);
      }
    });

    sock.on('close', () => {
      if (this.socket !== sock) {
        return;
      }

      const wasConnected = this.connected;
      const closedRapidlyAfterLogin =
        wasConnected &&
        Boolean(this.username && this.password) &&
        !this.skipLoginOnNextConnect &&
        !this.receivedLineThisSession &&
        Date.now() - this.lastConnectAttemptAt < 1000;

      if (closedRapidlyAfterLogin) {
        this.skipLoginOnNextConnect = true;
      }

      this.connected = false;
      this.socket = null;
      this.lineBuffer = '';

      if (wasConnected) {
        this.emit('disconnected');
      }

      if (this.shouldReconnect && !this.disposed) {
        this.scheduleReconnect();
      }
    });

    try {
      sock.connect(this.port || DEFAULT_CLI_PORT, this.host);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (this.listenerCount('error') > 0) {
        this.emit('error', error);
      }
      this.socket = null;
      if (this.shouldReconnect && !this.disposed) {
        this.scheduleReconnect();
      }
    }
  }

  private handleIncomingLine(rawLine: string): void {
    const parsed = parseTelnetLine(rawLine);
    if (!parsed) {
      return;
    }

    const cmdLower = parsed.command.toLowerCase();

    // Redact any password echoed back by a login response
    const safeEvent: TelnetEventMessage =
      cmdLower === 'login'
        ? {
            ...parsed,
            raw: `login ${parsed.args[0] ?? ''} ******`.trim(),
            args: [parsed.args[0] ?? '', '******'].filter(Boolean),
          }
        : parsed;

    this.emit('event', safeEvent);

    if (STATUS_DIRTY_COMMANDS.has(cmdLower)) {
      this.emit('statusDirty', safeEvent);
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    const delayMs = Math.min(
      MAX_RECONNECT_DELAY_MS,
      INITIAL_RECONNECT_DELAY_MS * Math.pow(2, this.reconnectAttempt),
    );
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private destroySocket(emitDisconnectIfConnected: boolean): void {
    const wasConnected = this.connected;
    this.connected = false;
    this.lineBuffer = '';

    if (this.socket) {
      const sock = this.socket;
      this.socket = null;
      try {
        sock.removeAllListeners();
        sock.destroy();
      } catch {
        // Ignore socket destroy errors
      }
    }

    if (emitDisconnectIfConnected && wasConnected) {
      this.emit('disconnected');
    }
  }
}
