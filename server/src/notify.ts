import type { AlertDto } from '@shared/types';

export interface AlertButtonGroup {
  id: string;
  name: string;
}

/** Канал уведомлений (Telegram или заглушка). */
export interface Notifier {
  notifyAlert(alert: AlertDto, groups: AlertButtonGroup[]): Promise<void>;
}

/** Заглушка: если Telegram не настроен, приложение продолжает работать. */
export class NullNotifier implements Notifier {
  async notifyAlert(): Promise<void> {}
}
