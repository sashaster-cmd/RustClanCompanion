import { query } from '../../db/pool';
import type { TimerDto } from '@shared/types';
import { getTimerQueue } from '../../queue/queue';

interface TimerRow {
  id: string;
  server_id: string;
  kind: 'furnace' | 'mixer';
  title: string;
  payload: Record<string, unknown>;
  ready_at: Date;
  remind_before_min: number;
  chat_id: string | null;
  status: 'pending' | 'done' | 'cancelled';
  created_by: string | null;
  created_at: Date;
  notified_at: Date | null;
}

export function mapTimer(row: TimerRow): TimerDto {
  return {
    id: row.id,
    serverId: row.server_id,
    kind: row.kind,
    title: row.title,
    payload: row.payload || {},
    readyAt: new Date(row.ready_at).toISOString(),
    remindBeforeMin: row.remind_before_min,
    status: row.status,
    createdBy: row.created_by,
    createdAt: new Date(row.created_at).toISOString(),
    notifiedAt: row.notified_at ? new Date(row.notified_at).toISOString() : null,
  };
}

export interface CreateTimerInput {
  serverId: string;
  kind: 'furnace' | 'mixer';
  title: string;
  payload?: Record<string, unknown>;
  readyAt: Date;
  remindBeforeMin?: number;
  chatId?: string | null;
  createdBy?: string | null;
}

const SCHEDULE_TIMEOUT_MS = 1500;

/** Таймеры печей/миксеров: хранение в PostgreSQL, напоминания через BullMQ + Redis. */
export class TimerService {
  async create(input: CreateTimerInput): Promise<TimerDto> {
    const remindBeforeMin = Math.max(0, Math.min(240, Math.round(input.remindBeforeMin ?? 5)));
    const { rows } = await query<TimerRow>(
      `INSERT INTO timers (server_id, kind, title, payload, ready_at, remind_before_min, chat_id, created_by)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8) RETURNING *`,
      [
        input.serverId,
        input.kind,
        input.title.trim().slice(0, 200),
        JSON.stringify(input.payload || {}),
        input.readyAt,
        remindBeforeMin,
        input.chatId || null,
        input.createdBy || null,
      ],
    );
    const timer = mapTimer(rows[0]);
    await this.schedule(timer);
    return timer;
  }

  private async schedule(timer: TimerDto): Promise<void> {
    const readyAt = new Date(timer.readyAt).getTime();
    const now = Date.now();
    const remindAt = readyAt - timer.remindBeforeMin * 60 * 1000;
    try {
      const queue = getTimerQueue();
      const jobs: Promise<unknown>[] = [];
      if (remindAt > now && timer.remindBeforeMin > 0) {
        jobs.push(
          queue.add(
            'remind',
            { timerId: timer.id },
            { delay: remindAt - now, jobId: `remind-${timer.id}` },
          ),
        );
      }
      jobs.push(
        queue.add('ready', { timerId: timer.id }, { delay: Math.max(0, readyAt - now), jobId: `ready-${timer.id}` }),
      );
      await Promise.race([
        Promise.all(jobs),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Redis не ответил вовремя')), SCHEDULE_TIMEOUT_MS)),
      ]);
    } catch (error) {
      console.warn('[timers] не удалось поставить задачу в очередь:', error instanceof Error ? error.message : error);
    }
  }

  async list(serverId: string, status?: string): Promise<TimerDto[]> {
    const params: unknown[] = [serverId];
    let where = 'server_id = $1';
    if (status && ['pending', 'done', 'cancelled'].includes(status)) {
      params.push(status);
      where += ' AND status = $2';
    }
    const { rows } = await query<TimerRow>(`SELECT * FROM timers WHERE ${where} ORDER BY ready_at ASC LIMIT 200`, params);
    return rows.map(mapTimer);
  }

  async cancel(serverId: string, timerId: string): Promise<TimerDto | null> {
    const { rows } = await query<TimerRow>(
      `UPDATE timers SET status = 'cancelled' WHERE id = $1 AND server_id = $2 AND status = 'pending' RETURNING *`,
      [timerId, serverId],
    );
    if (!rows[0]) return null;
    try {
      const queue = getTimerQueue();
      const remind = await queue.getJob(`remind-${timerId}`);
      if (remind) await remind.remove().catch(() => undefined);
      const ready = await queue.getJob(`ready-${timerId}`);
      if (ready) await ready.remove().catch(() => undefined);
    } catch (error) {
      console.warn('[timers] не удалось снять задачу из очереди:', error instanceof Error ? error.message : error);
    }
    return mapTimer(rows[0]);
  }
}
