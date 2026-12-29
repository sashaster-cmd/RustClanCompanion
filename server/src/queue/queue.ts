import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';

export const TIMER_QUEUE = 'rust-timers';

let connection: IORedis | null = null;
let timerQueue: Queue | null = null;

export function getRedisConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(config.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: false,
    });
    connection.on('error', (error) => {
      console.warn('[redis]', error.message);
    });
  }
  return connection;
}

export function getTimerQueue(): Queue {
  if (!timerQueue) {
    timerQueue = new Queue(TIMER_QUEUE, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        removeOnComplete: 200,
        removeOnFail: 200,
      },
    });
  }
  return timerQueue;
}

/** Закрывает соединения (используется при остановке процесса и в тестах). */
export async function closeQueues(): Promise<void> {
  if (timerQueue) {
    await timerQueue.close().catch(() => undefined);
    timerQueue = null;
  }
  if (connection) {
    connection.disconnect();
    connection = null;
  }
}
