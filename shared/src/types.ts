/** Общие типы для server и web. */

export type Role = 'admin' | 'member';

export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  telegramUserId?: string | null;
}

export interface ServerDto {
  id: string;
  name: string;
  host: string;
  port: number;
  playerId: string;
  /** Токен не отдаём наружу в списках; показываем только факт наличия. */
  hasToken: boolean;
  enabled: boolean;
  linkCode: string;
  status?: RustSessionStatus;
  createdAt: string;
}

export interface RustSessionStatus {
  serverId: string;
  state: 'disconnected' | 'connecting' | 'connected' | 'error';
  lastConnectedAt: number | null;
  lastError: string | null;
  queueLength: number;
  reconnectAttempt: number;
}

export type DeviceKind = 'alarm' | 'switch' | 'storage';

export interface DeviceDto {
  id: string;
  serverId: string;
  entityId: number;
  kind: DeviceKind;
  name: string;
  enabled: boolean;
  cooldownSeconds: number;
  turretGroupId: string | null;
  online?: boolean | null;
  value?: boolean | null;
  createdAt: string;
}

export interface AlertDto {
  id: string;
  serverId: string;
  deviceId: string | null;
  deviceName: string;
  entityId: number;
  message: string;
  createdAt: string;
  notified: boolean;
  acknowledged: boolean;
}

export interface TurretGroupDto {
  id: string;
  serverId: string;
  name: string;
  switchEntityIds: number[];
  createdAt: string;
}

export interface TurretActionDto {
  id: string;
  serverId: string;
  groupId: string;
  groupName: string;
  actor: string;
  action: 'on' | 'off';
  status: 'ok' | 'error' | 'timeout';
  detail: string;
  createdAt: string;
}

export type MarkerKind = 'zone' | 'monument' | 'base' | 'shop' | 'pin';
export type MarkerStatus = 'active' | 'raided' | 'abandoned';
export type Priority = 'high' | 'medium' | 'low';
export type ZoneTier = 'tier1' | 'tier2' | 'tier3';

export interface MapPoint {
  x: number;
  y: number;
}

export interface MapMarkerDto {
  id: string;
  serverId: string;
  kind: MarkerKind;
  title: string;
  description: string;
  x: number;
  y: number;
  /** Для зон: точки полигона в координатах карты. */
  polygon: MapPoint[] | null;
  color: string;
  icon: string;
  tier: ZoneTier | null;
  activity: Priority | null;
  status: MarkerStatus | null;
  clanSize: number | null;
  photoUrl: string | null;
  lootTags: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MarkerHistoryDto {
  id: string;
  markerId: string | null;
  serverId: string;
  action: 'create' | 'update' | 'delete';
  actor: string;
  snapshot: Partial<MapMarkerDto>;
  createdAt: string;
}

export interface MonumentTagDto {
  serverId: string;
  token: string;
  name?: string;
  priority: Priority;
  activity: Priority;
  loot: boolean;
  recycler: boolean;
  risk: Priority;
  note: string;
  updatedBy?: string | null;
  updatedAt?: string;
}

export interface MonumentDto {
  token: string;
  name: string;
  x: number;
  y: number;
  priority: Priority;
  activity: Priority;
  loot: boolean;
  recycler: boolean;
  risk: Priority;
  note: string;
  custom: boolean;
}

export interface TeamMemberDto {
  steamId: string;
  name: string;
  x: number;
  y: number;
  online: boolean;
  alive: boolean;
  color?: string;
  updatedAt?: number;
}

export interface MapDto {
  serverId: string;
  width: number;
  height: number;
  oceanMargin: number;
  image: string;
  background: string;
  monuments: MonumentDto[];
  fetchedAt: string | null;
}

export interface VendingOfferDto {
  markerId: string;
  x: number;
  y: number;
  shopName: string;
  itemId: string;
  itemName: string;
  quantity: number;
  cost: number;
  currencyId: string;
  currencyName: string;
  /** Цена за одну единицу товара. */
  unitPrice: number;
  wholesale: boolean;
}

export type PriceVerdict =
  | 'insufficient'
  | 'very-cheap'
  | 'cheap'
  | 'normal'
  | 'expensive'
  | 'very-expensive';

export interface VendingEvaluationDto {
  offer: VendingOfferDto;
  verdict: PriceVerdict;
  /** Отклонение от медианы в процентах (например -17.3). */
  deviationPct: number | null;
  median: number | null;
  average: number | null;
  sampleCount: number;
  windowHours: number;
  wholesale: boolean;
}

export interface TimerDto {
  id: string;
  serverId: string;
  kind: 'furnace' | 'mixer';
  title: string;
  payload: Record<string, unknown>;
  readyAt: string;
  remindBeforeMin: number;
  status: 'pending' | 'done' | 'cancelled';
  createdBy: string | null;
  createdAt: string;
  notifiedAt: string | null;
}

export interface SocketEvents {
  alert: AlertDto;
  alertAck: { id: string };
  turretAction: TurretActionDto;
  markersChanged: { serverId: string };
  monumentsChanged: { serverId: string };
  mapUpdate: { serverId: string };
  teamUpdate: { serverId: string; members: TeamMemberDto[] };
  vendingUpdate: { serverId: string };
  timerDone: TimerDto;
  sessionStatus: RustSessionStatus;
}
