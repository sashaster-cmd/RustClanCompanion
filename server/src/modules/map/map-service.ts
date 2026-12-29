import { query } from '../../db/pool';
import type { MapDto, MapPoint, MarkerKind, MarkerStatus, MonumentDto, Priority, TeamMemberDto, ZoneTier, MapMarkerDto } from '@shared/types';
import type { MapRaw, TeamMember } from '../../rustplus/types';

interface MapCacheRow {
  server_id: string;
  width: number;
  height: number;
  ocean_margin: number;
  image: string;
  background: string;
  monuments: { token: string; x: number; y: number }[];
  updated_at: Date;
}

interface TagRow {
  token: string;
  name: string | null;
  priority: Priority;
  activity: Priority;
  loot: boolean;
  recycler: boolean;
  risk: Priority;
  note: string;
}

interface MarkerRow {
  id: string;
  server_id: string;
  kind: MarkerKind;
  title: string;
  description: string;
  x: number;
  y: number;
  polygon: MapPoint[] | null;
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

export function mapMarker(row: MarkerRow): MapMarkerDto {
  return {
    id: row.id,
    serverId: row.server_id,
    kind: row.kind,
    title: row.title,
    description: row.description,
    x: Number(row.x),
    y: Number(row.y),
    polygon: row.polygon || null,
    color: row.color,
    icon: row.icon,
    tier: row.tier,
    activity: row.activity,
    status: row.status,
    clanSize: row.clan_size,
    photoUrl: row.photo_url,
    lootTags: row.loot_tags || [],
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

function colorToHex(color?: number): string {
  if (typeof color !== 'number') return '#a3e635';
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** Карта сервера, монументы с тегами и позиции тиммейтов. */
export class MapService {
  private team = new Map<string, TeamMemberDto[]>();

  async saveMap(serverId: string, raw: MapRaw): Promise<void> {
    let image = '';
    if (typeof raw.jpgImage === 'string') image = raw.jpgImage;
    else if (raw.jpgImage && (raw.jpgImage as Uint8Array).length) {
      image = `data:image/jpeg;base64,${Buffer.from(raw.jpgImage as Uint8Array).toString('base64')}`;
    }
    const monuments = (raw.monuments || []).map((m) => ({ token: String(m.token || ''), x: Number(m.x) || 0, y: Number(m.y) || 0 }));
    await query(
      `INSERT INTO map_cache (server_id, width, height, ocean_margin, image, background, monuments, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, now())
       ON CONFLICT (server_id) DO UPDATE SET
         width = EXCLUDED.width, height = EXCLUDED.height, ocean_margin = EXCLUDED.ocean_margin,
         image = EXCLUDED.image, background = EXCLUDED.background, monuments = EXCLUDED.monuments,
         updated_at = now()`,
      [serverId, Number(raw.width) || 0, Number(raw.height) || 0, Number(raw.oceanMargin) || 0, image, raw.background || '', JSON.stringify(monuments)],
    );
  }

  async getMap(serverId: string): Promise<MapDto> {
    const cacheRes = await query<MapCacheRow>('SELECT * FROM map_cache WHERE server_id = $1', [serverId]);
    const cache = cacheRes.rows[0];
    const tagsRes = await query<TagRow>('SELECT * FROM monument_tags WHERE server_id = $1', [serverId]);
    const tags = new Map(tagsRes.rows.map((t) => [t.token, t]));
    const monuments: MonumentDto[] = [];
    if (cache) {
      for (const m of cache.monuments || []) {
        const tag = tags.get(m.token);
        monuments.push({
          token: m.token,
          name: tag?.name || m.token,
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
          priority: tag?.priority || 'medium',
          activity: tag?.activity || 'medium',
          loot: tag?.loot ?? false,
          recycler: tag?.recycler ?? false,
          risk: tag?.risk || 'low',
          note: tag?.note || '',
          custom: Boolean(tag),
        });
      }
    }
    return {
      serverId,
      width: cache?.width || 4000,
      height: cache?.height || 4000,
      oceanMargin: cache?.ocean_margin || 500,
      image: cache?.image || '',
      background: cache?.background || '',
      monuments,
      fetchedAt: cache ? new Date(cache.updated_at).toISOString() : null,
    };
  }

  async updateMonumentTag(
    serverId: string,
    token: string,
    patch: Partial<Pick<TagRow, 'name' | 'priority' | 'activity' | 'loot' | 'recycler' | 'risk' | 'note'>>,
    userId: string | null,
  ): Promise<void> {
    const currentRes = await query<TagRow>('SELECT * FROM monument_tags WHERE server_id = $1 AND token = $2', [serverId, token]);
    const cur = currentRes.rows[0];
    const next = {
      name: patch.name ?? cur?.name ?? token,
      priority: patch.priority ?? cur?.priority ?? 'medium',
      activity: patch.activity ?? cur?.activity ?? 'medium',
      loot: patch.loot ?? cur?.loot ?? false,
      recycler: patch.recycler ?? cur?.recycler ?? false,
      risk: patch.risk ?? cur?.risk ?? 'low',
      note: patch.note ?? cur?.note ?? '',
    };
    await query(
      `INSERT INTO monument_tags (server_id, token, name, priority, activity, loot, recycler, risk, note, updated_by, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
       ON CONFLICT (server_id, token) DO UPDATE SET
         name = EXCLUDED.name, priority = EXCLUDED.priority, activity = EXCLUDED.activity,
         loot = EXCLUDED.loot, recycler = EXCLUDED.recycler, risk = EXCLUDED.risk, note = EXCLUDED.note,
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [serverId, token, next.name, next.priority, next.activity, next.loot, next.recycler, next.risk, next.note, userId],
    );
  }

  /** Позиции тиммейтов: храним последние в памяти и отдаём на фронт. */
  setTeam(serverId: string, members: TeamMember[]): TeamMemberDto[] {
    const dto: TeamMemberDto[] = members.map((m) => ({
      steamId: m.steamId,
      name: m.name || m.steamId,
      x: Number(m.x) || 0,
      y: Number(m.y) || 0,
      online: Boolean(m.isOnline),
      alive: Boolean(m.isAlive),
      color: colorToHex(m.color),
      updatedAt: Date.now(),
    }));
    this.team.set(serverId, dto);
    return dto;
  }

  getTeam(serverId: string): TeamMemberDto[] {
    return this.team.get(serverId) || [];
  }
}
