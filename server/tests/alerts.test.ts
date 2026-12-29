import { describe, expect, it } from 'vitest';
import { AlertThrottle } from '../src/modules/alerts/alert-throttle';

describe('AlertThrottle (антиспам Smart Alarm)', () => {
  it('пропускает первое срабатывание и блокирует повторы в кулдауне', () => {
    const throttle = new AlertThrottle();
    const t0 = 1_000_000;
    expect(throttle.shouldAlert('srv:alarm1', 60, t0)).toBe(true);
    expect(throttle.shouldAlert('srv:alarm1', 60, t0 + 30_000)).toBe(false);
    expect(throttle.shouldAlert('srv:alarm1', 60, t0 + 59_999)).toBe(false);
    expect(throttle.shouldAlert('srv:alarm1', 60, t0 + 60_000)).toBe(true);
  });

  it('кулдаун свой у каждого устройства', () => {
    const throttle = new AlertThrottle();
    const t0 = 2_000_000;
    expect(throttle.shouldAlert('srv:perimeter', 60, t0)).toBe(true);
    expect(throttle.shouldAlert('srv:vault', 60, t0 + 1000)).toBe(true);
    expect(throttle.shouldAlert('srv:perimeter', 60, t0 + 1000)).toBe(false);
  });

  it('с нулевым кулдауном пропускает всё и умеет сбрасываться', () => {
    const throttle = new AlertThrottle();
    expect(throttle.shouldAlert('a', 0, 100)).toBe(true);
    expect(throttle.shouldAlert('a', 0, 100)).toBe(true);
    throttle.reset('a');
    expect(throttle.shouldAlert('a', 100, 100)).toBe(true);
  });
});
