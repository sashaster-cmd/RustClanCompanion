import { describe, expect, it } from 'vitest';
import { CommandQueue, CommandQueueFullError, CommandTimeoutError } from '../src/rustplus/command-queue';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('CommandQueue', () => {
  it('выполняет команды строго по очереди', async () => {
    const queue = new CommandQueue({ minIntervalMs: 0, timeoutMs: 500 });
    const order: number[] = [];
    const first = queue.enqueue('a', async () => {
      await sleep(20);
      order.push(1);
      return 'a';
    });
    const second = queue.enqueue('b', async () => {
      order.push(2);
      return 'b';
    });
    expect(await Promise.all([first, second])).toEqual(['a', 'b']);
    expect(order).toEqual([1, 2]);
  });

  it('держит минимальный интервал между командами (защита от rate-limit)', async () => {
    const queue = new CommandQueue({ minIntervalMs: 40, timeoutMs: 500 });
    const starts: number[] = [];
    const run = () =>
      queue.enqueue('tick', async () => {
        starts.push(Date.now());
        return true;
      });
    await Promise.all([run(), run(), run()]);
    expect(starts.length).toBe(3);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(30);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(30);
  });

  it('отклоняет команду по таймауту и продолжает работать', async () => {
    const queue = new CommandQueue({ minIntervalMs: 0, timeoutMs: 30 });
    await expect(queue.enqueue('hang', () => new Promise(() => undefined))).rejects.toBeInstanceOf(CommandTimeoutError);
    await expect(queue.enqueue('ok', async () => 42)).resolves.toBe(42);
  });

  it('ограничивает длину очереди', async () => {
    const queue = new CommandQueue({ minIntervalMs: 0, timeoutMs: 500, maxQueue: 1 });
    const slow = queue.enqueue('slow', () => sleep(30));
    await expect(queue.enqueue('overflow', async () => 1)).rejects.toBeInstanceOf(CommandQueueFullError);
    await slow;
    await expect(queue.enqueue('next', async () => 2)).resolves.toBe(2);
  });

  it('после close новые команды отклоняются, а reopen возвращает работу', async () => {
    const queue = new CommandQueue({ minIntervalMs: 0, timeoutMs: 100 });
    queue.close();
    await expect(queue.enqueue('x', async () => 1)).rejects.toThrow(/закрыто/i);
    queue.reopen();
    await expect(queue.enqueue('y', async () => 2)).resolves.toBe(2);
  });
});
