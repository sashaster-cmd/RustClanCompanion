import { EventEmitter } from 'node:events';
import type { RustSessionStatus } from '@shared/types';
import { CommandQueue, CommandQueueFullError } from './command-queue';
import type {
  EntityInfo,
  MapRaw,
  MapMarkerRaw,
  RustServerCredentials,
  RustTransport,
  TeamMember,
  TransportFactory,
} from './types';

export interface SessionOptions {
  factory: TransportFactory;
  minIntervalMs?: number;
  timeoutMs?: number;
  maxQueue?: number;
  /** База экспоненциальной задержки переподключения. */
  backoffBaseMs?: number;
  backoffMaxMs?: number;
}

/**
 * Одно Rust+-соединение (сервер + аккаунт игрока).
 * Держит авто-реконнект, очередь команд и подписки на сущности.
 */
export class RustPlusSession extends EventEmitter {
  readonly creds: RustServerCredentials;
  readonly queue: CommandQueue;
  private transport: RustTransport | null = null;
  private options: SessionOptions;
  private stopped = true;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private statusState: RustSessionStatus['state'] = 'disconnected';
  private lastConnectedAt: number | null = null;
  private lastError: string | null = null;
  private reconnectAttempt = 0;
  private subscribedEntities = new Set<number>();

  constructor(creds: RustServerCredentials, options: SessionOptions) {
    super();
    this.creds = creds;
    this.options = options;
    this.queue = new CommandQueue({
      minIntervalMs: options.minIntervalMs ?? 350,
      timeoutMs: options.timeoutMs ?? 8000,
      maxQueue: options.maxQueue ?? 50,
    });
  }

  get status(): RustSessionStatus {
    return {
      serverId: this.creds.id,
      state: this.statusState,
      lastConnectedAt: this.lastConnectedAt,
      lastError: this.lastError,
      queueLength: this.queue.length,
      reconnectAttempt: this.reconnectAttempt,
    };
  }

  get isConnected(): boolean {
    return this.statusState === 'connected' && this.transport !== null;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.queue.reopen();
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.queue.close();
    const t = this.transport;
    this.transport = null;
    if (t) {
      try {
        t.disconnect();
      } catch {
        // ignore
      }
    }
    this.setStatus('disconnected');
  }

  /** Подписка на сущность: getEntityInfo включает broadcast-уведомления Rust+. */
  subscribeEntity(entityId: number): void {
    this.subscribedEntities.add(entityId);
    if (this.isConnected) {
      this.getEntityInfo(entityId).catch(() => undefined);
    }
  }

  private open(): void {
    if (this.stopped) return;
    this.setStatus('connecting');
    let transport: RustTransport;
    try {
      transport = this.options.factory(this.creds);
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.setStatus('error');
      this.scheduleReconnect();
      return;
    }
    this.transport = transport;
    transport.on('connected', () => {
      if (this.transport !== transport) return;
      this.reconnectAttempt = 0;
      this.lastError = null;
      this.lastConnectedAt = Date.now();
      this.setStatus('connected');
      for (const entityId of this.subscribedEntities) {
        this.getEntityInfo(entityId).catch((error) => {
          this.emit('commandError', { entityId, error: error instanceof Error ? error.message : String(error) });
        });
      }
      this.emit('ready');
    });
    const onDown = (error?: Error) => {
      if (this.transport !== transport) return;
      if (error) this.lastError = error.message;
      this.transport = null;
      try {
        transport.disconnect();
      } catch {
        // ignore
      }
      if (!this.stopped) {
        this.setStatus('error');
        this.scheduleReconnect();
      }
    };
    transport.on('disconnected', () => onDown());
    transport.on('error', (error) => onDown(error instanceof Error ? error : new Error(String(error))));
    transport.on('entityChanged', (changed) => {
      if (this.transport !== transport) return;
      this.emit('entityChanged', changed);
    });
    try {
      transport.connect();
    } catch (error) {
      onDown(error instanceof Error ? error : new Error(String(error)));
    }
  }

  private scheduleReconnect(delayOverride?: number): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectAttempt += 1;
    const base = this.options.backoffBaseMs ?? 1000;
    const max = this.options.backoffMaxMs ?? 30000;
    const delay = delayOverride ?? Math.min(max, base * 2 ** Math.min(this.reconnectAttempt - 1, 8));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay);
    this.emit('status', this.status);
  }

  private setStatus(state: RustSessionStatus['state']): void {
    this.statusState = state;
    this.emit('status', this.status);
  }

  private ensureTransport(): RustTransport {
    if (!this.transport || this.statusState !== 'connected') throw new Error('Нет соединения с Rust+ сервером.');
    return this.transport;
  }

  private enqueue<T>(label: string, task: (transport: RustTransport) => Promise<T>): Promise<T> {
    return this.queue.enqueue(label, () => task(this.ensureTransport()));
  }

  getMap(): Promise<MapRaw> {
    return this.enqueue('getMap', (t) => t.getMap());
  }

  getTeamInfo(): Promise<{ members: TeamMember[] }> {
    return this.enqueue('getTeamInfo', (t) => t.getTeamInfo());
  }

  getMapMarkers(): Promise<{ markers: MapMarkerRaw[] }> {
    return this.enqueue('getMapMarkers', (t) => t.getMapMarkers());
  }

  getEntityInfo(entityId: number): Promise<EntityInfo> {
    return this.enqueue(`getEntityInfo:${entityId}`, (t) => t.getEntityInfo(entityId));
  }

  setEntityValue(entityId: number, value: boolean): Promise<EntityInfo> {
    return this.enqueue(`setEntityValue:${entityId}`, (t) => t.setEntityValue(entityId, value));
  }
}

export { CommandQueueFullError };
