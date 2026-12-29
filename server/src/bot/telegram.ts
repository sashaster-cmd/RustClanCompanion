import { Bot, InlineKeyboard } from 'grammy';
import { config } from '../config';
import { query } from '../db/pool';
import type { AlertDto } from '@shared/types';
import type { Notifier, AlertButtonGroup } from '../notify';
import type { TurretService } from '../modules/turrets/turret-service';

interface BotDeps {
  turrets: TurretService;
  onTurretAction?: (action: unknown) => void;
}

interface LinkedServerRow {
  server_id: string;
  name: string;
}

/** Telegram-бот клана: привязка чата, статус, алерты, кнопки турелей, таймеры. */
export class TelegramBotFactory {
  private bot: Bot | null = null;

  constructor(private deps: BotDeps) {}

  get apiBot(): Bot | null {
    return this.bot;
  }

  start(): Bot | null {
    if (!config.telegramBotToken) {
      console.log('[bot] TELEGRAM_BOT_TOKEN не задан — бот не запущен');
      return null;
    }
    if (this.bot) return this.bot;
    const bot = new Bot(config.telegramBotToken);
    this.bot = bot;
    this.register(bot);
    bot
      .start({
        onStart: (info) => console.log(`[bot] запущен: @${info.username}`),
      })
      .catch((error) => console.error('[bot] остановлен с ошибкой:', error instanceof Error ? error.message : error));
    return bot;
  }

  private register(bot: Bot): void {
    bot.command('start', async (ctx) => {
      await ctx.reply(
        [
          'Rust Clan Companion — бот клана.',
          '',
          'Команды:',
          '/link <код> — привязать этот чат к серверу (код из веб-интерфейса, раздел «Настройки»)',
          '/status — состояние серверов, тревоги и таймеры',
          '/alerts — последние тревоги',
          '/turrets — кнопки включения турелей',
          '/help — эта справка',
          '',
          'Работает только через официальный Rust+ протокол. Без читов и вмешательства в игру.',
        ].join('\n'),
      );
    });
    bot.command('help', async (ctx) => {
      await ctx.reply('/link <код> · /status · /alerts · /turrets');
    });

    bot.command('link', async (ctx) => {
      const code = (ctx.match || '').trim().toLowerCase();
      if (!code) {
        await ctx.reply('Укажи код сервера: /link <код>. Код виден в веб-интерфейсе в разделе «Настройки».');
        return;
      }
      const res = await query<{ id: string; name: string }>('SELECT id, name FROM servers WHERE lower(link_code) = $1 AND enabled = TRUE', [code]);
      const server = res.rows[0];
      if (!server) {
        await ctx.reply('Сервер с таким кодом не найден.');
        return;
      }
      await query(
        `INSERT INTO telegram_links (chat_id, server_id, title) VALUES ($1, $2, $3)
         ON CONFLICT (chat_id, server_id) DO UPDATE SET title = EXCLUDED.title`,
        [ctx.chat.id, server.id, ctx.chat.title || ctx.chat.username || ''],
      );
      await ctx.reply(`Чат привязан к серверу «${server.name}». Тревоги и таймеры придут сюда.`);
    });

    bot.command('status', async (ctx) => {
      const links = await linkedServers(ctx.chat.id);
      if (!links.length) {
        await ctx.reply('Чат не привязан к серверу. Используй /link <код>.');
        return;
      }
      const lines: string[] = [];
      for (const link of links) {
        const alerts = await query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM alerts WHERE server_id = $1 AND acknowledged = FALSE AND created_at > now() - interval '1 hour'",
          [link.server_id],
        );
        const timers = await query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM timers WHERE server_id = $1 AND status = 'pending'",
          [link.server_id],
        );
        lines.push(`• ${link.name}: тревог за час — ${alerts.rows[0]?.count || '0'}, активных таймеров — ${timers.rows[0]?.count || '0'}`);
      }
      await ctx.reply(`Серверы:\n${lines.join('\n')}`);
    });

    bot.command('alerts', async (ctx) => {
      const links = await linkedServers(ctx.chat.id);
      if (!links.length) {
        await ctx.reply('Чат не привязан к серверу. Используй /link <код>.');
        return;
      }
      const ids = links.map((l) => l.server_id);
      const res = await query<{ device_name: string; message: string; created_at: Date; server_name: string }>(
        `SELECT a.device_name, a.message, a.created_at, s.name AS server_name
         FROM alerts a JOIN servers s ON s.id = a.server_id
         WHERE a.server_id = ANY($1::uuid[]) ORDER BY a.created_at DESC LIMIT 7`,
        [ids],
      );
      if (!res.rows.length) {
        await ctx.reply('Тревог пока нет.');
        return;
      }
      const lines = res.rows.map(
        (r) => `${new Date(r.created_at).toLocaleString('ru-RU')} · ${r.server_name} · ${r.device_name}: ${r.message}`,
      );
      await ctx.reply(lines.join('\n'));
    });

    bot.command('turrets', async (ctx) => {
      const links = await linkedServers(ctx.chat.id);
      if (!links.length) {
        await ctx.reply('Чат не привязан к серверу. Используй /link <код>.');
        return;
      }
      const ids = links.map((l) => l.server_id);
      const res = await query<{ id: string; name: string; server_name: string }>(
        `SELECT g.id, g.name, s.name AS server_name FROM turret_groups g JOIN servers s ON s.id = g.server_id
         WHERE g.server_id = ANY($1::uuid[]) ORDER BY g.created_at ASC`,
        [ids],
      );
      if (!res.rows.length) {
        await ctx.reply('Группы турелей ещё не настроены в веб-интерфейсе.');
        return;
      }
      const kb = new InlineKeyboard();
      for (const g of res.rows.slice(0, 12)) {
        kb.text(`Включить: ${g.server_name} · ${g.name}`, `t:on:${g.id}`).row();
      }
      await ctx.reply('Турели (только официальный Smart Switch через Rust+):', { reply_markup: kb });
    });

    bot.callbackQuery(/^t:on:(.+)$/, async (ctx) => {
      const groupId = ctx.match?.[1] || '';
      const actor = `Telegram:${ctx.from?.username || ctx.from?.id || 'unknown'}`;
      try {
        const g = await query<{ server_id: string; name: string }>('SELECT server_id, name FROM turret_groups WHERE id = $1', [groupId]);
        const group = g.rows[0];
        if (!group) {
          await ctx.answerCallbackQuery({ text: 'Группа не найдена.' });
          return;
        }
        await ctx.answerCallbackQuery({ text: 'Отправляю команду турелям…' });
        const result = await this.deps.turrets.trigger(group.server_id, groupId, actor, 'on');
        this.deps.onTurretAction?.(result.action);
        await ctx.reply(result.ok ? `✅ ${result.message}` : `⚠️ ${result.message}`);
      } catch (error) {
        await ctx.reply(`⚠️ Ошибка: ${error instanceof Error ? error.message : String(error)}`);
      }
    });

    bot.catch((error) => {
      console.error('[bot] ошибка:', error.error instanceof Error ? error.error.message : error.error);
    });
  }
}

async function linkedServers(chatId: number): Promise<LinkedServerRow[]> {
  const res = await query<LinkedServerRow>(
    `SELECT l.server_id, s.name FROM telegram_links l JOIN servers s ON s.id = l.server_id
     WHERE l.chat_id = $1 AND s.enabled = TRUE ORDER BY s.created_at ASC`,
    [chatId],
  );
  return res.rows;
}

/** Уведомления в Telegram через Bot API (работает и из API-процесса, и из воркера). */
export class TelegramNotifier implements Notifier {
  constructor(private bot: Bot) {}

  private async chatsForServer(serverId: string): Promise<string[]> {
    const res = await query<{ chat_id: string }>('SELECT chat_id FROM telegram_links WHERE server_id = $1', [serverId]);
    return res.rows.map((r) => String(r.chat_id));
  }

  async notifyAlert(alert: AlertDto, groups: AlertButtonGroup[]): Promise<void> {
    const chats = await this.chatsForServer(alert.serverId);
    if (!chats.length) return;
    const server = await query<{ name: string }>('SELECT name FROM servers WHERE id = $1', [alert.serverId]);
    const time = new Date(alert.createdAt).toLocaleString('ru-RU');
    const text = [
      '🚨 ТРЕВОГА — сработал Smart Alarm',
      `Сервер: ${server.rows[0]?.name || alert.serverId}`,
      `Устройство: ${alert.deviceName} (entity ${alert.entityId})`,
      `Время: ${time}`,
      alert.message,
    ].join('\n');
    const kb = new InlineKeyboard();
    for (const g of groups.slice(0, 5)) kb.text(`Включить турели: ${g.name}`, `t:on:${g.id}`).row();
    for (const chatId of chats) {
      try {
        await this.bot.api.sendMessage(chatId, text, {
          reply_markup: groups.length ? { inline_keyboard: kb.inline_keyboard } : undefined,
        });
      } catch (error) {
        console.warn('[bot] не удалось отправить алерт в чат', chatId, error instanceof Error ? error.message : error);
      }
    }
  }

}
