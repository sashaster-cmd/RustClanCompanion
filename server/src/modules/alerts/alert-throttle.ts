/**
 * Антиспам срабатываний Smart Alarm: на каждое устройство свой кулдаун.
 * Дебаунс и кулдаун объединены: повторное срабатывание в окне игнорируется.
 */
export class AlertThrottle {
  private lastFired = new Map<string, number>();

  shouldAlert(deviceKey: string, cooldownSeconds: number, now: number = Date.now()): boolean {
    const cooldownMs = Math.max(0, Math.floor(cooldownSeconds)) * 1000;
    const last = this.lastFired.get(deviceKey);
    if (last !== undefined && now - last < cooldownMs) return false;
    this.lastFired.set(deviceKey, now);
    return true;
  }

  reset(deviceKey?: string): void {
    if (deviceKey === undefined) this.lastFired.clear();
    else this.lastFired.delete(deviceKey);
  }
}
