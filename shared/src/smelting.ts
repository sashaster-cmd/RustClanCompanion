/**
 * Калькуляторы печей и миксера.
 * Данные по плавке: wiki.facepunch.com/rust (время на единицу руды, выход 1:1).
 * Количество слотов и скорость — по RustLite; топливо: дерево 2 сек на единицу, электрическая печь без топлива.
 * Уголь считается побочным продуктом (~0.75 угля за дерево, в среднем).
 */

export type FurnaceType = 'furnace' | 'large_furnace' | 'electric_furnace';
export type OreType = 'metal' | 'hqm' | 'sulfur';
export type FuelType = 'wood';

export interface FurnaceSpec {
  id: FurnaceType;
  name: string;
  slots: number;
  /** Слотов под руду (остальные заняты топливом; для электрической — все). */
  oreSlots: number;
  /** Секунд на единицу руды. */
  secondsPerOre: Record<OreType, number>;
  needsFuel: boolean;
  note: string;
}

export const FURNACES: Record<FurnaceType, FurnaceSpec> = {
  furnace: {
    id: 'furnace',
    name: 'Обычная печь',
    slots: 6,
    oreSlots: 5,
    secondsPerOre: { metal: 3.3, hqm: 6.7, sulfur: 1.7 },
    needsFuel: true,
    note: '6 слотов; 1 слот под дерево, 5 под руду. Дерево горит 2 секунды.',
  },
  large_furnace: {
    id: 'large_furnace',
    name: 'Большая печь',
    slots: 17,
    oreSlots: 16,
    secondsPerOre: { metal: 0.7, hqm: 1.3, sulfur: 0.3 },
    needsFuel: true,
    note: '17 слотов; 1 слот под дерево, 16 под руду. Примерно в 5 раз быстрее обычной.',
  },
  electric_furnace: {
    id: 'electric_furnace',
    name: 'Электрическая печь',
    slots: 5,
    oreSlots: 5,
    secondsPerOre: { metal: 2, hqm: 4, sulfur: 1 },
    needsFuel: false,
    note: '5 слотов, топливо не нужно — только электричество. Примерно в 1.7 раза быстрее обычной.',
  },
};

export const ORES: Record<OreType, { id: OreType; name: string; output: string }> = {
  metal: { id: 'metal', name: 'Metal Ore', output: 'Metal Fragments' },
  hqm: { id: 'hqm', name: 'HQM Ore', output: 'High Quality Metal' },
  sulfur: { id: 'sulfur', name: 'Sulfur Ore', output: 'Sulfur' },
};

export const FUEL: Record<FuelType, { name: string; burnSeconds: number; charcoalPerUnit: number }> = {
  wood: { name: 'Дерево', burnSeconds: 2, charcoalPerUnit: 0.75 },
};

export interface FurnaceInput {
  furnace: FurnaceType;
  ore: OreType;
  amount: number;
  fuel?: FuelType;
}

export interface FurnaceResult {
  furnace: FurnaceType;
  ore: OreType;
  amount: number;
  output: number;
  secondsPerOre: number;
  oreSlots: number;
  /** Полных волн (загрузок) руды. */
  waves: number;
  /** Время плавки в секундах. */
  smeltSeconds: number;
  /** Время с учётом прогрева/последней единицы: столько же, информативно. */
  fuelUnits: number;
  estimatedCharcoal: number;
  /** Остаток руды в последней волне (0..oreSlots-1). */
  lastWaveOre: number;
  note: string;
}

function clampPositiveInt(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function calculateFurnace(input: FurnaceInput): FurnaceResult {
  const spec = FURNACES[input.furnace];
  if (!spec) throw new Error(`Неизвестная печь: ${input.furnace}`);
  if (!ORES[input.ore]) throw new Error(`Неизвестная руда: ${input.ore}`);
  const amount = clampPositiveInt(input.amount);
  const secondsPerOre = spec.secondsPerOre[input.ore];
  const oreSlots = spec.oreSlots;
  const waves = amount > 0 ? Math.ceil(amount / oreSlots) : 0;
  const lastWaveOre = amount > 0 ? amount - (waves - 1) * oreSlots : 0;
  const smeltSeconds = waves * secondsPerOre;
  let fuelUnits = 0;
  let estimatedCharcoal = 0;
  if (spec.needsFuel && amount > 0) {
    const burn = FUEL[input.fuel || 'wood'].burnSeconds;
    fuelUnits = Math.ceil(smeltSeconds / burn);
    estimatedCharcoal = Math.round(fuelUnits * FUEL[input.fuel || 'wood'].charcoalPerUnit);
  }
  return {
    furnace: input.furnace,
    ore: input.ore,
    amount,
    output: amount,
    secondsPerOre,
    oreSlots,
    waves,
    smeltSeconds,
    fuelUnits,
    estimatedCharcoal,
    lastWaveOre,
    note: spec.note,
  };
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} ч ${m} мин`;
  if (m > 0) return `${m} мин ${sec} сек`;
  return `${sec} сек`;
}

/** Раскладка руды и дерева по слотам печи для ручной загрузки. */
export interface FurnaceLayoutSlot {
  slot: number;
  content: 'ore' | 'fuel' | 'empty';
  label: string;
  amount: number;
}

export function buildFurnaceLayout(input: FurnaceInput): FurnaceLayoutSlot[] {
  const spec = FURNACES[input.furnace];
  const result = calculateFurnace(input);
  const slots: FurnaceLayoutSlot[] = [];
  for (let i = 0; i < spec.slots; i += 1) {
    if (spec.needsFuel && i === spec.slots - 1) {
      slots.push({ slot: i + 1, content: 'fuel', label: 'Дерево', amount: result.fuelUnits });
    } else if (i < spec.oreSlots) {
      // Распределяем ровно: сколько единиц руды положить в этот слот.
      const base = result.amount > 0 ? Math.floor(result.amount / result.oreSlots) : 0;
      const extra = result.amount > 0 ? result.amount % result.oreSlots : 0;
      const perSlot = i < extra ? base + 1 : base;
      const amountForSlot = result.amount > 0 ? perSlot : 0;
      slots.push({
        slot: i + 1,
        content: amountForSlot > 0 ? 'ore' : 'empty',
        label: amountForSlot > 0 ? ORES[input.ore].name : 'Пусто',
        amount: amountForSlot > 0 ? amountForSlot : 0,
      });
    } else {
      slots.push({ slot: i + 1, content: 'empty', label: 'Пусто', amount: 0 });
    }
  }
  return slots;
}

/** ---------- Миксер (чай/смеси) ---------- */

export interface MixerPreset {
  id: string;
  name: string;
  /** Минут до готовности одной партии. */
  readyMinutes: number;
  ingredients: { item: string; amount: number }[];
  note: string;
}

/**
 * Пресеты миксера. Значения — стартовые ориентиры; администратор может
 * переопределить их в настройках сервера (таблица mixer_presets).
 */
export const DEFAULT_MIXER_PRESETS: MixerPreset[] = [
  {
    id: 'ore-tea',
    name: 'Ore Tea (переработка руды)',
    readyMinutes: 10,
    ingredients: [
      { item: 'Yellow Berry', amount: 3 },
      { item: 'Blue Berry', amount: 3 },
      { item: 'Red Berry', amount: 3 },
    ],
    note: 'Пример раскладки. Точный рецепт сверь с текущей версией Rust.',
  },
  {
    id: 'wood-tea',
    name: 'Wood Tea (дерево)',
    readyMinutes: 10,
    ingredients: [
      { item: 'Yellow Berry', amount: 3 },
      { item: 'Green Berry', amount: 3 },
      { item: 'Red Berry', amount: 3 },
    ],
    note: 'Пример раскладки. Точный рецепт сверь с текущей версией Rust.',
  },
  {
    id: 'healing-tea',
    name: 'Healing Tea (лечение)',
    readyMinutes: 10,
    ingredients: [
      { item: 'Red Berry', amount: 4 },
      { item: 'Blue Berry', amount: 4 },
    ],
    note: 'Пример раскладки. Точный рецепт сверь с текущей версией Rust.',
  },
  {
    id: 'custom',
    name: 'Своя смесь',
    readyMinutes: 10,
    ingredients: [],
    note: 'Задай время готовности и ингредиенты вручную.',
  },
];

export interface MixerInput {
  presetId: string;
  batches: number;
  readyMinutes?: number;
  presets?: MixerPreset[];
}

export interface MixerResult {
  presetId: string;
  name: string;
  batches: number;
  readyMinutes: number;
  /** Время готовности одной партии в секундах. */
  readySeconds: number;
  /** Время готовности всех партий подряд. */
  totalSeconds: number;
  ingredients: { item: string; amount: number }[];
  note: string;
}

export function calculateMixer(input: MixerInput): MixerResult {
  const presets = input.presets && input.presets.length ? input.presets : DEFAULT_MIXER_PRESETS;
  const preset = presets.find((p) => p.id === input.presetId) || presets[presets.length - 1];
  const batches = Math.max(1, clampPositiveInt(input.batches) || 1);
  const readyMinutes = Math.max(1, Math.round(input.readyMinutes ?? preset.readyMinutes));
  const readySeconds = readyMinutes * 60;
  return {
    presetId: preset.id,
    name: preset.name,
    batches,
    readyMinutes,
    readySeconds,
    totalSeconds: readySeconds * batches,
    ingredients: preset.ingredients.map((i) => ({ item: i.item, amount: i.amount * batches })),
    note: preset.note,
  };
}
