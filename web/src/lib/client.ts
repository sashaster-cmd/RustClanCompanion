import type {
  AlertDto,
  DeviceDto,
  MapDto,
  MapMarkerDto,
  MarkerHistoryDto,
  ServerDto,
  TeamMemberDto,
  TimerDto,
  TurretActionDto,
  TurretGroupDto,
  UserDto,
  VendingEvaluationDto,
} from '@shared/types';
import type { MixerPreset } from '@shared/smelting';

export interface AuthStatus {
  needsSetup: boolean;
  botUsername: string | null;
}

export interface LoginResult {
  token: string;
  user: UserDto;
}

export interface MarkerPayload {
  kind: string;
  title: string;
  description?: string;
  x?: number;
  y?: number;
  polygon?: { x: number; y: number }[] | null;
  color?: string;
  icon?: string;
  tier?: string | null;
  activity?: string | null;
  status?: string | null;
  clanSize?: number | null;
  photoUrl?: string | null;
  lootTags?: string[];
}

export interface TimerPayload {
  kind: 'furnace' | 'mixer';
  title: string;
  payload?: Record<string, unknown>;
  readyAt?: string;
  readyMinutes?: number;
  remindBeforeMin?: number;
}

export interface VendingResponse {
  offers: VendingEvaluationDto[];
  windowHours: number;
  minSamples: number;
  cacheSeconds: number;
}

export interface ApiClient {
  authStatus(): Promise<AuthStatus>;
  setup(input: { username: string; password: string; displayName?: string }): Promise<LoginResult>;
  login(input: { username: string; password: string }): Promise<LoginResult>;
  me(): Promise<UserDto>;
  listServers(): Promise<ServerDto[]>;
  createServer(input: { name: string; host: string; port: number; playerId: string; playerToken: string }): Promise<ServerDto>;
  updateServer(id: string, input: Partial<{ name: string; host: string; port: number; playerId: string; playerToken: string; enabled: boolean }>): Promise<ServerDto>;
  deleteServer(id: string): Promise<void>;
  regenerateLinkCode(id: string): Promise<string>;
  reconnectServer(id: string): Promise<void>;
  listDevices(serverId: string): Promise<DeviceDto[]>;
  saveDevice(serverId: string, input: { id?: string; entityId: number; kind: string; name: string; enabled: boolean; cooldownSeconds: number; turretGroupId?: string | null }): Promise<DeviceDto>;
  deleteDevice(serverId: string, id: string): Promise<void>;
  checkDevice(serverId: string, id: string): Promise<DeviceDto>;
  listAlerts(serverId: string): Promise<AlertDto[]>;
  ackAlert(serverId: string, id: string): Promise<void>;
  listGroups(serverId: string): Promise<TurretGroupDto[]>;
  saveGroup(serverId: string, input: { id?: string; name: string; switchEntityIds: number[] }): Promise<TurretGroupDto>;
  deleteGroup(serverId: string, id: string): Promise<void>;
  triggerTurrets(serverId: string, groupId: string, action: 'on' | 'off'): Promise<{ ok: boolean; message: string; action: TurretActionDto }>;
  listActions(serverId: string): Promise<TurretActionDto[]>;
  getMap(serverId: string): Promise<MapDto>;
  refreshMap(serverId: string): Promise<void>;
  getTeam(serverId: string): Promise<TeamMemberDto[]>;
  patchMonument(serverId: string, token: string, patch: Record<string, unknown>): Promise<void>;
  listMarkers(serverId: string): Promise<MapMarkerDto[]>;
  listMarkerHistory(serverId: string): Promise<MarkerHistoryDto[]>;
  createMarker(serverId: string, input: MarkerPayload): Promise<MapMarkerDto>;
  updateMarker(serverId: string, id: string, input: Partial<MarkerPayload>): Promise<MapMarkerDto>;
  deleteMarker(serverId: string, id: string): Promise<void>;
  getVending(serverId: string, refresh?: boolean): Promise<VendingResponse>;
  refreshVending(serverId: string): Promise<{ offers: number }>;
  listTimers(serverId: string): Promise<TimerDto[]>;
  createTimer(serverId: string, input: TimerPayload): Promise<TimerDto>;
  cancelTimer(serverId: string, id: string): Promise<void>;
  getMixerPresets(serverId: string): Promise<MixerPreset[]>;
  saveMixerPreset(serverId: string, presetId: string, input: { name: string; readyMinutes: number; ingredients: { item: string; amount: number }[]; note: string }): Promise<void>;
  listUsers(): Promise<UserDto[]>;
  createUser(input: { username: string; password: string; displayName?: string; role: 'admin' | 'member' }): Promise<UserDto>;
  deleteUser(id: string): Promise<void>;
  socketToken(): string;
}

const TOKEN_KEY = 'rcc_token';

export const isDemo = typeof window !== 'undefined' && (new URLSearchParams(window.location.search).has('demo') || import.meta.env.VITE_DEMO === '1');

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : `Ошибка запроса (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

function createHttpClient(): ApiClient {
  return {
    authStatus: () => request('GET', '/auth/status'),
    setup: (input) => request('POST', '/auth/setup', input),
    login: (input) => request('POST', '/auth/login', input),
    me: async () => (await request<{ user: UserDto }>('GET', '/auth/me')).user,
    listServers: async () => (await request<{ servers: ServerDto[] }>('GET', '/servers')).servers,
    createServer: async (input) => (await request<{ server: ServerDto }>('POST', '/servers', input)).server,
    updateServer: async (id, input) => (await request<{ server: ServerDto }>('PUT', `/servers/${id}`, input)).server,
    deleteServer: async (id) => {
      await request('DELETE', `/servers/${id}`);
    },
    regenerateLinkCode: async (id) => (await request<{ linkCode: string }>('POST', `/servers/${id}/link-code`, {})).linkCode,
    reconnectServer: async (id) => {
      await request('POST', `/servers/${id}/reconnect`, {});
    },
    listDevices: async (serverId) => (await request<{ devices: DeviceDto[] }>('GET', `/servers/${serverId}/devices`)).devices,
    saveDevice: async (serverId, input) => {
      if (input.id) {
        const { id, ...patch } = input;
        return (await request<{ device: DeviceDto }>('PATCH', `/servers/${serverId}/devices/${id}`, patch)).device;
      }
      return (await request<{ device: DeviceDto }>('POST', `/servers/${serverId}/devices`, input)).device;
    },
    deleteDevice: async (serverId, id) => {
      await request('DELETE', `/servers/${serverId}/devices/${id}`);
    },
    checkDevice: async (serverId, id) => (await request<{ device: DeviceDto }>('POST', `/servers/${serverId}/devices/${id}/check`, {})).device,
    listAlerts: async (serverId) => (await request<{ alerts: AlertDto[] }>('GET', `/servers/${serverId}/alerts`)).alerts,
    ackAlert: async (serverId, id) => {
      await request('POST', `/servers/${serverId}/alerts/${id}/ack`, {});
    },
    listGroups: async (serverId) => (await request<{ groups: TurretGroupDto[] }>('GET', `/servers/${serverId}/turrets/groups`)).groups,
    saveGroup: async (serverId, input) => {
      if (input.id) {
        const { id, ...patch } = input;
        return (await request<{ group: TurretGroupDto }>('PATCH', `/servers/${serverId}/turrets/groups/${id}`, patch)).group;
      }
      return (await request<{ group: TurretGroupDto }>('POST', `/servers/${serverId}/turrets/groups`, input)).group;
    },
    deleteGroup: async (serverId, id) => {
      await request('DELETE', `/servers/${serverId}/turrets/groups/${id}`);
    },
    triggerTurrets: (serverId, groupId, action) => request('POST', `/servers/${serverId}/turrets/groups/${groupId}/trigger`, { action }),
    listActions: async (serverId) => (await request<{ actions: TurretActionDto[] }>('GET', `/servers/${serverId}/turrets/actions`)).actions,
    getMap: async (serverId) => (await request<{ map: MapDto }>('GET', `/servers/${serverId}/map`)).map,
    refreshMap: async (serverId) => {
      await request('POST', `/servers/${serverId}/map/refresh`, {});
    },
    getTeam: async (serverId) => (await request<{ members: TeamMemberDto[] }>('GET', `/servers/${serverId}/team`)).members,
    patchMonument: async (serverId, token, patch) => {
      await request('PATCH', `/servers/${serverId}/monuments/${encodeURIComponent(token)}`, patch);
    },
    listMarkers: async (serverId) => (await request<{ markers: MapMarkerDto[] }>('GET', `/servers/${serverId}/markers`)).markers,
    listMarkerHistory: async (serverId) => (await request<{ history: MarkerHistoryDto[] }>('GET', `/servers/${serverId}/markers/history`)).history,
    createMarker: async (serverId, input) => (await request<{ marker: MapMarkerDto }>('POST', `/servers/${serverId}/markers`, input)).marker,
    updateMarker: async (serverId, id, input) => (await request<{ marker: MapMarkerDto }>('PATCH', `/servers/${serverId}/markers/${id}`, input)).marker,
    deleteMarker: async (serverId, id) => {
      await request('DELETE', `/servers/${serverId}/markers/${id}`);
    },
    getVending: (serverId, refresh) => request('GET', `/servers/${serverId}/vending${refresh ? '?refresh=1' : ''}`),
    refreshVending: (serverId) => request('POST', `/servers/${serverId}/vending/refresh`, {}),
    listTimers: async (serverId) => (await request<{ timers: TimerDto[] }>('GET', `/servers/${serverId}/timers`)).timers,
    createTimer: async (serverId, input) => (await request<{ timer: TimerDto }>('POST', `/servers/${serverId}/timers`, input)).timer,
    cancelTimer: async (serverId, id) => {
      await request('POST', `/servers/${serverId}/timers/${id}/cancel`, {});
    },
    getMixerPresets: async (serverId) => (await request<{ presets: MixerPreset[] }>('GET', `/servers/${serverId}/mixer-presets`)).presets,
    saveMixerPreset: async (serverId, presetId, input) => {
      await request('PUT', `/servers/${serverId}/mixer-presets/${presetId}`, input);
    },
    listUsers: async () => (await request<{ users: UserDto[] }>('GET', '/users')).users,
    createUser: async (input) => (await request<{ user: UserDto }>('POST', '/users', input)).user,
    deleteUser: async (id) => {
      await request('DELETE', `/users/${id}`);
    },
    socketToken: () => getToken(),
  };
}

export { createHttpClient };
