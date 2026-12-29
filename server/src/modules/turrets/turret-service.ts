import { query } from '../../db/pool';
import type { TurretActionDto, TurretGroupDto } from '@shared/types';
import type { RustPlusSession } from '../../rustplus/session';

interface GroupRow {
  id: string;
  server_id: string;
  name: string;
  switch_entity_ids: string[];
  created_at: Date;
}

interface ActionRow {
  id: string;
  server_id: string;
  group_id: string | null;
  group_name?: string;
  actor: string;
  action: 'on' | 'off';
  status: 'ok' | 'error' | 'timeout';
  detail: string;
  created_at: Date;
}

export function mapGroup(row: GroupRow): TurretGroupDto {
  return {
    id: row.id,
    serverId: row.server_id,
    name: row.name,
    switchEntityIds: (row.switch_entity_ids || []).map((x) => Number(x)),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function mapAction(row: ActionRow): TurretActionDto {
  return {
    id: row.id,
    serverId: row.server_id,
    groupId: row.group_id || '',
    groupName: row.group_name || '',
    actor: row.actor,
    action: row.action,
    status: row.status,
    detail: row.detail,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export interface TurretTriggerResult {
  ok: boolean;
  action: TurretActionDto;
  message: string;
}

/**
 * Модуль 1: управление турелями через Smart Switch (официальный setEntityValue).
 * Каждое нажатие пишется в лог: кто, когда, что нажал и что ответил сервер.
 */
export class TurretService {
  constructor(private getSession: (serverId: string) => RustPlusSession | null) {}

  async listGroups(serverId: string): Promise<TurretGroupDto[]> {
    const { rows } = await query<GroupRow>('SELECT * FROM turret_groups WHERE server_id = $1 ORDER BY created_at ASC', [serverId]);
    return rows.map(mapGroup);
  }

  async createGroup(serverId: string, name: string, switchEntityIds: number[]): Promise<TurretGroupDto> {
    const { rows } = await query<GroupRow>(
      `INSERT INTO turret_groups (server_id, name, switch_entity_ids)
       VALUES ($1, $2, $3::bigint[])
       RETURNING *`,
      [serverId, name, switchEntityIds.map((id) => String(id))],
    );
    return mapGroup(rows[0]);
  }

  async updateGroup(serverId: string, groupId: string, patch: { name?: string; switchEntityIds?: number[] }): Promise<TurretGroupDto | null> {
    const current = await query<GroupRow>('SELECT * FROM turret_groups WHERE id = $1 AND server_id = $2', [groupId, serverId]);
    if (!current.rows[0]) return null;
    const name = patch.name ?? current.rows[0].name;
    const ids = patch.switchEntityIds ?? current.rows[0].switch_entity_ids.map((x) => Number(x));
    const { rows } = await query<GroupRow>(
      `UPDATE turret_groups SET name = $1, switch_entity_ids = $2::bigint[]
       WHERE id = $3 AND server_id = $4 RETURNING *`,
      [name, ids.map((id) => String(id)), groupId, serverId],
    );
    return rows[0] ? mapGroup(rows[0]) : null;
  }

  async deleteGroup(serverId: string, groupId: string): Promise<boolean> {
    const res = await query('DELETE FROM turret_groups WHERE id = $1 AND server_id = $2', [groupId, serverId]);
    return (res.rowCount ?? 0) > 0;
  }

  async trigger(serverId: string, groupId: string, actor: string, action: 'on' | 'off' = 'on'): Promise<TurretTriggerResult> {
    const groupRes = await query<GroupRow>('SELECT * FROM turret_groups WHERE id = $1 AND server_id = $2', [groupId, serverId]);
    const group = groupRes.rows[0];
    if (!group) {
      const error = new Error('Группа турелей не найдена.') as Error & { code?: string };
      error.code = 'NOT_FOUND';
      throw error;
    }
    const switchIds = (group.switch_entity_ids || []).map((x) => Number(x)).filter((x) => x > 0);
    const session = this.getSession(serverId);
    let status: 'ok' | 'error' | 'timeout' = 'ok';
    let detail = '';
    const failed: string[] = [];
    let succeeded = 0;
    let failure: 'timeout' | 'error' = 'error';

    if (!switchIds.length) {
      status = 'error';
      detail = 'В группе нет Smart Switch. Добавь их в настройках.';
    } else if (!session || !session.isConnected) {
      status = 'error';
      detail = 'Нет соединения с Rust+ сервером.';
    } else {
      for (const entityId of switchIds) {
        try {
          await session.setEntityValue(entityId, action === 'on');
          succeeded += 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failed.push(`${entityId}: ${message}`);
          if (error instanceof Error && (error.name === 'CommandTimeoutError' || /не ответила за/.test(message))) {
            failure = 'timeout';
          }
        }
      }
      if (failed.length) {
        status = failure;
        detail = `Сработало ${succeeded} из ${switchIds.length}. Ошибки: ${failed.join('; ')}`;
      } else {
        detail = `Сработало переключателей: ${succeeded} из ${switchIds.length}.`;
      }
    }

    const inserted = await query<ActionRow>(
      `INSERT INTO turret_actions (server_id, group_id, actor, action, status, detail)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [serverId, group.id, actor, action, status, detail],
    );
    const row = { ...inserted.rows[0], group_name: group.name };
    const dto = mapAction(row);
    const ok = status === 'ok';
    const done = action === 'on' ? 'включены' : 'выключены';
    const failVerb = action === 'on' ? 'включить' : 'выключить';
    return {
      ok,
      action: dto,
      message: ok
        ? `Турели «${group.name}» ${done} (${actor}).`
        : `Не удалось ${failVerb} турели «${group.name}»: ${detail}`,
    };
  }

  async listActions(serverId: string, limit = 50): Promise<TurretActionDto[]> {
    const { rows } = await query<ActionRow>(
      `SELECT a.*, g.name AS group_name
       FROM turret_actions a LEFT JOIN turret_groups g ON g.id = a.group_id
       WHERE a.server_id = $1 ORDER BY a.created_at DESC LIMIT $2`,
      [serverId, Math.min(300, Math.max(1, limit))],
    );
    return rows.map(mapAction);
  }
}
