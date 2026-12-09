import { EventEmitter } from 'node:events';
import net from 'node:net';
import {
  DEFAULT_APP_SETTINGS,
  type AvrConfig,
  type AvrState,
} from '../../src/shared/types';

const COMMAND_SPACING_MS = 85;
const CONNECT_TIMEOUT_MS = 5000;
const RAW_RESPONSE_QUIET_MS = 140;
const RAW_RESPONSE_MAX_WAIT_MS = 1200;
const MIN_POLL_INTERVAL_MS = 3000;
const BASE_RECONNECT_DELAY_MS = 2000;
const MAX_RECONNECT_DELAY_MS = 30_000;
const POWER_ON_INPUT_DELAY_MS = 500;

interface QueuedCommand {
  command: string;
  collectResponse: boolean;
  timeoutMs: number;
  resolve: (response: string) => void;
  reject: (err: Error) => void;
}

interface ActiveRawCollector {
  lines: string[];
  quietTimer: NodeJS.Timeout | null;
  maxTimer: NodeJS.Timeout;
  finish: () => void;
}

/**
 * Parses a Denon/Marantz master volume token:
 * - 2 digits ("50" -> 50, "08" -> 8)
 * - 3 digits half-dB ("505" -> 50.5, "005" -> 0.5)
 * Returns null if invalid or outside 0..98.
 */
export function parseDenonVolumeToken(token: string): number | null {
  const trimmed = token.trim();
  if (/^\d{2}$/.test(trimmed)) {
    const value = Number.parseInt(trimmed, 10);
    return value >= 0 && value <= 98 ? value : null;
  }

  if (/^\d{3}$/.test(trimmed)) {
    const whole = Number.parseInt(trimmed.slice(0, 2), 10);
    const tenth = Number.parseInt(trimmed[2], 10);
    if (tenth !== 0 && tenth !== 5) {
      return null;
    }
    const value = whole + tenth / 10;
    return value >= 0 && value <= 98 ? value : null;
  }

  return null;
}

/**
 * Converts Denon/Marantz 0..98 scale volume to dB (-80.0 .. +18.0 dB, where 80 = 0.0 dB).
 */
export function denonVolumeToDb(volume: number): number {
  const db = Math.round((volume - 80) * 10) / 10;
  return Object.is(db, -0) ? 0 : db;
}

/**
 * Formats a target volume into a Denon/Marantz MV command:
 * Rounds to nearest 0.5, clamps to 0..98, outputs MV50 / MV08 or MV505 / MV085.
 */
export function formatDenonVolumeCommand(volume: number): string {
  const safeInput = Number.isFinite(volume) ? volume : 0;
  const rounded = Math.round(safeInput * 2) / 2;
  const clamped = Math.max(0, Math.min(98, rounded));
  const whole = Math.floor(clamped);
  const hasHalf = Math.abs(clamped - whole - 0.5) < 0.001;
  const wholePadded = String(whole).padStart(2, '0');
  return hasHalf ? `MV${wholePadded}5` : `MV${wholePadded}`;
}

/**
 * Parses a single `\r`-delimited AVR status message into a partial AvrState patch.
 */
export function parseAvrMessage(line: string): Partial<AvrState> | null {
  const msg = line.trim();
  if (!msg) {
    return null;
  }

  if (msg === 'PWON') {
    return { power: 'ON' };
  }
  if (msg === 'PWSTANDBY') {
    return { power: 'STANDBY' };
  }

  if (msg === 'ZMON') {
    return { mainZonePower: 'ON' };
  }
  if (msg === 'ZMOFF') {
    return { mainZonePower: 'STANDBY' };
  }

  if (msg.startsWith('MVMAX')) {
    return null;
  }

  if (msg.startsWith('MV')) {
    const volume = parseDenonVolumeToken(msg.slice(2));
    if (volume === null) {
      return null;
    }
    return {
      volume,
      volumeDb: denonVolumeToDb(volume),
    };
  }

  if (msg === 'MUON') {
    return { muted: true };
  }
  if (msg === 'MUOFF') {
    return { muted: false };
  }

  if (msg.startsWith('SI')) {
    const source = msg.slice(2).trim();
    if (!source || source === '?') {
      return null;
    }
    return { inputSource: source };
  }

  if (msg.startsWith('MS')) {
    const mode = msg.slice(2).trim();
    if (!mode || mode === '?') {
      return null;
    }
    return { soundMode: mode };
  }

  return null;
}

function clampMaxVolume(maxVolume: number): number {
  const value = Number.isFinite(maxVolume) ? maxVolume : 75;
  return Math.max(0, Math.min(98, Math.round(value * 2) / 2));
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

export class DenonAvrClient extends EventEmitter {
  private config: AvrConfig;
  private state: AvrState;

  private socket: net.Socket | null = null;
  private connectPromise: Promise<AvrState> | null = null;
  private receiveBuffer = '';

  private commandQueue: QueuedCommand[] = [];
  private processingQueue = false;
  private lastCommandSentAt = 0;
  private activeRawCollector: ActiveRawCollector | null = null;

  private pollTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempt = 0;
  private intentionalDisconnect = false;
  private disposed = false;

  constructor(initialConfig?: Partial<AvrConfig>) {
    super();
    this.config = {
      ...DEFAULT_APP_SETTINGS.avr,
      ...initialConfig,
    };
    this.config.port = this.config.port || 23;
    this.config.maxVolume = clampMaxVolume(this.config.maxVolume);

    this.state = {
      connected: false,
      host: this.config.host,
      port: this.config.port,
      brand: this.config.brand,
      power: 'UNKNOWN',
      mainZonePower: 'UNKNOWN',
      volume: 0,
      volumeDb: denonVolumeToDb(0),
      maxVolume: this.config.maxVolume,
      muted: false,
      inputSource: '',
      soundMode: '',
      lastError: null,
      lastUpdated: Date.now(),
    };
  }

  public configure(config: AvrConfig): void {
    const prevEnabled = this.config.enabled;
    const prevHost = this.config.host.trim();
    const prevPort = this.config.port || 23;
    const prevPoll = this.config.pollIntervalMs;

    this.config = {
      ...config,
      host: config.host.trim(),
      port: config.port > 0 ? config.port : 23,
      maxVolume: clampMaxVolume(config.maxVolume),
    };

    this.patchState({
      host: this.config.host,
      port: this.config.port,
      brand: this.config.brand,
      maxVolume: this.config.maxVolume,
    });

    const targetChanged = prevHost !== this.config.host || prevPort !== this.config.port;

    if (!this.config.enabled || !this.config.host) {
      if (this.socket || this.reconnectTimer) {
        void this.disconnect();
      }
      return;
    }

    if (targetChanged || (!prevEnabled && this.config.enabled)) {
      this.intentionalDisconnect = false;
      this.reconnectAttempt = 0;
      if (this.socket) {
        this.teardownSocket(true);
      }
      void this.connect(this.config.host, this.config.port);
      return;
    }

    if (prevPoll !== this.config.pollIntervalMs && this.state.connected) {
      this.startPolling();
    }
  }

  public getState(): AvrState {
    return { ...this.state };
  }

  public async connect(host?: string, port?: number): Promise<AvrState> {
    if (this.disposed) {
      return this.getState();
    }

    const targetHost = (host ?? this.config.host).trim();
    const targetPort = port && port > 0 ? port : this.config.port || 23;

    if (host !== undefined) {
      this.config.host = targetHost;
    }
    if (port !== undefined && port > 0) {
      this.config.port = targetPort;
    }

    if (!targetHost) {
      this.patchState({
        connected: false,
        host: '',
        port: targetPort,
        lastError: 'AVR host address is not configured',
      });
      return this.getState();
    }

    const sameTarget =
      this.state.host === targetHost && this.state.port === targetPort;
    if (this.socket && !this.socket.destroyed && this.state.connected && sameTarget) {
      return this.getState();
    }

    if (this.connectPromise && sameTarget) {
      return this.connectPromise;
    }

    this.intentionalDisconnect = false;
    this.clearReconnectTimer();
    this.teardownSocket(true);

    this.patchState({
      host: targetHost,
      port: targetPort,
      lastError: null,
    });

    const promise = new Promise<AvrState>((resolve) => {
      const socket = new net.Socket();
      this.socket = socket;
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 15_000);

      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          if (this.connectPromise === promise) {
            this.connectPromise = null;
          }
          resolve(this.getState());
        }
      };

      const connectTimer = setTimeout(() => {
        if (!settled) {
          const timeoutError = `Connection timed out to AVR ${targetHost}:${targetPort}`;
          this.patchState({ connected: false, lastError: timeoutError });
          socket.destroy();
          finish();
        }
      }, CONNECT_TIMEOUT_MS);
      connectTimer.unref?.();

      socket.on('connect', () => {
        clearTimeout(connectTimer);
        if (this.socket !== socket) {
          socket.destroy();
          finish();
          return;
        }
        this.reconnectAttempt = 0;
        this.receiveBuffer = '';
        this.patchState({
          connected: true,
          host: targetHost,
          port: targetPort,
          lastError: null,
        });
        this.startPolling();
        void this.refresh();
        finish();
      });

      socket.on('data', (chunk: Buffer) => {
        if (this.socket !== socket) {
          return;
        }
        this.handleSocketData(chunk.toString('utf8'));
      });

      socket.on('error', (err: Error) => {
        clearTimeout(connectTimer);
        if (this.socket !== socket) {
          return;
        }
        this.patchState({
          connected: false,
          lastError: err.message || 'AVR TCP connection error',
        });
        finish();
      });

      socket.on('close', () => {
        clearTimeout(connectTimer);
        if (this.socket !== socket) {
          finish();
          return;
        }
        this.socket = null;
        this.stopPolling();
        this.finishActiveRawCollector();
        this.rejectQueuedCommands(new Error('AVR connection closed'));

        if (this.state.connected) {
          this.patchState({ connected: false });
        }

        if (
          !this.intentionalDisconnect &&
          !this.disposed &&
          this.config.enabled &&
          this.config.host.trim().length > 0
        ) {
          this.scheduleReconnect();
        }

        finish();
      });

      socket.connect({ host: targetHost, port: targetPort });
    });

    this.connectPromise = promise;
    return promise;
  }

  public async disconnect(): Promise<AvrState> {
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.stopPolling();
    this.teardownSocket(true);
    this.patchState({ connected: false });
    return this.getState();
  }

  public async refresh(): Promise<AvrState> {
    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    const queries = ['PW?', 'ZM?', 'MV?', 'MU?', 'SI?', 'MS?'];
    const pending = queries.map((cmd) =>
      this.enqueueCommand(cmd, false, 1000).catch(() => ''),
    );
    await Promise.all(pending);
    await delay(140);
    return this.getState();
  }

  public async setPower(on: boolean): Promise<AvrState> {
    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    try {
      if (on) {
        await this.enqueueCommand('PWON', false, 1000);
        await this.enqueueCommand('ZMON', false, 1000);
        this.patchState({ power: 'ON', mainZonePower: 'ON' });
      } else {
        await this.enqueueCommand('PWSTANDBY', false, 1000);
        this.patchState({ power: 'STANDBY', mainZonePower: 'STANDBY' });
      }
    } catch (err) {
      this.patchState({
        lastError: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getState();
  }

  public async setVolume(volume: number): Promise<AvrState> {
    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    const maxVol = clampMaxVolume(this.config.maxVolume);
    const safeInput = Number.isFinite(volume) ? volume : 0;
    const clamped = Math.max(0, Math.min(maxVol, Math.round(safeInput * 2) / 2));
    const cmd = formatDenonVolumeCommand(clamped);

    try {
      await this.enqueueCommand(cmd, false, 1000);
      this.patchState({
        volume: clamped,
        volumeDb: denonVolumeToDb(clamped),
      });
    } catch (err) {
      this.patchState({
        lastError: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getState();
  }

  public async volumeStep(direction: 'up' | 'down'): Promise<AvrState> {
    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    const maxVol = clampMaxVolume(this.config.maxVolume);

    if (direction === 'up') {
      if (this.state.volume >= maxVol) {
        return this.getState();
      }
      if (this.state.volume + 0.5 > maxVol) {
        return this.setVolume(maxVol);
      }
      try {
        await this.enqueueCommand('MVUP', false, 1000);
      } catch (err) {
        this.patchState({
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      return this.getState();
    }

    try {
      await this.enqueueCommand('MVDOWN', false, 1000);
    } catch (err) {
      this.patchState({
        lastError: err instanceof Error ? err.message : String(err),
      });
    }
    return this.getState();
  }

  public async setMute(muted: boolean | 'toggle'): Promise<AvrState> {
    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    const targetMuted = muted === 'toggle' ? !this.state.muted : muted;
    try {
      await this.enqueueCommand(targetMuted ? 'MUON' : 'MUOFF', false, 1000);
      this.patchState({ muted: targetMuted });
    } catch (err) {
      this.patchState({
        lastError: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getState();
  }

  public async setInput(sourceCode: string): Promise<AvrState> {
    const cleaned = sourceCode.trim().toUpperCase();
    if (!cleaned) {
      return this.getState();
    }

    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    try {
      await this.enqueueCommand(`SI${cleaned}`, false, 1000);
      this.patchState({ inputSource: cleaned });
    } catch (err) {
      this.patchState({
        lastError: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getState();
  }

  public async setSoundMode(modeCode: string): Promise<AvrState> {
    const cleaned = modeCode.trim().toUpperCase();
    if (!cleaned) {
      return this.getState();
    }

    const connected = await this.ensureConnected();
    if (!connected) {
      return this.getState();
    }

    try {
      await this.enqueueCommand(`MS${cleaned}`, false, 1000);
      this.patchState({ soundMode: cleaned });
    } catch (err) {
      this.patchState({
        lastError: err instanceof Error ? err.message : String(err),
      });
    }

    return this.getState();
  }

  public async sendRaw(command: string): Promise<string> {
    const cleaned = command.replace(/[\r\n]+/g, '').trim();
    if (!cleaned) {
      return '';
    }

    const connected = await this.ensureConnected();
    if (!connected) {
      throw new Error(this.state.lastError || 'Not connected to Denon/Marantz AVR');
    }

    return this.enqueueCommand(cleaned, true, RAW_RESPONSE_MAX_WAIT_MS);
  }

  public async handleLmsPlaybackStarted(): Promise<void> {
    if (
      this.disposed ||
      !this.config.enabled ||
      !this.config.autoPowerOnPlay ||
      !this.config.host.trim()
    ) {
      return;
    }

    const connected = await this.ensureConnected();
    if (!connected) {
      return;
    }

    const needsPowerOn =
      this.state.power !== 'ON' || this.state.mainZonePower !== 'ON';
    if (needsPowerOn) {
      await this.setPower(true);
      if (this.config.autoInputOnPlay.trim()) {
        await delay(POWER_ON_INPUT_DELAY_MS);
      }
    }

    if (this.disposed || !this.state.connected) {
      return;
    }

    const targetInput = this.config.autoInputOnPlay.trim().toUpperCase();
    if (targetInput && this.state.inputSource.toUpperCase() !== targetInput) {
      await this.setInput(targetInput);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.stopPolling();
    this.teardownSocket(true);
    this.removeAllListeners();
  }

  private async ensureConnected(): Promise<boolean> {
    if (this.socket && !this.socket.destroyed && this.state.connected) {
      return true;
    }
    if (!this.config.host.trim()) {
      return false;
    }
    const state = await this.connect(this.config.host, this.config.port);
    return state.connected;
  }

  private enqueueCommand(
    command: string,
    collectResponse: boolean,
    timeoutMs: number,
  ): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (!this.socket || this.socket.destroyed || !this.state.connected) {
        reject(new Error('AVR socket is not connected'));
        return;
      }

      this.commandQueue.push({
        command,
        collectResponse,
        timeoutMs,
        resolve,
        reject,
      });

      if (!this.processingQueue) {
        void this.drainCommandQueue();
      }
    });
  }

  private async drainCommandQueue(): Promise<void> {
    if (this.processingQueue) {
      return;
    }
    this.processingQueue = true;

    try {
      while (this.commandQueue.length > 0) {
        const item = this.commandQueue.shift()!;

        if (!this.socket || this.socket.destroyed || !this.state.connected) {
          item.reject(new Error('AVR socket disconnected before command was sent'));
          continue;
        }

        const elapsed = Date.now() - this.lastCommandSentAt;
        if (elapsed < COMMAND_SPACING_MS) {
          await delay(COMMAND_SPACING_MS - elapsed);
        }

        if (!this.socket || this.socket.destroyed || !this.state.connected) {
          item.reject(new Error('AVR socket disconnected while waiting to send command'));
          continue;
        }

        try {
          if (item.collectResponse) {
            const response = await this.writeAndCollectResponse(
              item.command,
              item.timeoutMs,
            );
            item.resolve(response);
          } else {
            await this.writeLine(item.command);
            item.resolve('');
          }
        } catch (err) {
          item.reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    } finally {
      this.processingQueue = false;
    }
  }

  private writeLine(command: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = this.socket;
      if (!socket || socket.destroyed) {
        reject(new Error('AVR socket is not connected'));
        return;
      }
      this.lastCommandSentAt = Date.now();
      socket.write(`${command}\r`, 'utf8', (err) => {
        if (err) {
          reject(err);
        } else {
          resolve();
        }
      });
    });
  }

  private writeAndCollectResponse(
    command: string,
    timeoutMs: number,
  ): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      this.finishActiveRawCollector();

      let done = false;
      const collector: ActiveRawCollector = {
        lines: [],
        quietTimer: null,
        maxTimer: setTimeout(() => {
          collector.finish();
        }, timeoutMs),
        finish: () => {
          if (done) {
            return;
          }
          done = true;
          clearTimeout(collector.maxTimer);
          if (collector.quietTimer) {
            clearTimeout(collector.quietTimer);
            collector.quietTimer = null;
          }
          if (this.activeRawCollector === collector) {
            this.activeRawCollector = null;
          }
          resolve(collector.lines.join('\n'));
        },
      };
      collector.maxTimer.unref?.();
      this.activeRawCollector = collector;

      this.writeLine(command).catch((err) => {
        if (!done) {
          done = true;
          clearTimeout(collector.maxTimer);
          if (collector.quietTimer) {
            clearTimeout(collector.quietTimer);
          }
          if (this.activeRawCollector === collector) {
            this.activeRawCollector = null;
          }
          reject(err);
        }
      });
    });
  }

  private handleSocketData(chunk: string): void {
    this.receiveBuffer += chunk;
    const parts = this.receiveBuffer.split('\r');
    this.receiveBuffer = parts.pop() ?? '';

    let stateChanged = false;

    for (const rawPart of parts) {
      const line = rawPart.replace(/\n/g, '').trim();
      if (!line) {
        continue;
      }

      if (this.activeRawCollector) {
        this.activeRawCollector.lines.push(line);
        if (this.activeRawCollector.quietTimer) {
          clearTimeout(this.activeRawCollector.quietTimer);
        }
        const collector = this.activeRawCollector;
        collector.quietTimer = setTimeout(() => {
          collector.finish();
        }, RAW_RESPONSE_QUIET_MS);
        collector.quietTimer.unref?.();
      }

      const parsed = parseAvrMessage(line);
      if (parsed && this.applyStatePatch(parsed)) {
        stateChanged = true;
      }
    }

    if (stateChanged) {
      this.state.lastUpdated = Date.now();
      this.emit('stateChanged', this.getState());
    }
  }

  private applyStatePatch(patch: Partial<AvrState>): boolean {
    let changed = false;
    const current = this.state as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined && current[key] !== value) {
        current[key] = value;
        changed = true;
      }
    }
    return changed;
  }

  private patchState(patch: Partial<AvrState>): void {
    if (this.applyStatePatch(patch)) {
      this.state.lastUpdated = Date.now();
      this.emit('stateChanged', this.getState());
    }
  }

  private startPolling(): void {
    this.stopPolling();
    const configuredInterval = this.config.pollIntervalMs;
    if (!Number.isFinite(configuredInterval) || configuredInterval <= 0) {
      return;
    }
    const intervalMs = Math.max(MIN_POLL_INTERVAL_MS, Math.round(configuredInterval));
    this.pollTimer = setInterval(() => {
      if (
        !this.disposed &&
        this.state.connected &&
        this.commandQueue.length === 0
      ) {
        void this.refresh();
      }
    }, intervalMs);
    this.pollTimer.unref?.();
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.disposed) {
      return;
    }
    const delayMs = Math.min(
      MAX_RECONNECT_DELAY_MS,
      BASE_RECONNECT_DELAY_MS * Math.pow(2, this.reconnectAttempt),
    );
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (
        !this.disposed &&
        !this.intentionalDisconnect &&
        this.config.enabled &&
        this.config.host.trim()
      ) {
        void this.connect(this.config.host, this.config.port);
      }
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private finishActiveRawCollector(): void {
    if (this.activeRawCollector) {
      this.activeRawCollector.finish();
      this.activeRawCollector = null;
    }
  }

  private rejectQueuedCommands(err: Error): void {
    while (this.commandQueue.length > 0) {
      const item = this.commandQueue.shift()!;
      item.reject(err);
    }
  }

  private teardownSocket(rejectQueue: boolean): void {
    this.finishActiveRawCollector();
    if (rejectQueue) {
      this.rejectQueuedCommands(new Error('AVR disconnected'));
    }
    const existing = this.socket;
    this.socket = null;
    this.receiveBuffer = '';
    if (existing) {
      existing.removeAllListeners();
      try {
        existing.destroy();
      } catch {
        // ignore
      }
    }
  }
}
