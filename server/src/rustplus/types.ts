/** Типы ответов официального Rust+ протокола (как их отдаёт rustplus.js). */

export interface RustServerCredentials {
  id: string;
  name: string;
  host: string;
  port: number;
  playerId: string;
  playerToken: string;
}

export interface EntityInfoPayload {
  value?: boolean;
  capacity?: number;
  hasProtection?: boolean;
  protectionExpiry?: number;
  items?: { itemId: number; quantity: number; itemIsBlueprint?: boolean }[];
}

export interface EntityInfo {
  type?: number | string;
  payload?: EntityInfoPayload;
}

export interface EntityChangedPayload {
  entityId: number;
  payload?: EntityInfoPayload;
}

export interface TeamMember {
  steamId: string;
  name: string;
  x: number;
  y: number;
  isOnline: boolean;
  isAlive: boolean;
  color?: number;
}

export interface MapMonumentRaw {
  token: string;
  x: number;
  y: number;
}

export interface MapRaw {
  width: number;
  height: number;
  jpgImage?: Uint8Array | string;
  oceanMargin: number;
  monuments: MapMonumentRaw[];
  background?: string;
}

export interface VendingSellOrderRaw {
  itemId: number;
  quantity: number;
  currencyId: number;
  costInCurrency: number;
  amountInStock?: number;
  itemIsBlueprint?: boolean;
  currencyIsBlueprint?: boolean;
}

export interface MapMarkerRaw {
  id: number;
  type: number | string;
  x: number;
  y: number;
  name?: string;
  outOfStock?: boolean;
  sellOrders?: VendingSellOrderRaw[];
}

export interface RustTransportEvents {
  connected: () => void;
  disconnected: () => void;
  error: (error: Error) => void;
  entityChanged: (changed: EntityChangedPayload) => void;
}

/** Низкоуровневый транспорт Rust+. В тестах подменяется фейком. */
export interface RustTransport {
  on<K extends keyof RustTransportEvents>(event: K, handler: RustTransportEvents[K]): void;
  connect(): void;
  disconnect(): void;
  getMap(): Promise<MapRaw>;
  getTeamInfo(): Promise<{ members: TeamMember[] }>;
  getMapMarkers(): Promise<{ markers: MapMarkerRaw[] }>;
  getEntityInfo(entityId: number): Promise<EntityInfo>;
  setEntityValue(entityId: number, value: boolean): Promise<EntityInfo>;
}

export type TransportFactory = (creds: RustServerCredentials) => RustTransport;
