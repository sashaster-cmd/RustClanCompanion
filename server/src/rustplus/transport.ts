import RustPlus from '@liamcottle/rustplus.js';
import type { EntityChangedPayload, RustServerCredentials, RustTransport, TeamMember } from './types';

/**
 * Реальный транспорт поверх @liamcottle/rustplus.js.
 * Работает только через официальный Rust+ WebSocket-протокол.
 */
export class RustPlusTransport implements RustTransport {
  private client: RustPlus;
  private useProxy: boolean;

  constructor(creds: RustServerCredentials, useProxy = true) {
    this.useProxy = useProxy;
    this.client = new RustPlus(creds.host, String(creds.port), creds.playerId, creds.playerToken, useProxy);
  }

  on(event: string, handler: (...args: any[]) => void): void {
    if (event === 'entityChanged') {
      this.client.on('message', (message: any) => {
        const changed = message?.broadcast?.entityChanged;
        if (changed) handler(this.mapEntityChanged(changed));
      });
      return;
    }
    this.client.on(event, handler);
  }

  connect(): void {
    this.client.connect();
  }

  disconnect(): void {
    try {
      if (typeof (this.client as unknown as { disconnect?: () => void }).disconnect === 'function') {
        (this.client as unknown as { disconnect: () => void }).disconnect();
      }
    } catch {
      // ignore
    }
  }

  private request<T>(label: string, invoke: (cb: (message: any) => void) => void, pick: (message: any) => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      try {
        invoke((message: any) => {
          const err = message?.response?.error || message?.error;
          if (err) {
            reject(new Error(`${label}: ${typeof err === 'string' ? err : err.message || JSON.stringify(err)}`));
            return;
          }
          try {
            resolve(pick(message));
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        });
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  getMap() {
    return this.request('getMap', (cb) => this.client.getMap(cb), (m) => m?.response?.map ?? {});
  }

  async getTeamInfo() {
    const raw = await this.request('getTeamInfo', (cb) => this.client.getTeamInfo(cb), (m) => m?.response?.teamInfo ?? {});
    const members: TeamMember[] = (raw.members || []).map((x: any) => ({
      steamId: String(x.steamId ?? ''),
      name: String(x.name ?? ''),
      x: Number(x.x ?? 0),
      y: Number(x.y ?? 0),
      isOnline: Boolean(x.isOnline),
      isAlive: Boolean(x.isAlive),
      color: typeof x.color === 'number' ? x.color : undefined,
    }));
    return { members };
  }

  getMapMarkers() {
    return this.request('getMapMarkers', (cb) => this.client.getMapMarkers(cb), (m) => m?.response?.mapMarkers ?? { markers: [] });
  }

  getEntityInfo(entityId: number) {
    return this.request('getEntityInfo', (cb) => this.client.getEntityInfo(entityId, cb), (m) => m?.response?.entityInfo ?? {});
  }

  setEntityValue(entityId: number, value: boolean) {
    return this.request('setEntityValue', (cb) => this.client.setEntityValue(entityId, value, cb), (m) => m?.response?.entityInfo ?? {});
  }

  private mapEntityChanged(changed: any): EntityChangedPayload {
    return {
      entityId: Number(changed?.entityId ?? 0),
      payload: {
        value: typeof changed?.payload?.value === 'boolean' ? changed.payload.value : undefined,
        capacity: typeof changed?.payload?.capacity === 'number' ? changed.payload.capacity : undefined,
        hasProtection: changed?.payload?.hasProtection,
        protectionExpiry: changed?.payload?.protectionExpiry,
        items: Array.isArray(changed?.payload?.items) ? changed.payload.items : undefined,
      },
    };
  }
}

export function createTransport(creds: RustServerCredentials): RustTransport {
  const useProxy = process.env.RUSTPLUS_USE_PROXY !== 'false';
  return new RustPlusTransport(creds, useProxy);
}
