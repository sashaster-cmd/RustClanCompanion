export interface CommandQueueOptions {
  /** Минимальный интервал между командами в одном Rust+-соединении. */
  minIntervalMs?: number;
  /** Таймаут одной команды. */
  timeoutMs?: number;
  /** Максимальная длина очереди: защита от переполнения и rate-limit. */
  maxQueue?: number;
}

export class CommandQueueFullError extends Error {
  constructor(maxQueue: number) {
    super(`Очередь команд переполнена (${maxQueue}). Попробуй позже.`);
    this.name = 'CommandQueueFullError';
  }
}

export class CommandTimeoutError extends Error {
  constructor(label: string, timeoutMs: number) {
    super(`Команда «${label}» не ответила за ${timeoutMs} мс.`);
    this.name = 'CommandTimeoutError';
  }
}

export class CommandQueueClosedError extends Error {
  constructor() {
    super('Соединение закрыто, команда отменена.');
    this.name = 'CommandQueueClosedError';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Последовательная очередь команд с минимальным интервалом и таймаутом.
 * Один экземпляр на одно Rust+-соединение (сервер/аккаунт).
 */
export class CommandQueue {
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;
  private lastStartAt = 0;
  private closed = false;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly maxQueue: number;

  constructor(options: CommandQueueOptions = {}) {
    this.minIntervalMs = options.minIntervalMs ?? 350;
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.maxQueue = options.maxQueue ?? 50;
  }

  get length(): number {
    return this.pending;
  }

  enqueue<T>(label: string, task: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new CommandQueueClosedError());
    if (this.pending >= this.maxQueue) return Promise.reject(new CommandQueueFullError(this.maxQueue));
    this.pending += 1;
    return new Promise<T>((resolve, reject) => {
      this.chain = this.chain.then(async () => {
        try {
          if (this.closed) throw new CommandQueueClosedError();
          const wait = Math.max(0, this.lastStartAt + this.minIntervalMs - Date.now());
          if (wait > 0) await sleep(wait);
          if (this.closed) throw new CommandQueueClosedError();
          this.lastStartAt = Date.now();
          const result = await this.withTimeout(label, task());
          resolve(result);
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        } finally {
          this.pending -= 1;
        }
      });
    });
  }

  private withTimeout<T>(label: string, promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new CommandTimeoutError(label, this.timeoutMs)), this.timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  /** Закрывает очередь: новые команды отклоняются, текущая цепочка дорабатывает. */
  close(): void {
    this.closed = true;
  }

  reopen(): void {
    this.closed = false;
  }
}
