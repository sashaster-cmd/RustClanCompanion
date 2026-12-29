import { query, withTransaction } from '../../db/pool';
import type { MapMarkerDto, MarkerHistoryDto, MarkerKind, MarkerStatus, Priority, ZoneTier } from '@shared/types';
import { mapMarker } from './map-service';

export interface MarkerInput {
  kind: MarkerKind;
  title: string;
  description?: string;
  x?: number;
  y?: number;
  polygon?: { x: number; y: number }[] | null;
  color?: string;
  icon?: string;
  tier?: ZoneTier | null;
  activity?: Priority | null;
  status?: MarkerStatus | null;
  clanSize?: number | null;
  photoUrl?: string | null;
  lootTags?: string[];
}

interface MarkerRow {
  id: string;
  server_id: string;
  kind: MarkerKind;
  title: string;
  description: string;
  x: number;
  y: number;
  polygon: { x: number; y: number }[] | null;
  color: string;
  icon: string;
  tier: ZoneTier | null;
  activity: Priority | null;
  status: MarkerStatus | null;
  clan_size: number | null;
  photo_url: string | null;
  loot_tags: string[];
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

interface HistoryRow {
  id: string;
  marker_id: string | null;
  server_id: string;
  action: 'create' | 'update' | 'delete';
  actor: string;
  snapshot: Partial<MapMarkerDto>;
  created_at: Date;
}

/** Метки карты: личные/командные, синхронизация и история изменений. */
export class MarkerService {
  async list(serverId: string): Promise<MapMarkerDto[]> {
    const { rows } = await query<MarkerRow>(
      'SELECT * FROM map_markers WHERE server_id = $1 ORDER BY updated_at DESC',
      [serverId],
    );
    return rows.map(mapMarker);
  }

  async listHistory(serverId: string, limit = 50): Promise<MarkerHistoryDto[]> {
    const { rows } = await query<HistoryRow>(
      'SELECT * FROM marker_history WHERE server_id = $1 ORDER BY created_at DESC LIMIT $2',
      [serverId, Math.min(200, Math.max(1, limit))],
    );
    return rows.map((r) => ({
      id: r.id,
      markerId: r.marker_id,
      serverId: r.server_id,
      action: r.action,
      actor: r.actor,
      snapshot: r.snapshot || {},
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async create(serverId: string, input: MarkerInput, actor: { id: string | null; username: string }): Promise<MapMarkerDto> {
    return withTransaction(async (client) => {
      const res = await client.query<MarkerRow>(
        `INSERT INTO map_markers
          (server_id, kind, title, description, x, y, polygon, color, icon, tier, activity, status, clan_size, photo_url, loot_tags, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         RETURNING *`,
        [
          serverId,
          input.kind,
          input.title.trim().slice(0, 200),
          (input.description || '').trim().slice(0, 2000),
          Number(input.x) || 0,
          Number(input.y) || 0,
          input.polygon ? JSON.stringify(input.polygon) : null,
          input.color || '#f97316',
          input.icon || 'pin',
          input.tier || null,
          input.activity || null,
          input.status || null,
          input.clanSize ?? null,
          input.photoUrl || null,
          input.lootTags || [],
          actor.id,
        ],
      );
      const marker = mapMarker(res.rows[0]);
      await client.query(
        `INSERT INTO marker_history (marker_id, server_id, action, actor, snapshot) VALUES ($1,$2,'create',$3,$4::jsonb)`,
        [marker.id, serverId, actor.username, JSON.stringify(marker)],
      );
      return marker;
    });
  }

  async update(serverId: string, id: string, patch: Partial<MarkerInput>, actor: { id: string | null; username: string }): Promise<MapMarkerDto | null> {
    return withTransaction(async (client) => {
      const curRes = await client.query<MarkerRow>('SELECT * FROM map_markers WHERE id = $1 AND server_id = $2', [id, serverId]);
      const cur = curRes.rows[0];
      if (!cur) return null;
      const next = {
        kind: patch.kind ?? cur.kind,
        title: patch.title !== undefined ? patch.title.trim().slice(0, 200) : cur.title,
        description: patch.description !== undefined ? patch.description.trim().slice(0, 2000) : cur.description,
        x: patch.x !== undefined ? Number(patch.x) || 0 : cur.x,
        y: patch.y !== undefined ? Number(patch.y) || 0 : cur.y,
        polygon: patch.polygon !== undefined ? patch.polygon : cur.polygon,
        color: patch.color ?? cur.color,
        icon: patch.icon ?? cur.icon,
        tier: patch.tier !== undefined ? patch.tier : cur.tier,
        activity: patch.activity !== undefined ? patch.activity : cur.activity,
        status: patch.status !== undefined ? patch.status : cur.status,
        clanSize: patch.clanSize !== undefined ? patch.clanSize : cur.clan_size,
        photoUrl: patch.photoUrl !== undefined ? patch.photoUrl : cur.photo_url,
        lootTags: patch.lootTags ?? cur.loot_tags,
      };
      const res = await client.query<MarkerRow>(
        `UPDATE map_markers SET
          kind=$2, title=$3, description=$4, x=$5, y=$6, polygon=$7::jsonb, color=$8, icon=$9,
          tier=$10, activity=$11, status=$12, clan_size=$13, photo_url=$14, loot_tags=$15, updated_at=now()
         WHERE id=$1 AND server_id=$16 RETURNING *`,
        [
          id,
          next.kind,
          next.title,
          next.description,
          next.x,
          next.y,
          next.polygon ? JSON.stringify(next.polygon) : null,
          next.color,
          next.icon,
          next.tier,
          next.activity,
          next.status,
          next.clanSize,
          next.photoUrl,
          next.lootTags,
          serverId,
        ],
      );
      const marker = mapMarker(res.rows[0]);
      await client.query(
        `INSERT INTO marker_history (marker_id, server_id, action, actor, snapshot) VALUES ($1,$2,'update',$3,$4::jsonb)`,
        [id, serverId, actor.username, JSON.stringify(marker)],
      );
      return marker;
    });
  }

  async remove(serverId: string, id: string, actor: { id: string | null; username: string }): Promise<boolean> {
    return withTransaction(async (client) => {
      const curRes = await client.query<MarkerRow>('SELECT * FROM map_markers WHERE id = $1 AND server_id = $2', [id, serverId]);
      const cur = curRes.rows[0];
      if (!cur) return false;
      const marker = mapMarker(cur);
      await client.query('DELETE FROM map_markers WHERE id = $1 AND server_id = $2', [id, serverId]);
      await client.query(
        `INSERT INTO marker_history (marker_id, server_id, action, actor, snapshot) VALUES ($1,$2,'delete',$3,$4::jsonb)`,
        [id, serverId, actor.username, JSON.stringify(marker)],
      );
      return true;
    });
  }
}
