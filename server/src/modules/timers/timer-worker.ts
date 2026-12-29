import type { TimerDto } from '@shared/types';
import { query } from '../../db/pool';
import { mapTimer } from './timer-service';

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

export interface TimerJobNotifier {
  send(chatId: string, text: string): Promise<void>;
}

/**
 * Обработка задачи BullMQ по таймеру.
 * remind — за N минут до готовности, ready — в момент готовности.
 */
export async function processTimerJob(
  job: { name: string; data: { timerId?: string } },
  notifier: TimerJobNotifier | null,
): Promise<{ handled: boolean; timer?: TimerDto; reason?: string }> {
  const timerId = job.data?.timerId;
  if (!timerId) return { handled: false, reason: 'no timerId' };
  const res = await query<TimerRow>('SELECT * FROM timers WHERE id = $1', [timerId]);
  const row = res.rows[0];
  if (!row) return { handled: false, reason: 'not found' };
  if (row.status !== 'pending') return { handled: false, reason: `status=${row.status}` };
  const timer = mapTimer(row);

  if (job.name === 'remind') {
    if (row.notified_at) return { handled: false, reason: 'already notified' };
    await notifyChats(row, notifier, `⏰ Таймер «${timer.title}» будет готов через ${timer.remindBeforeMin} мин (в ${formatTime(timer.readyAt)}).`);
    await query('UPDATE timers SET notified_at = now() WHERE id = $1', [timerId]);
    return { handled: true, timer };
  }

  if (job.name === 'ready') {
    const updated = await query<TimerRow>(`UPDATE timers SET status = 'done', notified_at = COALESCE(notified_at, now()) WHERE id = $1 AND status = 'pending' RETURNING *`, [timerId]);
    if (!updated.rows[0]) return { handled: false, reason: 'race' };
    await notifyChats(row, notifier, `✅ Таймер «${timer.title}» готов! Можно забирать.`);
    return { handled: true, timer: mapTimer(updated.rows[0]) };
  }
  return { handled: false, reason: `unknown job ${job.name}` };
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

async function notifyChats(row: TimerRow, notifier: TimerJobNotifier | null, text: string): Promise<void> {
  if (!notifier) return;
  let chatIds: string[] = [];
  if (row.chat_id) chatIds = [String(row.chat_id)];
  else {
    const links = await query<{ chat_id: string }>('SELECT chat_id FROM telegram_links WHERE server_id = $1', [row.server_id]);
    chatIds = links.rows.map((r) => String(r.chat_id));
  }
  for (const chatId of chatIds) {
    try {
      await notifier.send(chatId, text);
    } catch (error) {
      console.warn('[timers] не удалось отправить уведомление в чат', chatId, error instanceof Error ? error.message : error);
    }
  }
}
