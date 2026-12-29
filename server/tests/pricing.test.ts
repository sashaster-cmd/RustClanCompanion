import { describe, expect, it } from 'vitest';
import { average, classifyPrice, evaluateOffer, formatDeviation, median, PRICE_THRESHOLDS } from '../../shared/src/pricing';

const HOUR = 3600 * 1000;
const NOW = 10_000 * HOUR;

function samples(prices: number[], ageHours = 1) {
  return prices.map((p) => ({ unitPrice: p, quantity: 1, capturedAt: NOW - ageHours * HOUR }));
}

describe('pricing (упрощённая оценка цен вендингов)', () => {
  it('медиана и среднее считаются корректно', () => {
    expect(median([10, 20, 30])).toBe(20);
    expect(median([10, 20, 30, 40])).toBe(25);
    expect(median([5, 5, 5, 100])).toBe(5);
    expect(median([])).toBeNull();
    expect(average([10, 20, 30])).toBe(20);
    expect(average([0, -5])).toBeNull();
  });

  it('пороги отклонения соответствуют ТЗ', () => {
    expect(PRICE_THRESHOLDS).toMatchObject({ veryCheap: -20, cheap: -8, expensive: 8, veryExpensive: 25 });
    const m = 100;
    expect(classifyPrice(75, m, 10, 5).verdict).toBe('very-cheap'); // -25%
    expect(classifyPrice(80, m, 10, 5).verdict).toBe('very-cheap'); // -20%
    expect(classifyPrice(81, m, 10, 5).verdict).toBe('cheap'); // -19%
    expect(classifyPrice(92, m, 10, 5).verdict).toBe('cheap'); // -8%
    expect(classifyPrice(92.1, m, 10, 5).verdict).toBe('normal'); // -7.9%
    expect(classifyPrice(107.9, m, 10, 5).verdict).toBe('normal');
    expect(classifyPrice(108, m, 10, 5).verdict).toBe('expensive'); // +8%
    expect(classifyPrice(125, m, 10, 5).verdict).toBe('expensive'); // +25%
    expect(classifyPrice(126, m, 10, 5).verdict).toBe('very-expensive');
  });

  it('мало данных — «Недостаточно данных», без догадок', () => {
    const res = evaluateOffer({ unitPrice: 50, quantity: 1, samples: samples([100, 100]), windowHours: 12, now: NOW, minSamples: 5 });
    expect(res.verdict).toBe('insufficient');
    expect(res.deviationPct).toBeNull();
    expect(res.label).toBe('Недостаточно данных');
    const empty = evaluateOffer({ unitPrice: 50, quantity: 1, samples: [], windowHours: 12, now: NOW });
    expect(empty.verdict).toBe('insufficient');
    expect(empty.median).toBeNull();
  });

  it('отклонение считается от медианы за окно и только по актуальным сэмплам', () => {
    const list = [
      ...samples([90, 100, 100, 110, 200], 2),
      ...samples([1, 1, 1, 1, 1], 20), // старше окна 12 часов — не учитывается
    ];
    const res = evaluateOffer({ unitPrice: 83, quantity: 1, samples: list, windowHours: 12, now: NOW, minSamples: 5 });
    expect(res.median).toBe(100);
    expect(res.sampleCount).toBe(5);
    expect(res.deviationPct).toBe(-17);
    expect(res.verdict).toBe('cheap');
    expect(formatDeviation(res.deviationPct)).toBe('−17% от медианы');
  });

  it('оптовые предложения помечаются, цена за единицу учитывает количество', () => {
    const res = evaluateOffer({ unitPrice: 40, quantity: 10, samples: samples([100, 100, 100, 100, 100]), windowHours: 12, now: NOW });
    expect(res.wholesale).toBe(true);
    expect(res.verdict).toBe('very-cheap');
    expect(res.deviationPct).toBe(-60);
  });

  it('форматирование отклонения', () => {
    expect(formatDeviation(12.4)).toBe('+12% от медианы');
    expect(formatDeviation(0)).toBe('0% от медианы');
    expect(formatDeviation(null)).toBe('—');
  });
});
