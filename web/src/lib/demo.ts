import type { ApiClient, MarkerPayload, TimerPayload } from './client';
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
import { evaluateOffer, type PriceSample } from '@shared/pricing';
import { DEFAULT_MIXER_PRESETS } from '@shared/smelting';

/** Демо-клиент для просмотра интерфейса без backend (?demo=1). Данные в памяти. */

const demoUser: UserDto = { id: 'demo-admin', username: 'admin', displayName: 'Клан-лидер', role: 'admin' };
const demoMember: UserDto = { id: 'demo-member', username: 'rizhik', displayName: 'Рыжик', role: 'member' };
const now = Date.now();

function buildDemoMapSvg(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1600" viewBox="0 0 4000 4000">
    <rect width="4000" height="4000" fill="#0a1a2b"/>
    <g stroke="#16324a" stroke-width="4">
      ${Array.from({ length: 9 }, (_, i) => `<line x1="${(i + 1) * 400}" y1="0" x2="${(i + 1) * 400}" y2="4000"/><line x1="0" y1="${(i + 1) * 400}" x2="4000" y2="${(i + 1) * 400}"/>`).join('')}
    </g>
    <path d="M600 3100 C 500 2400, 900 1700, 1500 1300 C 2100 800, 2900 900, 3300 1600 C 3650 2200, 3500 2900, 2800 3300 C 2100 3650, 1100 3600, 600 3100 Z" fill="#4b5a3a" stroke="#c2b280" stroke-width="26"/>
    <path d="M1200 2400 C 1500 2000, 2100 1700, 2700 1900 C 2500 2400, 2000 2700, 1400 2800 Z" fill="#6b6f45" opacity="0.7"/>
    <circle cx="2200" cy="1800" r="600" fill="none" stroke="#ffffff22" stroke-width="10" stroke-dasharray="30 24"/>
    <circle cx="2200" cy="1800" r="1050" fill="none" stroke="#ffffff14" stroke-width="10" stroke-dasharray="30 24"/>
    <text x="2200" y="1250" fill="#ffffff66" font-size="72" text-anchor="middle" font-family="sans-serif">Tier 2 · активная зона</text>
    <text x="3200" y="700" fill="#ffffff33" font-size="56" font-family="sans-serif">Океан</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const MAP_IMAGE = buildDemoMapSvg();

const monumentsBase = [
  { token: 'Outpost', name: 'Outpost', x: 2200, y: 1900, priority: 'high', activity: 'high', loot: true, recycler: true, risk: 'low', note: 'Торговля и ресайклер. Всегда людно.', custom: true },
  { token: 'Bandit Camp', name: 'Bandit Camp', x: 1500, y: 2500, priority: 'medium', activity: 'medium', loot: true, recycler: true, risk: 'medium', note: 'Есть магазины и утиль.', custom: true },
  { token: 'Launch Site', name: 'Launch Site', x: 2800, y: 2600, priority: 'high', activity: 'high', loot: true, recycler: true, risk: 'high', note: 'Карты, блюпринты. Часто рейдят.', custom: true },
  { token: 'Airfield', name: 'Airfield', x: 1200, y: 1500, priority: 'high', activity: 'medium', loot: true, recycler: true, risk: 'medium', note: 'Много ящиков и ангары.', custom: true },
  { token: 'Water Treatment', name: 'Water Treatment', x: 3000, y: 1400, priority: 'medium', activity: 'medium', loot: true, recycler: true, risk: 'medium', note: 'Хороший лут, открытая местность.', custom: true },
  { token: 'Dome', name: 'Dome', x: 1700, y: 1100, priority: 'medium', activity: 'low', loot: true, recycler: false, risk: 'medium', note: 'Военный ящик наверху.', custom: false },
  { token: 'Train Yard', name: 'Train Yard', x: 1000, y: 2200, priority: 'low', activity: 'low', loot: true, recycler: true, risk: 'low', note: 'Тихое место для ресайкла.', custom: false },
  { token: 'Mining Outpost', name: 'Mining Outpost', x: 2500, y: 1200, priority: 'low', activity: 'low', loot: false, recycler: true, risk: 'low', note: 'Продажа руды.', custom: false },
] as MapDto['monuments'];

const markerDefs = [
  { id: 'm1', kind: 'zone', title: 'Tier 2 — приоритетная зона', x: 2200, y: 1800, polygon: [{ x: 1700, y: 2400 }, { x: 2200, y: 2500 }, { x: 2750, y: 2300 }, { x: 2850, y: 1700 }, { x: 2500, y: 1300 }, { x: 1900, y: 1400 }], tier: 'tier2', activity: 'high', color: '#f97316' },
  { id: 'm2', kind: 'base', title: 'Наш дом — каменный 2x2', x: 2320, y: 2050, status: 'active', clanSize: 4, color: '#4ade80', description: 'Главная база. Турели на крыше, вход с севера.', lootTags: ['Турели', 'Шкаф'] },
  { id: 'm3', kind: 'base', title: 'Соседи — железный клан', x: 2650, y: 1550, status: 'raided', clanSize: 6, color: '#f87171', description: 'Разнесли вчера ночью. Проверить, не отстроились ли.', lootTags: [] },
  { id: 'm4', kind: 'base', title: 'Заброшка у реки', x: 1850, y: 2700, status: 'abandoned', clanSize: 1, color: '#94a3b8', description: 'Пустая небольшая база, были только печки.', lootTags: [] },
  { id: 'm5', kind: 'pin', title: 'Точка сбора перед рейдом', x: 2100, y: 2250, color: '#fbbf24', description: 'Сбор в 21:00 по МСК, взять взрывчатку и аптечки.' },
  { id: 'm6', kind: 'monument', title: 'Outpost — торговля', x: 2200, y: 1900, color: '#38bdf8', description: 'Цены на вендингах смотрим на вкладке «Магазины».' },
] as unknown as MapMarkerDto[];

function marker(partial: Partial<MapMarkerDto> & { id: string; kind: MapMarkerDto['kind']; title: string; x: number; y: number }): MapMarkerDto {
  const ts = new Date(now - 3600_000).toISOString();
  return {
    serverId: 'srv-demo',
    description: '',
    polygon: null,
    color: '#f97316',
    icon: 'pin',
    tier: null,
    activity: null,
    status: null,
    clanSize: null,
    photoUrl: null,
    lootTags: [],
    createdBy: 'admin',
    createdAt: ts,
    updatedAt: ts,
    ...partial,
  };
}

const initialMarkers: MapMarkerDto[] = markerDefs.map((m) => marker({ ...m, serverId: 'srv-demo' }));

const team: TeamMemberDto[] = [
  { steamId: '76561198000000001', name: 'Клан-лидер', x: 2320, y: 2050, online: true, alive: true, color: '#4ade80', updatedAt: now },
  { steamId: '76561198000000002', name: 'Рыжик', x: 2500, y: 1750, online: true, alive: true, color: '#38bdf8', updatedAt: now },
  { steamId: '76561198000000003', name: 'Штурман', x: 2050, y: 1500, online: false, alive: true, color: '#fbbf24', updatedAt: now },
];

const initialDevices: DeviceDto[] = [
  { id: 'd1', serverId: 'srv-demo', entityId: 1001, kind: 'alarm', name: 'Внешний периметр', enabled: true, cooldownSeconds: 60, turretGroupId: 'g1', online: true, value: false, createdAt: new Date(now).toISOString() },
  { id: 'd2', serverId: 'srv-demo', entityId: 1002, kind: 'alarm', name: 'Шкаф', enabled: true, cooldownSeconds: 90, turretGroupId: 'g1', online: true, value: false, createdAt: new Date(now).toISOString() },
  { id: 'd3', serverId: 'srv-demo', entityId: 2001, kind: 'switch', name: 'Турели — вход', enabled: true, cooldownSeconds: 0, turretGroupId: null, online: true, value: false, createdAt: new Date(now).toISOString() },
  { id: 'd4', serverId: 'srv-demo', entityId: 2002, kind: 'switch', name: 'Турели — крыша', enabled: true, cooldownSeconds: 0, turretGroupId: null, online: true, value: false, createdAt: new Date(now).toISOString() },
];

const initialAlerts: AlertDto[] = [
  { id: 'a1', serverId: 'srv-demo', deviceId: 'd1', deviceName: 'Внешний периметр', entityId: 1001, message: 'Сработал Smart Alarm — возможен рейд.', createdAt: new Date(now - 18 * 60_000).toISOString(), notified: true, acknowledged: false },
  { id: 'a2', serverId: 'srv-demo', deviceId: 'd2', deviceName: 'Шкаф', entityId: 1002, message: 'Сработал Smart Alarm — возможен рейд.', createdAt: new Date(now - 3 * 3600_000).toISOString(), notified: true, acknowledged: true },
  { id: 'a3', serverId: 'srv-demo', deviceId: 'd1', deviceName: 'Внешний периметр', entityId: 1001, message: 'Сработал Smart Alarm — возможен рейд.', createdAt: new Date(now - 26 * 3600_000).toISOString(), notified: false, acknowledged: true },
];

const initialGroups: TurretGroupDto[] = [
  { id: 'g1', serverId: 'srv-demo', name: 'Турели у входа', switchEntityIds: [2001, 2002], createdAt: new Date(now).toISOString() },
];

const initialActions: TurretActionDto[] = [
  { id: 'ta1', serverId: 'srv-demo', groupId: 'g1', groupName: 'Турели у входа', actor: 'admin (админ)', action: 'on', status: 'ok', detail: 'Сработало переключателей: 2 из 2.', createdAt: new Date(now - 40 * 60_000).toISOString() },
];

const priceSeeds: { itemId: string; itemName: string; medianTarget: number; offers: { shop: string; x: number; y: number; quantity: number; cost: number; currency: string; ageMin: number }[] }[] = [
  {
    itemId: '100',
    itemName: 'Metal Fragments',
    medianTarget: 1,
    offers: [
      { shop: 'Магазин у Outpost', x: 2180, y: 1930, quantity: 1000, cost: 750, currency: 'Scrap', ageMin: 2 },
      { shop: 'Дешёвый вендинг', x: 2350, y: 1850, quantity: 500, cost: 300, currency: 'Scrap', ageMin: 4 },
      { shop: 'Дорогой у Launch', x: 2780, y: 2620, quantity: 100, cost: 180, currency: 'Scrap', ageMin: 6 },
    ],
  },
  {
    itemId: '101',
    itemName: 'Sulfur',
    medianTarget: 2,
    offers: [
      { shop: 'Магазин у Outpost', x: 2180, y: 1930, quantity: 1000, cost: 2000, currency: 'Scrap', ageMin: 3 },
      { shop: 'Северный рынок', x: 2500, y: 1500, quantity: 250, cost: 620, currency: 'Scrap', ageMin: 5 },
    ],
  },
  {
    itemId: '102',
    itemName: 'Wood',
    medianTarget: 0.5,
    offers: [
      { shop: 'Лесопилка', x: 1450, y: 2100, quantity: 1000, cost: 480, currency: 'Scrap', ageMin: 4 },
      { shop: 'Магазин у Outpost', x: 2180, y: 1930, quantity: 1000, cost: 500, currency: 'Scrap', ageMin: 2 },
    ],
  },
  {
    itemId: '103',
    itemName: 'High Quality Metal',
    medianTarget: 4,
    offers: [
      { shop: 'Редкий товар', x: 1900, y: 2300, quantity: 100, cost: 350, currency: 'Scrap', ageMin: 8 },
      { shop: 'Магазин у Outpost', x: 2180, y: 1930, quantity: 50, cost: 260, currency: 'Scrap', ageMin: 7 },
    ],
  },
  {
    itemId: '104',
    itemName: 'Топливо низкого качества',
    medianTarget: 1,
    offers: [
      { shop: 'Новый вендинг', x: 2400, y: 2200, quantity: 1, cost: 15, currency: 'Scrap', ageMin: 1 },
      { shop: 'Вендинг у базы', x: 2330, y: 2070, quantity: 1, cost: 12, currency: 'Scrap', ageMin: 1 },
    ],
  },
];

function buildVending(): VendingEvaluationDto[] {
  const result: VendingEvaluationDto[] = [];
  for (const seed of priceSeeds) {
    // История: 8 цен вокруг среднего, чтобы медиана была стабильной.
    const base = seed.medianTarget;
    const samples: PriceSample[] = [0.9, 1.0, 1.0, 1.1, 1.0, 0.95, 1.05, 1.0].map((k, i) => ({
      unitPrice: base * k,
      quantity: 1,
      capturedAt: now - (i + 1) * 20 * 60_000,
    }));
    for (const offer of seed.offers) {
      const unitPrice = Math.round((offer.cost / offer.quantity) * 1000) / 1000;
      const ev = evaluateOffer({ unitPrice, quantity: offer.quantity, samples: seed.offers.length >= 2 && seed.itemId === '101' ? samples.slice(0, 3) : samples, windowHours: 12, now, minSamples: 5 });
      result.push({
        offer: {
          markerId: `shop-${seed.itemId}-${offer.shop}`,
          x: offer.x,
          y: offer.y,
          shopName: offer.shop,
          itemId: seed.itemId,
          itemName: seed.itemName,
          quantity: offer.quantity,
          cost: offer.cost,
          currencyId: '200',
          currencyName: offer.currency,
          unitPrice,
          wholesale: offer.quantity > 1,
        },
        verdict: ev.verdict,
        deviationPct: ev.deviationPct,
        median: ev.median,
        average: ev.average,
        sampleCount: ev.sampleCount,
        windowHours: 12,
        wholesale: ev.wholesale,
      });
    }
  }
  return result;
}

export function createDemoClient(): ApiClient {
  let servers: ServerDto[] = [
    {
      id: 'srv-demo',
      name: 'EU Main 2x (демо)',
      host: 'demo.rust',
      port: 28082,
      playerId: '76561198000000000',
      hasToken: true,
      enabled: true,
      linkCode: 'demo1234',
      status: { serverId: 'srv-demo', state: 'connected', lastConnectedAt: now, lastError: null, queueLength: 0, reconnectAttempt: 0 },
      createdAt: new Date(now).toISOString(),
    },
  ];
  const devices = [...initialDevices];
  const alerts = [...initialAlerts];
  const groups = [...initialGroups];
  const actions = [...initialActions];
  const markers = [...initialMarkers];
  const history: MarkerHistoryDto[] = [];
  const vending = buildVending();
  let timers: TimerDto[] = [
    { id: 't1', serverId: 'srv-demo', kind: 'furnace', title: 'Большая печь: 500 Metal Ore', payload: { furnace: 'large_furnace', ore: 'metal', amount: 500 }, readyAt: new Date(now + 9 * 60_000).toISOString(), remindBeforeMin: 3, status: 'pending', createdBy: 'demo-admin', createdAt: new Date().toISOString(), notifiedAt: null },
    { id: 't2', serverId: 'srv-demo', kind: 'mixer', title: 'Ore Tea ×2', payload: { presetId: 'ore-tea', batches: 2 }, readyAt: new Date(now + 20 * 60_000).toISOString(), remindBeforeMin: 5, status: 'pending', createdBy: 'demo-admin', createdAt: new Date().toISOString(), notifiedAt: null },
  ];
  const users = [demoUser, demoMember];
  const presets = [...DEFAULT_MIXER_PRESETS];
  const uid = () => `demo-${Math.random().toString(36).slice(2, 9)}`;

  const server = (id: string) => servers.find((s) => s.id === id);

  return {
    async authStatus() {
      return { needsSetup: false, botUsername: 'rust_clan_demo_bot' };
    },
    async setup(input) {
      return { token: 'demo-token', user: { ...demoUser, username: input.username, displayName: input.displayName || input.username } };
    },
    async login() {
      return { token: 'demo-token', user: demoUser };
    },
    async me() {
      return demoUser;
    },
    async listServers() {
      return [...servers];
    },
    async createServer(input) {
      const s: ServerDto = {
        id: uid(),
        name: input.name,
        host: input.host,
        port: input.port,
        playerId: input.playerId,
        hasToken: Boolean(input.playerToken),
        enabled: true,
        linkCode: uid().replace('demo-', 'code'),
        status: { serverId: 'new', state: 'connecting', lastConnectedAt: null, lastError: null, queueLength: 0, reconnectAttempt: 0 },
        createdAt: new Date().toISOString(),
      };
      servers = [...servers, s];
      return s;
    },
    async updateServer(id, input) {
      servers = servers.map((s) => (s.id === id ? { ...s, ...input, hasToken: input.playerToken ? true : s.hasToken } : s));
      return server(id)!;
    },
    async deleteServer(id) {
      servers = servers.filter((s) => s.id !== id);
    },
    async regenerateLinkCode(id) {
      const code = uid().replace('demo-', 'code');
      servers = servers.map((s) => (s.id === id ? { ...s, linkCode: code } : s));
      return code;
    },
    async reconnectServer(id) {
      servers = servers.map((s) => (s.id === id && s.status ? { ...s, status: { ...s.status, state: 'connected', lastConnectedAt: Date.now(), lastError: null } } : s));
    },
    async listDevices(serverId) {
      return devices.filter((d) => d.serverId === serverId);
    },
    async saveDevice(serverId, input) {
      if (input.id) {
        const idx = devices.findIndex((d) => d.id === input.id);
        if (idx >= 0) {
          const { id: _id, ...patch } = input;
          devices[idx] = { ...devices[idx], ...patch, kind: input.kind as DeviceDto['kind'], turretGroupId: input.turretGroupId ?? devices[idx].turretGroupId };
          return devices[idx];
        }
      }
      const d: DeviceDto = {
        id: uid(),
        serverId,
        entityId: input.entityId,
        kind: input.kind as DeviceDto['kind'],
        name: input.name,
        enabled: input.enabled,
        cooldownSeconds: input.cooldownSeconds,
        turretGroupId: input.turretGroupId || null,
        online: true,
        value: false,
        createdAt: new Date().toISOString(),
      };
      devices.push(d);
      return d;
    },
    async deleteDevice(_serverId, id) {
      const idx = devices.findIndex((d) => d.id === id);
      if (idx >= 0) devices.splice(idx, 1);
    },
    async checkDevice(_serverId, id) {
      const d = devices.find((x) => x.id === id);
      if (d) {
        d.online = true;
        d.value = !d.value;
      }
      return d!;
    },
    async listAlerts(serverId) {
      return alerts.filter((a) => a.serverId === serverId);
    },
    async ackAlert(_serverId, id) {
      const a = alerts.find((x) => x.id === id);
      if (a) a.acknowledged = true;
    },
    async listGroups(serverId) {
      return groups.filter((g) => g.serverId === serverId);
    },
    async saveGroup(serverId, input) {
      if (input.id) {
        const idx = groups.findIndex((g) => g.id === input.id);
        if (idx >= 0) {
          groups[idx] = { ...groups[idx], name: input.name, switchEntityIds: input.switchEntityIds };
          return groups[idx];
        }
      }
      const g: TurretGroupDto = { id: uid(), serverId, name: input.name, switchEntityIds: input.switchEntityIds, createdAt: new Date().toISOString() };
      groups.push(g);
      return g;
    },
    async deleteGroup(_serverId, id) {
      const idx = groups.findIndex((g) => g.id === id);
      if (idx >= 0) groups.splice(idx, 1);
    },
    async triggerTurrets(serverId, groupId, action) {
      const g = groups.find((x) => x.id === groupId);
      const dto: TurretActionDto = {
        id: uid(),
        serverId,
        groupId,
        groupName: g?.name || '',
        actor: 'admin (админ)',
        action,
        status: g && g.switchEntityIds.length ? 'ok' : 'error',
        detail: g && g.switchEntityIds.length ? `Сработало переключателей: ${g.switchEntityIds.length} из ${g.switchEntityIds.length}. (демо)` : 'В группе нет Smart Switch.',
        createdAt: new Date().toISOString(),
      };
      actions.unshift(dto);
      devices.filter((d) => g?.switchEntityIds.includes(d.entityId)).forEach((d) => (d.value = action === 'on'));
      return { ok: dto.status === 'ok', action: dto, message: dto.status === 'ok' ? `Турели «${dto.groupName}» включены (${dto.actor}). (демо)` : `Не удалось включить турели: ${dto.detail}` };
    },
    async listActions(serverId) {
      return actions.filter((a) => a.serverId === serverId);
    },
    async getMap(serverId) {
      return {
        serverId,
        width: 4000,
        height: 4000,
        oceanMargin: 500,
        image: MAP_IMAGE,
        background: '#0a1a2b',
        monuments: monumentsBase,
        fetchedAt: new Date(now - 2 * 3600_000).toISOString(),
      };
    },
    async refreshMap() {},
    async getTeam() {
      return team;
    },
    async patchMonument(_serverId, token, patch) {
      const m = monumentsBase.find((x) => x.token === token);
      if (m) Object.assign(m, patch, { custom: true });
    },
    async listMarkers() {
      return [...markers];
    },
    async listMarkerHistory() {
      return [...history];
    },
    async createMarker(serverId, input: MarkerPayload) {
      const m = marker({ ...(input as Partial<MapMarkerDto>), id: uid(), serverId, kind: input.kind as MapMarkerDto['kind'], title: input.title, x: input.x ?? 0, y: input.y ?? 0, createdBy: 'admin', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as MapMarkerDto);
      markers.unshift(m);
      history.unshift({ id: uid(), markerId: m.id, serverId, action: 'create', actor: 'admin', snapshot: m, createdAt: new Date().toISOString() });
      return m;
    },
    async updateMarker(serverId, id, input) {
      const idx = markers.findIndex((m) => m.id === id);
      if (idx < 0) throw new Error('Метка не найдена.');
      markers[idx] = { ...markers[idx], ...input, updatedAt: new Date().toISOString() } as MapMarkerDto;
      history.unshift({ id: uid(), markerId: id, serverId, action: 'update', actor: 'admin', snapshot: markers[idx], createdAt: new Date().toISOString() });
      return markers[idx];
    },
    async deleteMarker(serverId, id) {
      const idx = markers.findIndex((m) => m.id === id);
      if (idx >= 0) {
        const [old] = markers.splice(idx, 1);
        history.unshift({ id: uid(), markerId: id, serverId, action: 'delete', actor: 'admin', snapshot: old, createdAt: new Date().toISOString() });
      }
    },
    async getVending() {
      return { offers: vending, windowHours: 12, minSamples: 5, cacheSeconds: 45 };
    },
    async refreshVending() {
      return { offers: vending.length };
    },
    async listTimers(serverId) {
      return timers.filter((t) => t.serverId === serverId);
    },
    async createTimer(serverId, input: TimerPayload) {
      const readyAt = input.readyAt || new Date(Date.now() + (input.readyMinutes ?? 10) * 60_000).toISOString();
      const timer: TimerDto = {
        id: uid(),
        serverId,
        kind: input.kind,
        title: input.title,
        payload: input.payload || {},
        readyAt,
        remindBeforeMin: input.remindBeforeMin ?? 5,
        status: 'pending',
        createdBy: 'demo-admin',
        createdAt: new Date().toISOString(),
        notifiedAt: null,
      };
      timers.push(timer);
      return timer;
    },
    async cancelTimer(_serverId, id) {
      timers = timers.map((t) => (t.id === id ? { ...t, status: 'cancelled' } : t));
    },
    async getMixerPresets() {
      return presets;
    },
    async saveMixerPreset(_serverId, presetId, input) {
      const idx = presets.findIndex((p) => p.id === presetId);
      if (idx >= 0) presets[idx] = { id: presetId, ...input };
    },
    async listUsers() {
      return [...users];
    },
    async createUser(input) {
      const u: UserDto = { id: uid(), username: input.username, displayName: input.displayName || input.username, role: input.role };
      users.push(u);
      return u;
    },
    async deleteUser(id) {
      const idx = users.findIndex((u) => u.id === id);
      if (idx >= 0) users.splice(idx, 1);
    },
    socketToken: () => 'demo-token',
  };
}
