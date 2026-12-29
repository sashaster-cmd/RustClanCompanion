import type { PriceVerdict } from './types';

/** Пороговые значения отклонения цены от медианы, в процентах. */
export const PRICE_THRESHOLDS = {
  veryCheap: -20,
  cheap: -8,
  expensive: 8,
  veryExpensive: 25,
} as const;

export interface PriceSample {
  /** Цена за одну единицу товара. */
  unitPrice: number;
  /** Количество товара в предложении. */
  quantity: number;
  capturedAt: number;
}

export interface OfferEvaluation {
  verdict: PriceVerdict;
  deviationPct: number | null;
  median: number | null;
  average: number | null;
  sampleCount: number;
  wholesale: boolean;
  label: string;
}

export function median(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (!clean.length) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

export function average(values: number[]): number | null {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0);
  if (!clean.length) return null;
  return clean.reduce((sum, v) => sum + v, 0) / clean.length;
}

/**
 * Классифицирует отклонение цены от медианы.
 * Недостаточно данных — если медианы нет или мало предложений.
 */
export function classifyPrice(
  unitPrice: number,
  medianPrice: number | null,
  sampleCount: number,
  minSamples: number,
): { verdict: PriceVerdict; deviationPct: number | null; label: string } {
  if (!medianPrice || medianPrice <= 0 || sampleCount < minSamples) {
    return { verdict: 'insufficient', deviationPct: null, label: 'Недостаточно данных' };
  }
  const raw = ((unitPrice - medianPrice) / medianPrice) * 100;
  const deviationPct = Math.round(raw * 10) / 10;
  if (deviationPct <= PRICE_THRESHOLDS.veryCheap) {
    return { verdict: 'very-cheap', deviationPct, label: 'Очень выгодно' };
  }
  if (deviationPct <= PRICE_THRESHOLDS.cheap) {
    return { verdict: 'cheap', deviationPct, label: 'Хорошая цена' };
  }
  if (deviationPct < PRICE_THRESHOLDS.expensive) {
    return { verdict: 'normal', deviationPct, label: 'Обычная цена' };
  }
  if (deviationPct <= PRICE_THRESHOLDS.veryExpensive) {
    return { verdict: 'expensive', deviationPct, label: 'Дорого' };
  }
  return { verdict: 'very-expensive', deviationPct, label: 'Очень дорого' };
}

/**
 * Оценивает предложение по выборке цен ЭТОГО ЖЕ сервера за окно.
 * Цена считается за единицу товара; оптовые предложения (quantity > 1) помечаются.
 */
export function evaluateOffer(input: {
  unitPrice: number;
  quantity: number;
  samples: PriceSample[];
  windowHours: number;
  now?: number;
  minSamples?: number;
}): OfferEvaluation {
  const now = input.now ?? Date.now();
  const windowMs = input.windowHours * 3600 * 1000;
  const minSamples = input.minSamples ?? 5;
  const inWindow = input.samples
    .filter((s) => s.capturedAt >= now - windowMs && s.capturedAt <= now && Number.isFinite(s.unitPrice) && s.unitPrice > 0)
    .map((s) => s.unitPrice);
  const med = median(inWindow);
  const avg = average(inWindow);
  const cls = classifyPrice(input.unitPrice, med, inWindow.length, minSamples);
  return {
    verdict: cls.verdict,
    deviationPct: cls.deviationPct,
    median: med,
    average: avg,
    sampleCount: inWindow.length,
    wholesale: input.quantity > 1,
    label: cls.label,
  };
}

/** Цвет для интерфейса по вердикту. */
export function verdictColor(verdict: PriceVerdict): string {
  switch (verdict) {
    case 'very-cheap':
      return '#22c55e';
    case 'cheap':
      return '#4ade80';
    case 'expensive':
      return '#fb923c';
    case 'very-expensive':
      return '#ef4444';
    case 'normal':
      return '#e5e7eb';
    default:
      return '#94a3b8';
  }
}

export function formatDeviation(deviationPct: number | null): string {
  if (deviationPct === null) return '—';
  const rounded = Math.round(deviationPct);
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded)}% от медианы`;
}
