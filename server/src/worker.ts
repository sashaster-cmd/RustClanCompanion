import { Worker } from 'bullmq';
import { Bot } from 'grammy';
import { config } from './config';
import { getRedisConnection, TIMER_QUEUE, closeQueues } from './queue/queue';
import { processTimerJob } from './modules/timers/timer-worker';
import { closePool } from './db/pool';

async function main(): Promise<void> {
  const bot = config.telegramBotToken ? new Bot(config.telegramBotToken) : null;
  const notifier = bot
    ? {
        send: async (chatId: string, text: string) => {
          await bot.api.sendMessage(Number(chatId), text);
        },
      }
    : null;

  const worker = new Worker(
    TIMER_QUEUE,
    async (job) => {
      const result = await processTimerJob({ name: job.name, data: job.data as { timerId?: string } }, notifier);
      if (result.handled) {
        console.log(`[worker] ${job.name} · таймер ${result.timer?.id}: «${result.timer?.title}»`);
      }
    },
    {
      connection: getRedisConnection(),
      concurrency: config.timerWorkerConcurrency,
    },
  );
  worker.on('failed', (job, error) => {
    console.error(`[worker] задача ${job?.name || '?'} упала:`, error.message);
  });
  worker.on('ready', () => console.log('[worker] слушаю очередь таймеров'));

  const shutdown = async () => {
    await worker.close().catch(() => undefined);
    await closeQueues();
    await closePool();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((error) => {
  console.error('[worker] ошибка запуска:', error);
  process.exit(1);
});
