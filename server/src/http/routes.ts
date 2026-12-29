import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { query } from '../db/pool';
import { config } from '../config';
import { hashPassword, verifyPassword } from '../auth/password';
import { requireAdmin, requireAuth, signToken, type AuthedRequest } from '../auth/auth';
import type { Role, ServerDto, UserDto } from '@shared/types';
import type { AlertService } from '../modules/alerts/alert-service';
import type { TurretService } from '../modules/turrets/turret-service';
import type { MapService } from '../modules/map/map-service';
import type { MarkerService, MarkerInput } from '../modules/map/marker-service';
import type { VendingService } from '../modules/vending/vending-service';
import type { TimerService } from '../modules/timers/timer-service';
import type { RustSessionManager } from '../rustplus/manager';
import { mapDevice } from '../modules/alerts/alert-service';
import { DEFAULT_MIXER_PRESETS } from '@shared/smelting';

export interface RouteDeps {
  alerts: AlertService;
  turrets: TurretService;
  map: MapService;
  markers: MarkerService;
  vending: VendingService;
  timers: TimerService;
  manager: RustSessionManager;
  emit: (event: string, payload: unknown) => void;
}

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  display_name: string;
  role: Role;
  telegram_user_id: string | null;
}

interface ServerRow {
  id: string;
  name: string;
  host: string;
  port: number;
  player_id: string;
  player_token: string;
  enabled: boolean;
  link_code: string;
  created_at: Date;
}

function mapUser(row: UserRow): UserDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    role: row.role,
    telegramUserId: row.telegram_user_id,
  };
}

function mapServer(row: ServerRow, deps: RouteDeps): ServerDto {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    port: Number(row.port),
    playerId: row.player_id,
    hasToken: Boolean(row.player_token),
    enabled: row.enabled,
    linkCode: row.link_code,
    status: deps.manager.getStatus(row.id),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function asyncHandler(fn: (req: AuthedRequest, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthedRequest, res)).catch(next);
  };
}

function parse<S extends z.ZodTypeAny>(schema: S, data: unknown, res: Response): z.infer<S> | null {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    res.status(400).json({ ok: false, error: issue ? `${issue.path.join('.')}: ${issue.message}` : 'Неверные данные.' });
    return null;
  }
  return result.data as z.infer<S>;
}

const markerKinds = ['zone', 'monument', 'base', 'shop', 'pin'] as const;
const priority = z.enum(['high', 'medium', 'low']);
const markerSchema = z.object({
  kind: z.enum(markerKinds),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  polygon: z.array(z.object({ x: z.number(), y: z.number() })).nullable().optional(),
  color: z.string().max(32).optional(),
  icon: z.string().max(32).optional(),
  tier: z.enum(['tier1', 'tier2', 'tier3']).nullable().optional(),
  activity: priority.nullable().optional(),
  status: z.enum(['active', 'raided', 'abandoned']).nullable().optional(),
  clanSize: z.number().int().min(0).max(100).nullable().optional(),
  photoUrl: z.string().max(1000).nullable().optional(),
  lootTags: z.array(z.string().max(40)).max(20).optional(),
});

export function createApiRouter(deps: RouteDeps): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // ---------- Авторизация ----------
  router.get(
    '/auth/status',
    asyncHandler(async (_req, res) => {
      const { rows } = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
      res.json({ needsSetup: rows[0]?.count === '0', botUsername: config.telegramBotUsername || null });
    }),
  );

  router.post(
    '/auth/setup',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ username: z.string().trim().min(2).max(40), password: z.string().min(6).max(200), displayName: z.string().max(80).optional() }), req.body, res);
      if (!body) return;
      const { rows } = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
      if (rows[0]?.count !== '0') {
        res.status(409).json({ ok: false, error: 'Первый админ уже создан. Войди в аккаунт.' });
        return;
      }
      const inserted = await query<UserRow>(
        `INSERT INTO users (username, password_hash, display_name, role) VALUES ($1,$2,$3,'admin') RETURNING *`,
        [body.username.toLowerCase(), hashPassword(body.password), body.displayName || body.username],
      );
      const user = mapUser(inserted.rows[0]);
      res.json({ ok: true, token: signToken(user), user });
    }),
  );

  router.post(
    '/auth/login',
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ username: z.string().trim().min(1), password: z.string().min(1) }), req.body, res);
      if (!body) return;
      const { rows } = await query<UserRow>('SELECT * FROM users WHERE username = $1', [body.username.toLowerCase()]);
      const row = rows[0];
      if (!row || !verifyPassword(body.password, row.password_hash)) {
        res.status(401).json({ ok: false, error: 'Неверный логин или пароль.' });
        return;
      }
      const user = mapUser(row);
      res.json({ ok: true, token: signToken(user), user });
    }),
  );

  router.get(
    '/auth/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { rows } = await query<UserRow>('SELECT * FROM users WHERE id = $1', [req.user!.id]);
      if (!rows[0]) {
        res.status(401).json({ ok: false, error: 'Аккаунт не найден.' });
        return;
      }
      res.json({ user: mapUser(rows[0]) });
    }),
  );

  // ---------- Пользователи (админ) ----------
  router.get(
    '/users',
    requireAuth,
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const { rows } = await query<UserRow>('SELECT * FROM users ORDER BY created_at ASC');
      res.json({ users: rows.map(mapUser) });
    }),
  );

  router.post(
    '/users',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          username: z.string().trim().min(2).max(40),
          password: z.string().min(6).max(200),
          displayName: z.string().max(80).optional(),
          role: z.enum(['admin', 'member']).default('member'),
        }),
        req.body,
        res,
      );
      if (!body) return;
      try {
        const inserted = await query<UserRow>(
          `INSERT INTO users (username, password_hash, display_name, role) VALUES ($1,$2,$3,$4) RETURNING *`,
          [body.username.toLowerCase(), hashPassword(body.password), body.displayName || body.username, body.role],
        );
        res.json({ ok: true, user: mapUser(inserted.rows[0]) });
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          res.status(409).json({ ok: false, error: 'Такой пользователь уже есть.' });
          return;
        }
        throw error;
      }
    }),
  );

  router.delete(
    '/users/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      if (req.params.id === req.user!.id) {
        res.status(400).json({ ok: false, error: 'Нельзя удалить самого себя.' });
        return;
      }
      await query('DELETE FROM users WHERE id = $1', [req.params.id]);
      res.json({ ok: true });
    }),
  );

  // ---------- Серверы (Rust+ подключения) ----------
  router.get(
    '/servers',
    requireAuth,
    asyncHandler(async (_req, res) => {
      const { rows } = await query<ServerRow>('SELECT * FROM servers ORDER BY created_at ASC');
      res.json({ servers: rows.map((row) => mapServer(row, deps)) });
    }),
  );

  const serverSchema = z.object({
    name: z.string().trim().min(1).max(80),
    host: z.string().trim().min(1).max(255),
    port: z.number().int().min(1).max(65535).default(28082),
    playerId: z.string().trim().min(1).max(100),
    playerToken: z.string().trim().min(1).max(2000),
    enabled: z.boolean().default(true),
  });

  router.post(
    '/servers',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(serverSchema, req.body, res);
      if (!body) return;
      const linkCode = crypto.randomBytes(4).toString('hex');
      const inserted = await query<ServerRow>(
        `INSERT INTO servers (name, host, port, player_id, player_token, enabled, link_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [body.name, body.host, body.port, body.playerId, body.playerToken, body.enabled, linkCode],
      );
      await deps.manager.reloadServer(inserted.rows[0].id);
      res.json({ ok: true, server: mapServer(inserted.rows[0], deps) });
    }),
  );

  router.put(
    '/servers/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(serverSchema.partial().extend({ playerToken: z.string().trim().max(2000).optional() }), req.body, res);
      if (!body) return;
      const curRes = await query<ServerRow>('SELECT * FROM servers WHERE id = $1', [req.params.id]);
      const cur = curRes.rows[0];
      if (!cur) {
        res.status(404).json({ ok: false, error: 'Сервер не найден.' });
        return;
      }
      const token = body.playerToken ? body.playerToken : cur.player_token;
      const updated = await query<ServerRow>(
        `UPDATE servers SET name=$2, host=$3, port=$4, player_id=$5, player_token=$6, enabled=$7, updated_at=now()
         WHERE id=$1 RETURNING *`,
        [
          cur.id,
          body.name ?? cur.name,
          body.host ?? cur.host,
          body.port ?? cur.port,
          body.playerId ?? cur.player_id,
          token,
          body.enabled ?? cur.enabled,
        ],
      );
      await deps.manager.reloadServer(cur.id);
      res.json({ ok: true, server: mapServer(updated.rows[0], deps) });
    }),
  );

  router.post(
    '/servers/:id/link-code',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const linkCode = crypto.randomBytes(4).toString('hex');
      const updated = await query<ServerRow>('UPDATE servers SET link_code = $2 WHERE id = $1 RETURNING *', [req.params.id, linkCode]);
      if (!updated.rows[0]) {
        res.status(404).json({ ok: false, error: 'Сервер не найден.' });
        return;
      }
      res.json({ ok: true, linkCode, server: mapServer(updated.rows[0], deps) });
    }),
  );

  router.delete(
    '/servers/:id',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      deps.manager.removeServer(id);
      await query('DELETE FROM servers WHERE id = $1', [id]);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/servers/:id/reconnect',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      await deps.manager.reloadServer(id);
      res.json({ ok: true, status: deps.manager.getStatus(id) });
    }),
  );

  // ---------- Устройства ----------
  router.get(
    '/servers/:id/devices',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { rows } = await query('SELECT * FROM devices WHERE server_id = $1 ORDER BY kind ASC, created_at ASC', [req.params.id]);
      res.json({ devices: rows.map((r) => mapDevice(r as never)) });
    }),
  );

  const deviceSchema = z.object({
    entityId: z.number().int().positive(),
    kind: z.enum(['alarm', 'switch', 'storage']),
    name: z.string().trim().max(120).default(''),
    enabled: z.boolean().default(true),
    cooldownSeconds: z.number().int().min(0).max(3600).default(60),
    turretGroupId: z.string().uuid().nullable().optional(),
  });

  router.post(
    '/servers/:id/devices',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const serverId = String(req.params.id);
      const body = parse(deviceSchema, req.body, res);
      if (!body) return;
      const inserted = await query(
        `INSERT INTO devices (server_id, entity_id, kind, name, enabled, cooldown_seconds, turret_group_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (server_id, entity_id) DO UPDATE SET kind=EXCLUDED.kind, name=EXCLUDED.name,
           enabled=EXCLUDED.enabled, cooldown_seconds=EXCLUDED.cooldown_seconds, turret_group_id=EXCLUDED.turret_group_id, updated_at=now()
         RETURNING *`,
        [serverId, body.entityId, body.kind, body.name, body.enabled, body.cooldownSeconds, body.turretGroupId || null],
      );
      await deps.manager.subscribeDevices(serverId);
      res.json({ ok: true, device: mapDevice(inserted.rows[0] as never) });
    }),
  );

  router.patch(
    '/servers/:id/devices/:deviceId',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(deviceSchema.partial(), req.body, res);
      if (!body) return;
      const cur = await query('SELECT * FROM devices WHERE id = $1 AND server_id = $2', [req.params.deviceId, req.params.id]);
      if (!cur.rows[0]) {
        res.status(404).json({ ok: false, error: 'Устройство не найдено.' });
        return;
      }
      const c = cur.rows[0] as Record<string, unknown>;
      const updated = await query(
        `UPDATE devices SET entity_id=$2, kind=$3, name=$4, enabled=$5, cooldown_seconds=$6, turret_group_id=$7, updated_at=now()
         WHERE id=$1 AND server_id=$8 RETURNING *`,
        [
          cur.rows[0].id,
          body.entityId ?? Number(c.entity_id),
          body.kind ?? c.kind,
          body.name ?? c.name,
          body.enabled ?? c.enabled,
          body.cooldownSeconds ?? c.cooldown_seconds,
          body.turretGroupId !== undefined ? body.turretGroupId : c.turret_group_id,
          req.params.id,
        ],
      );
      await deps.manager.subscribeDevices(String(req.params.id));
      res.json({ ok: true, device: mapDevice(updated.rows[0] as never) });
    }),
  );

  router.delete(
    '/servers/:id/devices/:deviceId',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      await query('DELETE FROM devices WHERE id = $1 AND server_id = $2', [req.params.deviceId, req.params.id]);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/servers/:id/devices/:deviceId/check',
    requireAuth,
    asyncHandler(async (req, res) => {
      const serverId = String(req.params.id);
      const devRes = await query('SELECT * FROM devices WHERE id = $1 AND server_id = $2', [req.params.deviceId, serverId]);
      const dev = devRes.rows[0];
      if (!dev) {
        res.status(404).json({ ok: false, error: 'Устройство не найдено.' });
        return;
      }
      const session = deps.manager.getSession(serverId);
      if (!session || !session.isConnected) {
        res.status(409).json({ ok: false, error: 'Нет соединения с Rust+ сервером.' });
        return;
      }
      try {
        const info = await session.getEntityInfo(Number(dev.entity_id));
        const value = typeof info.payload?.value === 'boolean' ? info.payload.value : null;
        const updated = await query(
          'UPDATE devices SET value = COALESCE($2, value), online = TRUE, updated_at = now() WHERE id = $1 RETURNING *',
          [dev.id, value],
        );
        res.json({ ok: true, device: mapDevice(updated.rows[0] as never) });
      } catch (error) {
        await query('UPDATE devices SET online = FALSE, updated_at = now() WHERE id = $1', [dev.id]);
        res.status(502).json({ ok: false, error: error instanceof Error ? error.message : String(error) });
      }
    }),
  );

  // ---------- Алерты ----------
  router.get(
    '/servers/:id/alerts',
    requireAuth,
    asyncHandler(async (req, res) => {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      res.json({ alerts: await deps.alerts.listAlerts(String(req.params.id), limit) });
    }),
  );

  router.post(
    '/servers/:id/alerts/:alertId/ack',
    requireAuth,
    asyncHandler(async (req, res) => {
      const ok = await deps.alerts.acknowledge(String(req.params.id), String(req.params.alertId));
      if (!ok) {
        res.status(404).json({ ok: false, error: 'Тревога не найдена.' });
        return;
      }
      deps.emit('alertAck', { id: String(req.params.alertId) });
      res.json({ ok: true });
    }),
  );

  // ---------- Турели ----------
  router.get(
    '/servers/:id/turrets/groups',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ groups: await deps.turrets.listGroups(String(req.params.id)) });
    }),
  );

  const groupSchema = z.object({
    name: z.string().trim().min(1).max(120),
    switchEntityIds: z.array(z.number().int().positive()).max(50).default([]),
  });

  router.post(
    '/servers/:id/turrets/groups',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(groupSchema, req.body, res);
      if (!body) return;
      const group = await deps.turrets.createGroup(String(req.params.id), body.name, body.switchEntityIds);
      res.json({ ok: true, group });
    }),
  );

  router.patch(
    '/servers/:id/turrets/groups/:groupId',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(groupSchema.partial(), req.body, res);
      if (!body) return;
      const group = await deps.turrets.updateGroup(String(req.params.id), String(req.params.groupId), body);
      if (!group) {
        res.status(404).json({ ok: false, error: 'Группа не найдена.' });
        return;
      }
      res.json({ ok: true, group });
    }),
  );

  router.delete(
    '/servers/:id/turrets/groups/:groupId',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const ok = await deps.turrets.deleteGroup(String(req.params.id), String(req.params.groupId));
      res.json({ ok });
    }),
  );

  router.post(
    '/servers/:id/turrets/groups/:groupId/trigger',
    requireAuth,
    asyncHandler(async (req, res) => {
      const body = parse(z.object({ action: z.enum(['on', 'off']).default('on') }), req.body || {}, res);
      if (!body) return;
      const actor = `${req.user!.username}${req.user!.role === 'admin' ? ' (админ)' : ''}`;
      try {
        const result = await deps.turrets.trigger(String(req.params.id), String(req.params.groupId), actor, body.action);
        deps.emit('turretAction', result.action);
        res.json(result);
      } catch (error) {
        if ((error as { code?: string }).code === 'NOT_FOUND') {
          res.status(404).json({ ok: false, error: 'Группа не найдена.' });
          return;
        }
        throw error;
      }
    }),
  );

  router.get(
    '/servers/:id/turrets/actions',
    requireAuth,
    asyncHandler(async (req, res) => {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      res.json({ actions: await deps.turrets.listActions(String(req.params.id), limit) });
    }),
  );

  // ---------- Карта ----------
  router.get(
    '/servers/:id/map',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ map: await deps.map.getMap(String(req.params.id)) });
    }),
  );

  router.post(
    '/servers/:id/map/refresh',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const serverId = String(req.params.id);
      const session = deps.manager.getSession(serverId);
      if (!session || !session.isConnected) {
        res.status(409).json({ ok: false, error: 'Нет соединения с Rust+ сервером.' });
        return;
      }
      const raw = await session.getMap();
      await deps.map.saveMap(serverId, raw);
      deps.emit('mapUpdate', { serverId });
      res.json({ ok: true });
    }),
  );

  router.get(
    '/servers/:id/team',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ members: deps.map.getTeam(String(req.params.id)) });
    }),
  );

  router.patch(
    '/servers/:id/monuments/:token',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          name: z.string().max(120).optional(),
          priority: priority.optional(),
          activity: priority.optional(),
          loot: z.boolean().optional(),
          recycler: z.boolean().optional(),
          risk: priority.optional(),
          note: z.string().max(500).optional(),
        }),
        req.body,
        res,
      );
      if (!body) return;
      await deps.map.updateMonumentTag(String(req.params.id), String(req.params.token), body, req.user!.id);
      deps.emit('monumentsChanged', { serverId: String(req.params.id) });
      res.json({ ok: true });
    }),
  );

  // ---------- Метки карты ----------
  router.get(
    '/servers/:id/markers',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ markers: await deps.markers.list(String(req.params.id)) });
    }),
  );

  router.get(
    '/servers/:id/markers/history',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ history: await deps.markers.listHistory(String(req.params.id), Number(req.query.limit) || 50) });
    }),
  );

  router.post(
    '/servers/:id/markers',
    requireAuth,
    asyncHandler(async (req, res) => {
      const body = parse(markerSchema, req.body, res);
      if (!body) return;
      const marker = await deps.markers.create(
        String(req.params.id),
        body as MarkerInput,
        { id: req.user!.id, username: req.user!.username },
      );
      deps.emit('markersChanged', { serverId: String(req.params.id) });
      res.json({ ok: true, marker });
    }),
  );

  router.patch(
    '/servers/:id/markers/:markerId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const body = parse(markerSchema.partial(), req.body, res);
      if (!body) return;
      const marker = await deps.markers.update(
        String(req.params.id),
        String(req.params.markerId),
        body as Partial<MarkerInput>,
        { id: req.user!.id, username: req.user!.username },
      );
      if (!marker) {
        res.status(404).json({ ok: false, error: 'Метка не найдена.' });
        return;
      }
      deps.emit('markersChanged', { serverId: String(req.params.id) });
      res.json({ ok: true, marker });
    }),
  );

  router.delete(
    '/servers/:id/markers/:markerId',
    requireAuth,
    asyncHandler(async (req, res) => {
      const ok = await deps.markers.remove(String(req.params.id), String(req.params.markerId), {
        id: req.user!.id,
        username: req.user!.username,
      });
      if (ok) deps.emit('markersChanged', { serverId: String(req.params.id) });
      res.json({ ok });
    }),
  );

  // ---------- Вендинги (упрощённая оценка цен) ----------
  router.get(
    '/servers/:id/vending',
    requireAuth,
    asyncHandler(async (req, res) => {
      const force = req.query.refresh === '1';
      const offers = await deps.vending.evaluate(String(req.params.id), force);
      res.json({
        offers,
        windowHours: config.vending.windowHours,
        minSamples: config.vending.minSamples,
        cacheSeconds: config.vending.cacheSeconds,
      });
    }),
  );

  router.post(
    '/servers/:id/vending/refresh',
    requireAuth,
    asyncHandler(async (req, res) => {
      const serverId = String(req.params.id);
      const session = deps.manager.getSession(serverId);
      if (!session || !session.isConnected) {
        res.status(409).json({ ok: false, error: 'Нет соединения с Rust+ сервером.' });
        return;
      }
      const markers = await session.getMapMarkers();
      const result = await deps.vending.ingestMarkers(serverId, markers.markers || []);
      deps.emit('vendingUpdate', { serverId });
      res.json({ ok: true, offers: result.offers });
    }),
  );

  // ---------- Таймеры и миксер ----------
  router.get(
    '/servers/:id/timers',
    requireAuth,
    asyncHandler(async (req, res) => {
      res.json({ timers: await deps.timers.list(String(req.params.id), String(req.query.status || '')) });
    }),
  );

  router.post(
    '/servers/:id/timers',
    requireAuth,
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          kind: z.enum(['furnace', 'mixer']),
          title: z.string().trim().min(1).max(200),
          payload: z.record(z.unknown()).optional(),
          readyAt: z.string().datetime().optional(),
          readyMinutes: z.number().min(0.1).max(24 * 60).optional(),
          remindBeforeMin: z.number().int().min(0).max(240).default(5),
        }),
        req.body,
        res,
      );
      if (!body) return;
      const readyAt = body.readyAt ? new Date(body.readyAt) : new Date(Date.now() + (body.readyMinutes ?? 10) * 60 * 1000);
      if (Number.isNaN(readyAt.getTime())) {
        res.status(400).json({ ok: false, error: 'Некорректное время готовности.' });
        return;
      }
      const timer = await deps.timers.create({
        serverId: String(req.params.id),
        kind: body.kind,
        title: body.title,
        payload: body.payload || {},
        readyAt,
        remindBeforeMin: body.remindBeforeMin,
        createdBy: req.user!.id,
      });
      res.json({ ok: true, timer });
    }),
  );

  router.post(
    '/servers/:id/timers/:timerId/cancel',
    requireAuth,
    asyncHandler(async (req, res) => {
      const timer = await deps.timers.cancel(String(req.params.id), String(req.params.timerId));
      if (!timer) {
        res.status(404).json({ ok: false, error: 'Таймер не найден или уже закрыт.' });
        return;
      }
      res.json({ ok: true, timer });
    }),
  );

  router.get(
    '/servers/:id/mixer-presets',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { rows } = await query<{ id: string; name: string; ready_minutes: number; ingredients: { item: string; amount: number }[]; note: string }>(
        'SELECT * FROM mixer_presets WHERE server_id = $1',
        [req.params.id],
      );
      const custom = new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, readyMinutes: r.ready_minutes, ingredients: r.ingredients, note: r.note }]));
      const presets = DEFAULT_MIXER_PRESETS.map((p) => custom.get(p.id) || p);
      for (const row of rows) {
        if (!presets.some((p) => p.id === row.id)) {
          presets.push({ id: row.id, name: row.name, readyMinutes: row.ready_minutes, ingredients: row.ingredients, note: row.note });
        }
      }
      res.json({ presets });
    }),
  );

  router.put(
    '/servers/:id/mixer-presets/:presetId',
    requireAuth,
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = parse(
        z.object({
          name: z.string().trim().min(1).max(120),
          readyMinutes: z.number().int().min(1).max(600),
          ingredients: z.array(z.object({ item: z.string().min(1).max(80), amount: z.number().int().min(1).max(999) })).max(20),
          note: z.string().max(500).default(''),
        }),
        req.body,
        res,
      );
      if (!body) return;
      await query(
        `INSERT INTO mixer_presets (server_id, id, name, ready_minutes, ingredients, note)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6)
         ON CONFLICT (server_id, id) DO UPDATE SET name=EXCLUDED.name, ready_minutes=EXCLUDED.ready_minutes,
           ingredients=EXCLUDED.ingredients, note=EXCLUDED.note`,
        [req.params.id, req.params.presetId, body.name, body.readyMinutes, JSON.stringify(body.ingredients), body.note],
      );
      res.json({ ok: true });
    }),
  );

  // Единый обработчик ошибок
  router.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] ошибка:', error.message);
    res.status(500).json({ ok: false, error: error.message || 'Внутренняя ошибка сервера.' });
  });

  return router;
}
