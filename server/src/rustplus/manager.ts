import { query } from '../db/pool';
import { config } from '../config';
import { RustPlusSession } from './session';
import type { RustServerCredentials, TransportFactory } from './types';
import type { RustSessionStatus, TeamMemberDto } from '@shared/types';
import type { AlertService } from '../modules/alerts/alert-service';
import type { MapService } from '../modules/map/map-service';
import type { VendingService } from '../modules/vending/vending-service';

export interface ServerRow {
  id: string;
  name: string;
  host: string;
  port: number;
  player_id: string;
  player_token: string;
  enabled: boolean;
}

interface SessionEntry {
  server: ServerRow;
  session: RustPlusSession;
  timers: NodeJS.Timeout[];
}

export interface SessionManagerDeps {
  factory: TransportFactory;
  alertService: AlertService;
  mapService: MapService;
  vendingService: VendingService;
  onStatus?: (status: RustSessionStatus) => void;
  onTeam?: (serverId: string, members: TeamMemberDto[]) => void;
  onMap?: (serverId: string) => void;
  onVending?: (serverId: string) => void;
}

/**
 * Единый менеджер Rust+-сессий: одна сессия на сервер/аккаунт,
 * авто-реконнект, опрос команды/маркеров карты, подписки на устройства.
 */
export class RustSessionManager {
  private entries = new Map<string, SessionEntry>();
  private deps: SessionManagerDeps;

  constructor(deps: SessionManagerDeps) {
    this.deps = deps;
  }

  async start(): Promise<void> {
    const { rows } = await query<ServerRow>('SELECT * FROM servers WHERE enabled = TRUE ORDER BY created_at ASC');
    for (const row of rows) this.addServer(row);
  }

  async stop(): Promise<void> {
    for (const id of [...this.entries.keys()]) this.removeServer(id);
  }

  addServer(row: ServerRow): void {
    this.removeServer(row.id);
    const creds: RustServerCredentials = {
      id: row.id,
      name: row.name,
      host: row.host,
      port: Number(row.port),
      playerId: row.player_id,
      playerToken: row.player_token,
    };
    const session = new RustPlusSession(creds, {
      factory: this.deps.factory,
      minIntervalMs: config.rustplus.minCommandIntervalMs,
      timeoutMs: config.rustplus.commandTimeoutMs,
      maxQueue: config.rustplus.maxQueue,
    });
    const entry: SessionEntry = { server: row, session, timers: [] };
    this.entries.set(row.id, entry);

    session.on('status', (status: RustSessionStatus) => {
      this.deps.onStatus?.(status);
    });
    session.on('entityChanged', (changed) => {
      this.deps.alertService.handleEntityChanged(row.id, changed).catch((error) => {
        console.error('[session] ошибка обработки entityChanged:', error instanceof Error ? error.message : error);
      });
    });
    session.on('ready', () => {
      void this.onReady(entry);
    });
    session.start();
  }

  removeServer(serverId: string): void {
    const entry = this.entries.get(serverId);
    if (!entry) return;
    for (const timer of entry.timers) clearInterval(timer);
    entry.timers = [];
    entry.session.stop();
    this.entries.delete(serverId);
  }

  async reload(): Promise<void> {
    await this.stop();
    await this.start();
  }

  async reloadServer(serverId: string): Promise<void> {
    const { rows } = await query<ServerRow>('SELECT * FROM servers WHERE id = $1', [serverId]);
    const row = rows[0];
    if (!row || !row.enabled) {
      this.removeServer(serverId);
      return;
    }
    this.addServer(row);
  }

  getSession(serverId: string): RustPlusSession | null {
    return this.entries.get(serverId)?.session || null;
  }

  getStatus(serverId: string): RustSessionStatus {
    const entry = this.entries.get(serverId);
    if (entry) return entry.session.status;
    return {
      serverId,
      state: 'disconnected',
      lastConnectedAt: null,
      lastError: null,
      queueLength: 0,
      reconnectAttempt: 0,
    };
  }

  getStatuses(): RustSessionStatus[] {
    return [...this.entries.values()].map((e) => e.session.status);
  }

  /** Подписка на устройства сервера (getEntityInfo включает broadcast в Rust+). */
  async subscribeDevices(serverId: string): Promise<void> {
    const entry = this.entries.get(serverId);
    if (!entry) return;
    const { rows } = await query<{ entity_id: string }>(
      'SELECT entity_id FROM devices WHERE server_id = $1 AND enabled = TRUE',
      [serverId],
    );
    for (const row of rows) entry.session.subscribeEntity(Number(row.entity_id));
  }

  private async onReady(entry: SessionEntry): Promise<void> {
    const serverId = entry.server.id;
    for (const timer of entry.timers) clearInterval(timer);
    entry.timers = [];
    await this.subscribeDevices(serverId).catch((error) => {
      console.error('[session] не удалось подписаться на устройства:', error instanceof Error ? error.message : error);
    });
    await this.pollTeam(serverId);
    await this.pollMarkers(serverId);
    await this.pollMap(entry);

    const teamEvery = Math.max(10, config.rustplus.teamPollSeconds) * 1000;
    const markersEvery = Math.max(30, config.rustplus.markersPollSeconds) * 1000;
    const mapEvery = Math.max(1, config.rustplus.mapRefreshHours) * 3600 * 1000;
    entry.timers.push(setInterval(() => void this.pollTeam(serverId), teamEvery));
    entry.timers.push(setInterval(() => void this.pollMarkers(serverId), markersEvery));
    entry.timers.push(setInterval(() => void this.pollMap(entry), mapEvery));
  }

  private async pollTeam(serverId: string): Promise<void> {
    const session = this.getSession(serverId);
    if (!session || !session.isConnected) return;
    try {
      const info = await session.getTeamInfo();
      const members = this.deps.mapService.setTeam(serverId, info.members || []);
      this.deps.onTeam?.(serverId, members);
    } catch (error) {
      // ошибки поллинга не роняют соединение; при обрыве сессия сама переподключится
      console.warn('[session] getTeamInfo:', error instanceof Error ? error.message : error);
    }
  }

  private async pollMarkers(serverId: string): Promise<void> {
    const session = this.getSession(serverId);
    if (!session || !session.isConnected) return;
    try {
      const res = await session.getMapMarkers();
      await this.deps.vendingService.ingestMarkers(serverId, res.markers || []);
      this.deps.onVending?.(serverId);
    } catch (error) {
      console.warn('[session] getMapMarkers:', error instanceof Error ? error.message : error);
    }
  }

  private async pollMap(entry: SessionEntry): Promise<void> {
    const serverId = entry.server.id;
    const session = this.getSession(serverId);
    if (!session || !session.isConnected) return;
    try {
      const current = await this.deps.mapService.getMap(serverId);
      const ageHours = current.fetchedAt ? (Date.now() - new Date(current.fetchedAt).getTime()) / 3600000 : Infinity;
      if (current.image && ageHours < config.rustplus.mapRefreshHours) return;
      const rawMap = await session.getMap();
      await this.deps.mapService.saveMap(serverId, rawMap);
      this.deps.onMap?.(serverId);
    } catch (error) {
      console.warn('[session] getMap:', error instanceof Error ? error.message : error);
    }
  }
}
