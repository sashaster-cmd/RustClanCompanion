import { describe, expect, it } from 'vitest';
import {
  buildFurnaceLayout,
  calculateFurnace,
  calculateMixer,
  DEFAULT_MIXER_PRESETS,
  FURNACES,
  formatDuration,
} from '../../shared/src/smelting';

describe('Калькулятор печей', () => {
  it('обычная печь: 10 Metal Ore = 2 волны по 5 слотов, 6.6 сек, дерево 4', () => {
    const res = calculateFurnace({ furnace: 'furnace', ore: 'metal', amount: 10 });
    expect(res.waves).toBe(2);
    expect(res.smeltSeconds).toBeCloseTo(6.6, 5);
    expect(res.fuelUnits).toBe(4);
    expect(res.oreSlots).toBe(5);
    expect(res.output).toBe(10);
    expect(res.lastWaveOre).toBe(5);
  });

  it('дерево считается по времени плавки: 2 сек на единицу', () => {
    // 100 Metal Ore: 20 волн * 3.3 = 66 сек → 33 дерева
    const res = calculateFurnace({ furnace: 'furnace', ore: 'metal', amount: 100 });
    expect(res.smeltSeconds).toBeCloseTo(66, 5);
    expect(res.fuelUnits).toBe(33);
    expect(res.estimatedCharcoal).toBe(25);
    expect(res.lastWaveOre).toBe(5);
  });

  it('большая печь быстрее и вмещает больше', () => {
    const big = calculateFurnace({ furnace: 'large_furnace', ore: 'hqm', amount: 17 });
    expect(FURNACES.large_furnace.oreSlots).toBe(16);
    expect(big.waves).toBe(2);
    expect(big.smeltSeconds).toBeCloseTo(2.6, 5);
    expect(big.fuelUnits).toBe(2);
    expect(big.lastWaveOre).toBe(1);
  });

  it('электрическая печь не требует топлива', () => {
    const electric = calculateFurnace({ furnace: 'electric_furnace', ore: 'sulfur', amount: 12 });
    expect(electric.oreSlots).toBe(5);
    expect(electric.waves).toBe(3);
    expect(electric.smeltSeconds).toBe(3);
    expect(electric.fuelUnits).toBe(0);
    expect(electric.estimatedCharcoal).toBe(0);
  });

  it('нулевое/отрицательное количество не ломает расчёт', () => {
    const zero = calculateFurnace({ furnace: 'furnace', ore: 'metal', amount: 0 });
    expect(zero.waves).toBe(0);
    expect(zero.smeltSeconds).toBe(0);
    expect(zero.fuelUnits).toBe(0);
    const negative = calculateFurnace({ furnace: 'furnace', ore: 'metal', amount: -10 });
    expect(negative.amount).toBe(0);
  });

  it('раскладка по слотам: руда разложена ровно, в обычной печи есть слот под дерево', () => {
    const layout = buildFurnaceLayout({ furnace: 'furnace', ore: 'metal', amount: 7 });
    const ore = layout.filter((s) => s.content === 'ore');
    const fuel = layout.filter((s) => s.content === 'fuel');
    expect(ore.length).toBe(5);
    expect(ore.map((s) => s.amount).sort((a, b) => a - b)).toEqual([1, 1, 1, 2, 2]);
    expect(fuel.length).toBe(1);
    expect(layout.length).toBe(6);
    const electric = buildFurnaceLayout({ furnace: 'electric_furnace', ore: 'sulfur', amount: 2 });
    expect(electric.filter((s) => s.content === 'fuel').length).toBe(0);
    expect(electric.filter((s) => s.content === 'ore').length).toBe(2);
  });

  it('форматирование длительности', () => {
    expect(formatDuration(30)).toBe('30 сек');
    expect(formatDuration(90)).toBe('1 мин 30 сек');
    expect(formatDuration(3720)).toBe('1 ч 2 мин');
  });
});

describe('Калькулятор миксера', () => {
  it('умножает ингредиенты и время на число партий', () => {
    const res = calculateMixer({ presetId: 'ore-tea', batches: 3 });
    expect(res.batches).toBe(3);
    expect(res.readyMinutes).toBe(10);
    expect(res.totalSeconds).toBe(1800);
    expect(res.ingredients.reduce((sum, i) => sum + i.amount, 0)).toBe(27);
  });

  it('своё время готовности и кастомные пресеты', () => {
    const res = calculateMixer({
      presetId: 'custom',
      batches: 2,
      readyMinutes: 7,
      presets: [{ id: 'custom', name: 'Мой чай', readyMinutes: 5, ingredients: [{ item: 'Berry', amount: 2 }], note: '' }],
    });
    expect(res.readyMinutes).toBe(7);
    expect(res.totalSeconds).toBe(840);
    expect(res.ingredients).toEqual([{ item: 'Berry', amount: 4 }]);
  });

  it('неизвестный пресет падает на последний (своя смесь), партии минимум 1', () => {
    const res = calculateMixer({ presetId: 'nope', batches: 0 });
    expect(res.presetId).toBe(DEFAULT_MIXER_PRESETS[DEFAULT_MIXER_PRESETS.length - 1].id);
    expect(res.batches).toBe(1);
  });
});
