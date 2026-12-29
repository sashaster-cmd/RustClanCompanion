import { describe, expect, it } from 'vitest';
import { RustPlusSession } from '../src/rustplus/session';
import type {
  EntityChangedPayload,
  RustServerCredentials,
  RustTransport,
  RustTransportEvents,
} from '../src/rustplus/types';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class FakeTransport implements RustTransport {
  handlers: Partial<{ [K in keyof RustTransportEvents]: RustTransportEvents[K][] }> = {};
  connected = false;
  connectedCalls = 0;
  disconnectCalls = 0;
  entityCalls: number[] = [];
  setCalls: { id: number; value: boolean }[] = [];
  failNextSet = false;

  on<K extends keyof RustTransportEvents>(event: K, handler: RustTransportEvents[K]): void {
    const list = (this.handlers[event] || []) as RustTransportEvents[K][];
    list.push(handler);
    (this.handlers as Record<string, unknown[]>)[event] = list;
  }

  emit<K extends keyof RustTransportEvents>(event: K, ...args: Parameters<RustTransportEvents[K]>): void {
    for (const fn of ((this.handlers[event] || []) as ((...a: Parameters<RustTransportEvents[K]>) => void)[])) fn(...args);
  }

  connect(): void {
    this.connectedCalls += 1;
  }

  disconnect(): void {
    this.disconnectCalls += 1;
  }

  getInfo() {
    return Promise.resolve({ name: 'Test', players: 1, maxPlayers: 100 });
  }
  getMap() {
    return Promise.resolve({ width: 100, height: 100, oceanMargin: 10, monuments: [] });
  }
  getTeamInfo() {
    return Promise.resolve({ members: [] });
  }
  getMapMarkers() {
    return Promise.resolve({ markers: [] });
  }
  getEntityInfo(entityId: number) {
    this.entityCalls.push(entityId);
    return Promise.resolve({ type: 1, payload: { value: false } });
  }
  setEntityValue(entityId: number, value: boolean) {
    this.setCalls.push({ id: entityId, value });
    if (this.failNextSet) return Promise.reject(new Error('server error'));
    return Promise.resolve({ type: 1, payload: { value } });
  }
  getTime() {
    return Promise.resolve({ dayLengthSeconds: 3600, time: 100 });
  }
  sendTeamMessage() {
    return Promise.resolve({});
  }
}

const creds: RustServerCredentials = { id: 's1', name: 'Test', host: '127.0.0.1', port: 28082, playerId: '7656119', playerToken: 'token' };

function makeSession(transport: FakeTransport, extra: Record<string, unknown> = {}) {
  return new RustPlusSession(creds, {
    factory: () => transport,
    minIntervalMs: 0,
    timeoutMs: 200,
    backoffBaseMs: 5,
    backoffMaxMs: 20,
    ...extra,
  });
}

describe('RustPlusSession', () => {
  it('подключается, отдаёт статус connected и пересылает entityChanged', async () => {
    const transport = new FakeTransport();
    const session = makeSession(transport);
    const changed: EntityChangedPayload[] = [];
    session.on('entityChanged', (c) => changed.push(c));
    session.start();
    expect(session.status.state).toBe('connecting');
    transport.emit('connected');
    await sleep(5);
    expect(session.status.state).toBe('connected');
    expect(session.isConnected).toBe(true);
    transport.emit('entityChanged', { entityId: 55, payload: { value: true } });
    expect(changed).toEqual([{ entityId: 55, payload: { value: true } }]);
    session.stop();
    expect(transport.disconnectCalls).toBeGreaterThan(0);
  });

  it('подписывается на сущности и переподписывается после реконнекта', async () => {
    const transport = new FakeTransport();
    const session = makeSession(transport);
    session.start();
    transport.emit('connected');
    await sleep(5);
    session.subscribeEntity(101);
    await sleep(5);
    expect(transport.entityCalls).toContain(101);
    transport.entityCalls = [];
    // Обрыв связи
    transport.emit('disconnected');
    expect(session.status.state).toBe('error');
    await sleep(20);
    // Должен был создаться новый транспорт, но фабрика вернула тот же объект
    expect(transport.connectedCalls).toBeGreaterThanOrEqual(2);
    transport.emit('connected');
    await sleep(10);
    expect(transport.entityCalls).toContain(101);
    session.stop();
  });

  it('очередь команд: setEntityValue и ошибки сервера', async () => {
    const transport = new FakeTransport();
    const session = makeSession(transport);
    session.start();
    await expect(session.setEntityValue(1, true)).rejects.toThrow(/Нет соединения/);
    transport.emit('connected');
    await sleep(5);
    await session.setEntityValue(1, true);
    await session.setEntityValue(2, false);
    expect(transport.setCalls).toEqual([
      { id: 1, value: true },
      { id: 2, value: false },
    ]);
    transport.failNextSet = true;
    await expect(session.setEntityValue(3, true)).rejects.toThrow('server error');
    session.stop();
  });

  it('stop отключает авто-реконнект', async () => {
    const transport = new FakeTransport();
    const session = makeSession(transport);
    session.start();
    transport.emit('connected');
    await sleep(5);
    session.stop();
    const calls = transport.connectedCalls;
    transport.emit('disconnected');
    await sleep(30);
    expect(transport.connectedCalls).toBe(calls);
    expect(session.status.state).toBe('disconnected');
  });
});
