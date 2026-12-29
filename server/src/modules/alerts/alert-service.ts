import { query } from '../../db/pool';
import { AlertThrottle } from './alert-throttle';
import type { AlertDto, DeviceDto, TurretGroupDto } from '@shared/types';
import type { EntityChangedPayload } from '../../rustplus/types';
import type { Notifier } from '../../notify';

interface DeviceRow {
  id: string;
  server_id: string;
  entity_id: string;
  kind: 'alarm' | 'switch' | 'storage';
  name: string;
  enabled: boolean;
  cooldown_seconds: number;
  turret_group_id: string | null;
}

interface AlertRow {
  id: string;
  server_id: string;
  device_id: string | null;
  device_name: string;
  entity_id: string;
  message: string;
  notified: boolean;
  acknowledged: boolean;
  created_at: Date;
}

export function mapAlert(row: AlertRow): AlertDto {
  return {
    id: row.id,
    serverId: row.server_id,
    deviceId: row.device_id,
    deviceName: row.device_name,
    entityId: Number(row.entity_id),
    message: row.message,
    createdAt: new Date(row.created_at).toISOString(),
    notified: row.notified,
    acknowledged: row.acknowledged,
  };
}

export interface AlertServiceOptions {
  throttle?: AlertThrottle;
  notifier?: Notifier;
  onAlert?: (alert: AlertDto) => void;
}

/**
 * Модуль 1: алерты только по срабатыванию Smart Alarm (значение true).
 * Создаёт запись в истории, применяет кулдаун и отправляет уведомление в Telegram.
 */
export class AlertService {
  private throttle: AlertThrottle;
  private notifier?: Notifier;
  private onAlert?: (alert: AlertDto) => void;

  constructor(options: AlertServiceOptions = {}) {
    this.throttle = options.throttle ?? new AlertThrottle();
    this.notifier = options.notifier;
    this.onAlert = options.onAlert;
  }

  setNotifier(notifier: Notifier): void {
    this.notifier = notifier;
  }

  setOnAlert(handler: (alert: AlertDto) => void): void {
    this.onAlert = handler;
  }

  /** Обработка entityChanged от Rust+: обновляет состояние устройства и шлёт алерт при тревоге. */
  async handleEntityChanged(serverId: string, changed: EntityChangedPayload): Promise<AlertDto | null> {
    const entityId = Number(changed.entityId);
    if (!entityId) return null;
    const { rows } = await query<DeviceRow>(
      `SELECT id, server_id, entity_id, kind, name, enabled, cooldown_seconds, turret_group_id
       FROM devices WHERE server_id = $1 AND entity_id = $2`,
      [serverId, entityId],
    );
    const device = rows[0];
    if (!device) return null;
    const value = changed.payload?.value;
    if (typeof value === 'boolean') {
      await query('UPDATE devices SET value = $1, online = TRUE, updated_at = now() WHERE id = $2', [value, device.id]).catch(() => undefined);
    }
    if (device.kind !== 'alarm' || !device.enabled) return null;
    // Smart Alarm в Rust+ присылает true в момент срабатывания.
    if (value !== true) return null;
    const deviceKey = `${serverId}:${device.id}`;
    if (!this.throttle.shouldAlert(deviceKey, device.cooldown_seconds)) return null;

    const name = device.name || `Smart Alarm #${entityId}`;
    const message = 'Сработал Smart Alarm — возможен рейд.';
    const inserted = await query<AlertRow>(
      `INSERT INTO alerts (server_id, device_id, device_name, entity_id, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, server_id, device_id, device_name, entity_id, message, notified, acknowledged, created_at`,
      [serverId, device.id, name, entityId, message],
    );
    let alert = mapAlert(inserted.rows[0]);

    if (this.notifier) {
      try {
        const groups = await this.groupsForAlert(serverId, device.turret_group_id);
        await this.notifier.notifyAlert(alert, groups);
        const updated = await query<AlertRow>('UPDATE alerts SET notified = TRUE WHERE id = $1 RETURNING *', [alert.id]);
        if (updated.rows[0]) alert = mapAlert(updated.rows[0]);
      } catch (error) {
        console.error('[alerts] не удалось отправить уведомление:', error instanceof Error ? error.message : error);
      }
    }
    this.onAlert?.(alert);
    return alert;
  }

  private async groupsForAlert(serverId: string, linkedGroupId: string | null): Promise<{ id: string; name: string }[]> {
    if (linkedGroupId) {
      const { rows } = await query<{ id: string; name: string }>(
        'SELECT id, name FROM turret_groups WHERE id = $1 AND server_id = $2',
        [linkedGroupId, serverId],
      );
      if (rows.length) return rows;
    }
    const { rows } = await query<{ id: string; name: string }>(
      'SELECT id, name FROM turret_groups WHERE server_id = $1 ORDER BY created_at ASC LIMIT 5',
      [serverId],
    );
    return rows;
  }

  async listAlerts(serverId: string, limit = 100): Promise<AlertDto[]> {
    const { rows } = await query<AlertRow>(
      'SELECT * FROM alerts WHERE server_id = $1 ORDER BY created_at DESC LIMIT $2',
      [serverId, Math.min(500, Math.max(1, limit))],
    );
    return rows.map(mapAlert);
  }

  async acknowledge(serverId: string, alertId: string): Promise<boolean> {
    const res = await query('UPDATE alerts SET acknowledged = TRUE WHERE id = $1 AND server_id = $2', [alertId, serverId]);
    return (res.rowCount ?? 0) > 0;
  }
}

export function mapDevice(row: {
  id: string;
  server_id: string;
  entity_id: string;
  kind: 'alarm' | 'switch' | 'storage';
  name: string;
  enabled: boolean;
  cooldown_seconds: number;
  turret_group_id: string | null;
  online: boolean | null;
  value: boolean | null;
  created_at: Date;
}): DeviceDto {
  return {
    id: row.id,
    serverId: row.server_id,
    entityId: Number(row.entity_id),
    kind: row.kind,
    name: row.name,
    enabled: row.enabled,
    cooldownSeconds: row.cooldown_seconds,
    turretGroupId: row.turret_group_id,
    online: row.online,
    value: row.value,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export type { TurretGroupDto };
