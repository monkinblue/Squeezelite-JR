import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import * as Electron from 'electron';
import {
  DEFAULT_APP_SETTINGS,
  type AudioOutputDevice,
  type SqueezeliteConfig,
  type SqueezeliteStatus,
} from '../../src/shared/types';

const execFileAsync = promisify(execFile);

const MAX_LOG_LINES = 200;
const MAX_AUTO_RESTARTS = 5;
const BASE_RESTART_DELAY_MS = 1500;
const HEALTHY_UPTIME_RESET_MS = 30_000;
const STOP_TIMEOUT_MS = 2500;
const LOG_EMIT_THROTTLE_MS = 250;

const DEVICE_WITH_HOST_REGEX = /^\s*(\S+)\s+-\s+(.+?)\s+\[([^\]]+)\]\s*$/;
const DEVICE_FALLBACK_REGEX = /^\s*(\S+)\s+-\s+(.+?)\s*$/;

export interface SqueezeliteManagerOptions {
  binaryPath?: string;
  config?: SqueezeliteConfig;
  lmsHost?: string;
}

function getElectronApp(): typeof Electron.app | undefined {
  const mod = Electron as Partial<typeof Electron> | undefined;
  return mod && typeof mod.app?.getPath === 'function' ? mod.app : undefined;
}

function formatLogTimestamp(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export interface ResolveBinaryPathOptions {
  isPackaged?: boolean;
  resourcesPath?: string;
  cwd?: string;
}

/**
 * Resolves the bundled squeezelite-win.exe path cleanly across dev and packaged builds:
 * - Packaged production (`app.isPackaged === true`): `path.join(process.resourcesPath, 'bin', 'squeezelite-win.exe')`
 * - Development / tests: `./bin/squeezelite-win.exe` (resolved relative to cwd or app root)
 */
export function resolveSqueezeliteBinaryPath(options?: ResolveBinaryPathOptions): string {
  const electronApp = getElectronApp();
  const isPackaged = options?.isPackaged ?? Boolean(electronApp?.isPackaged);
  const resourcesPath =
    options?.resourcesPath ??
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;

  if (isPackaged && typeof resourcesPath === 'string' && resourcesPath.length > 0) {
    return path.join(resourcesPath, 'bin', 'squeezelite-win.exe');
  }

  const baseCwd = options?.cwd ?? process.cwd();
  const devCandidates = [
    path.join(baseCwd, 'bin', 'squeezelite-win.exe'),
    path.resolve(__dirname, '..', 'bin', 'squeezelite-win.exe'),
    path.resolve(__dirname, '..', '..', 'bin', 'squeezelite-win.exe'),
  ];

  for (const candidate of devCandidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return devCandidates[0];
}

/**
 * Parses `squeezelite-win.exe -l` stdout into structured AudioOutputDevice entries.
 */
export function parseAudioDevicesOutput(stdout: string): AudioOutputDevice[] {
  if (!stdout) {
    return [];
  }

  const devices: AudioOutputDevice[] = [];
  const lines = stdout.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    if (/^output devices\s*:?$/i.test(trimmed)) {
      continue;
    }

    let id = '';
    let name = '';
    let hostApi = '';

    const fullMatch = DEVICE_WITH_HOST_REGEX.exec(line);
    if (fullMatch) {
      id = fullMatch[1].trim();
      name = fullMatch[2].trim();
      hostApi = fullMatch[3].trim();
    } else {
      const fallbackMatch = DEVICE_FALLBACK_REGEX.exec(line);
      if (!fallbackMatch) {
        continue;
      }
      id = fallbackMatch[1].trim();
      name = fallbackMatch[2].trim();
      hostApi = '';
    }

    if (!id || !name) {
      continue;
    }

    devices.push({
      id,
      name,
      hostApi,
      rawLine: trimmed,
      isWdmKs: /wdm-ks/i.test(hostApi),
      isWasapi: /wasapi/i.test(hostApi),
      isDirectSound: /directsound/i.test(hostApi),
      isAsio: /asio/i.test(hostApi),
    });
  }

  return devices;
}

/**
 * Splits a user-supplied extra CLI args string into argv tokens, honoring single
 * and double quotes while preserving Windows file paths containing backslashes.
 */
export function tokenizeExtraArgs(extraArgs: string): string[] {
  if (!extraArgs || !extraArgs.trim()) {
    return [];
  }

  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let inToken = false;

  for (let i = 0; i < extraArgs.length; i += 1) {
    const ch = extraArgs[i];

    if (quote !== null) {
      if (ch === '\\' && i + 1 < extraArgs.length && extraArgs[i + 1] === quote) {
        current += quote;
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        continue;
      }
      current += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
      continue;
    }

    current += ch;
    inToken = true;
  }

  if (inToken) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Builds the CLI arguments array for `squeezelite-win.exe`.
 */
export function buildSqueezeliteArgs(config: SqueezeliteConfig, lmsHost?: string): string[] {
  const args: string[] = [];

  const playerName = (config.playerName || 'Squeezelite-JR').trim() || 'Squeezelite-JR';
  args.push('-n', playerName);
  args.push('-M', 'Squeezelite-JR');

  const mac = config.macAddress?.trim();
  if (mac) {
    args.push('-m', mac);
  }

  const outputDevice = config.outputDevice?.trim();
  if (outputDevice && outputDevice.toLowerCase() !== 'default') {
    args.push('-o', outputDevice);
  }

  const serverHost = lmsHost?.trim();
  if (serverHost) {
    args.push('-s', serverHost);
  }

  const rawLatency = Number.isFinite(config.latencyMs) && config.latencyMs > 0 ? config.latencyMs : 100;
  const clampedLatency = Math.max(10, Math.min(500, Math.round(rawLatency)));
  args.push('-a', `${clampedLatency}:${config.wasapiExclusive ? 1 : 0}`);

  const streamKb =
    Number.isFinite(config.streamBufferKb) && config.streamBufferKb > 0
      ? Math.round(config.streamBufferKb)
      : 2048;
  const outputKb =
    Number.isFinite(config.outputBufferKb) && config.outputBufferKb > 0
      ? Math.round(config.outputBufferKb)
      : 3445;
  args.push('-b', `${streamKb}:${outputKb}`);

  if (Number.isFinite(config.idleTimeoutSec) && config.idleTimeoutSec > 0) {
    args.push('-C', String(Math.round(config.idleTimeoutSec)));
  }

  if (config.extraArgs && config.extraArgs.trim()) {
    args.push(...tokenizeExtraArgs(config.extraArgs));
  }

  return args;
}

export class SqueezeliteManager extends EventEmitter {
  private binaryPath: string;
  private config: SqueezeliteConfig;
  private lmsHost: string | undefined;

  private child: ChildProcess | null = null;
  private state: SqueezeliteStatus['state'] = 'stopped';
  private commandLine: string[] = [];
  private startedAt: number | null = null;
  private restartCount = 0;
  private lastError: string | null = null;
  private logs: string[] = [];

  private intentionalStop = false;
  private disposed = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private healthyTimer: NodeJS.Timeout | null = null;
  private logEmitTimer: NodeJS.Timeout | null = null;
  private restartInFlight: Promise<SqueezeliteStatus> | null = null;
  private lastRestartCompletedAt = 0;

  constructor(options?: SqueezeliteManagerOptions) {
    super();
    this.binaryPath = options?.binaryPath ?? resolveSqueezeliteBinaryPath();
    this.config = options?.config
      ? { ...options.config }
      : { ...DEFAULT_APP_SETTINGS.squeezelite };
    this.lmsHost = options?.lmsHost;
  }

  public configure(config: SqueezeliteConfig, lmsHost?: string): void {
    this.config = { ...config };
    if (lmsHost !== undefined) {
      this.lmsHost = lmsHost;
    }
  }

  public getStatus(): SqueezeliteStatus {
    return {
      state: this.state,
      pid: this.child?.pid ?? null,
      binaryPath: this.binaryPath,
      binaryExists: fs.existsSync(this.binaryPath),
      commandLine: [...this.commandLine],
      startedAt: this.startedAt,
      restartCount: this.restartCount,
      lastError: this.lastError,
      logs: [...this.logs],
    };
  }

  public async listDevices(includeWdmKs = false): Promise<AudioOutputDevice[]> {
    if (!fs.existsSync(this.binaryPath)) {
      this.binaryPath = resolveSqueezeliteBinaryPath();
    }
    if (!fs.existsSync(this.binaryPath)) {
      return [];
    }

    try {
      const { stdout, stderr } = await execFileAsync(this.binaryPath, ['-l'], {
        timeout: 6000,
        windowsHide: true,
        encoding: 'utf8',
      });
      const output = stdout && stdout.trim().length > 0 ? stdout : stderr;
      const parsed = parseAudioDevicesOutput(output);
      return includeWdmKs ? parsed : parsed.filter((device) => !device.isWdmKs);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.appendLog(`[devices] Failed to enumerate audio devices: ${message}`, false);
      return [];
    }
  }

  public async start(): Promise<SqueezeliteStatus> {
    if (this.disposed) {
      return this.getStatus();
    }

    if (this.child && !this.child.killed && (this.state === 'running' || this.state === 'starting')) {
      return this.getStatus();
    }

    this.clearRestartTimer();

    if (!fs.existsSync(this.binaryPath)) {
      this.binaryPath = resolveSqueezeliteBinaryPath();
    }

    if (!fs.existsSync(this.binaryPath)) {
      this.state = 'error';
      this.startedAt = null;
      this.lastError = `Squeezelite binary not found at ${this.binaryPath}`;
      this.appendLog(this.lastError, false);
      this.emitStatus();
      return this.getStatus();
    }

    const args = buildSqueezeliteArgs(this.config, this.lmsHost);
    this.intentionalStop = false;
    this.state = 'starting';
    this.lastError = null;
    this.startedAt = null;
    this.commandLine = [this.binaryPath, ...args];
    this.appendLog(`Starting: "${this.binaryPath}" ${args.join(' ')}`, false);
    this.emitStatus();

    const child = spawn(this.binaryPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.child = child;
    this.attachStreamLogger(child.stdout, 'stdout');
    this.attachStreamLogger(child.stderr, 'stderr');

    return await new Promise<SqueezeliteStatus>((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve(this.getStatus());
        }
      };

      const startupFallback = setTimeout(finish, 1000);
      startupFallback.unref?.();

      child.once('spawn', () => {
        clearTimeout(startupFallback);
        if (this.child !== child) {
          finish();
          return;
        }
        this.state = 'running';
        this.startedAt = Date.now();
        this.lastError = null;
        this.appendLog(`Squeezelite running (PID ${child.pid ?? 'unknown'})`, false);
        this.armHealthyUptimeTimer(child);
        this.emitStatus();
        finish();
      });

      child.once('error', (err) => {
        clearTimeout(startupFallback);
        if (this.child === child) {
          this.child = null;
        }
        this.clearHealthyTimer();
        this.state = 'error';
        this.startedAt = null;
        this.lastError = err.message;
        this.appendLog(`Process error: ${err.message}`, false);
        this.emitStatus();
        finish();
      });

      child.once('exit', (code, signal) => {
        clearTimeout(startupFallback);
        const isCurrent = this.child === child;
        if (isCurrent) {
          this.child = null;
          this.clearHealthyTimer();
        }

        const exitDesc =
          signal !== null ? `signal ${signal}` : `exit code ${code ?? 'unknown'}`;
        this.appendLog(`Process exited (${exitDesc})`, false);

        if (!isCurrent) {
          finish();
          return;
        }

        this.startedAt = null;

        if (this.intentionalStop || this.disposed) {
          this.state = 'stopped';
          this.emitStatus();
          finish();
          return;
        }

        if (code !== 0) {
          this.handleUnexpectedExit(exitDesc);
        } else {
          this.state = 'stopped';
          this.emitStatus();
        }
        finish();
      });
    });
  }

  public async stop(): Promise<SqueezeliteStatus> {
    this.intentionalStop = true;
    this.clearRestartTimer();
    this.clearHealthyTimer();

    const activeChild = this.child;
    if (!activeChild) {
      this.state = 'stopped';
      this.startedAt = null;
      this.restartCount = 0;
      this.emitStatus();
      return this.getStatus();
    }

    this.appendLog(`Stopping Squeezelite (PID ${activeChild.pid ?? 'unknown'})...`, false);

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };

      const forceTimer = setTimeout(() => {
        try {
          if (!activeChild.killed) {
            activeChild.kill('SIGKILL');
          }
        } catch {
          // ignore
        }
        finish();
      }, STOP_TIMEOUT_MS);
      forceTimer.unref?.();

      activeChild.once('exit', () => {
        clearTimeout(forceTimer);
        finish();
      });
      activeChild.once('close', () => {
        clearTimeout(forceTimer);
        finish();
      });

      try {
        activeChild.kill('SIGTERM');
      } catch {
        clearTimeout(forceTimer);
        finish();
      }
    });

    if (this.child === activeChild) {
      this.child = null;
    }
    this.state = 'stopped';
    this.startedAt = null;
    this.restartCount = 0;
    this.emitStatus();
    return this.getStatus();
  }

  public async restart(): Promise<SqueezeliteStatus> {
    if (this.restartInFlight) {
      return this.restartInFlight;
    }
    // Coalesce back-to-back restart triggers (e.g. Settings save + explicit restart button)
    if (
      this.state === 'running' &&
      this.lastRestartCompletedAt > 0 &&
      Date.now() - this.lastRestartCompletedAt < 650
    ) {
      return this.getStatus();
    }

    const op = (async () => {
      await this.stop();
      this.restartCount = 0;
      const status = await this.start();
      this.lastRestartCompletedAt = Date.now();
      return status;
    })();

    this.restartInFlight = op;
    try {
      return await op;
    } finally {
      if (this.restartInFlight === op) {
        this.restartInFlight = null;
      }
    }
  }

  public async dispose(): Promise<void> {
    this.disposed = true;
    this.intentionalStop = true;
    this.clearRestartTimer();
    this.clearHealthyTimer();
    if (this.logEmitTimer) {
      clearTimeout(this.logEmitTimer);
      this.logEmitTimer = null;
    }

    // Synchronously initiate kill first so abrupt Electron shutdown never orphans the process.
    if (this.child && !this.child.killed) {
      try {
        this.child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }

    await this.stop();
    this.removeAllListeners();
  }

  private handleUnexpectedExit(exitDesc: string): void {
    if (this.restartCount < MAX_AUTO_RESTARTS) {
      const delayMs = BASE_RESTART_DELAY_MS * Math.pow(2, this.restartCount);
      this.restartCount += 1;
      this.state = 'error';
      this.lastError = `Squeezelite exited unexpectedly (${exitDesc}); restarting in ${(
        delayMs / 1000
      ).toFixed(1)}s (${this.restartCount}/${MAX_AUTO_RESTARTS})`;
      this.appendLog(this.lastError, false);
      this.emitStatus();

      this.clearRestartTimer();
      this.restartTimer = setTimeout(() => {
        this.restartTimer = null;
        if (!this.intentionalStop && !this.disposed) {
          void this.start();
        }
      }, delayMs);
      this.restartTimer.unref?.();
    } else {
      this.state = 'error';
      this.lastError = `Squeezelite exited unexpectedly (${exitDesc}) and reached max restarts (${MAX_AUTO_RESTARTS}).`;
      this.appendLog(this.lastError, false);
      this.emitStatus();
    }
  }

  private armHealthyUptimeTimer(child: ChildProcess): void {
    this.clearHealthyTimer();
    this.healthyTimer = setTimeout(() => {
      this.healthyTimer = null;
      if (this.child === child && this.state === 'running' && this.restartCount > 0) {
        this.restartCount = 0;
        this.emitStatus();
      }
    }, HEALTHY_UPTIME_RESET_MS);
    this.healthyTimer.unref?.();
  }

  private attachStreamLogger(
    stream: NodeJS.ReadableStream | null,
    label: 'stdout' | 'stderr',
  ): void {
    if (!stream) {
      return;
    }
    let remainder = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      remainder += chunk;
      const lines = remainder.split(/\r?\n/);
      remainder = lines.pop() ?? '';
      for (const line of lines) {
        const cleaned = line.trimEnd();
        if (cleaned.length > 0) {
          const prefix = label === 'stderr' ? '[err] ' : '';
          this.appendLog(`${prefix}${cleaned}`, true);
        }
      }
    });
    stream.on('end', () => {
      const cleaned = remainder.trimEnd();
      if (cleaned.length > 0) {
        const prefix = label === 'stderr' ? '[err] ' : '';
        this.appendLog(`${prefix}${cleaned}`, true);
      }
      remainder = '';
    });
  }

  private appendLog(message: string, scheduleEmit: boolean): void {
    const entry = `[${formatLogTimestamp()}] ${message}`;
    this.logs.push(entry);
    if (this.logs.length > MAX_LOG_LINES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_LINES);
    }

    if (scheduleEmit && !this.logEmitTimer && !this.disposed) {
      this.logEmitTimer = setTimeout(() => {
        this.logEmitTimer = null;
        if (!this.disposed) {
          this.emitStatus();
        }
      }, LOG_EMIT_THROTTLE_MS);
      this.logEmitTimer.unref?.();
    }
  }

  private emitStatus(): void {
    if (this.logEmitTimer) {
      clearTimeout(this.logEmitTimer);
      this.logEmitTimer = null;
    }
    this.emit('statusChanged', this.getStatus());
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private clearHealthyTimer(): void {
    if (this.healthyTimer) {
      clearTimeout(this.healthyTimer);
      this.healthyTimer = null;
    }
  }
}
