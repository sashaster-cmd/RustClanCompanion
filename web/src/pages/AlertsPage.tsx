import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { BellRing, Check, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import type { AlertDto, DeviceDto, TurretGroupDto } from '@shared/types';
import type { PageProps } from './types';
import { Badge, Card, Field, btnGhost, btnPrimary, formatDateTime, inputCls, Spinner } from '../components/ui';

const KIND_LABEL: Record<string, string> = { alarm: 'Smart Alarm', switch: 'Smart Switch', storage: 'Storage Monitor' };

export function AlertsPage({ client, user, server, notify, reloadKey }: PageProps) {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [alerts, setAlerts] = useState<AlertDto[]>([]);
  const [groups, setGroups] = useState<TurretGroupDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ entityId: '', kind: 'alarm', name: '', cooldownSeconds: '60', turretGroupId: '' });
  const isAdmin = user.role === 'admin';

  const load = useCallback(async () => {
    try {
      const [d, a, g] = await Promise.all([
        client.listDevices(server.id),
        client.listAlerts(server.id),
        client.listGroups(server.id),
      ]);
      setDevices(d);
      setAlerts(a);
      setGroups(g);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось загрузить тревоги.');
    } finally {
      setLoading(false);
    }
  }, [client, server.id, notify]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const alarms = useMemo(() => devices.filter((d) => d.kind === 'alarm'), [devices]);
  const unack = alerts.filter((a) => !a.acknowledged).length;

  const addDevice = async (e: FormEvent) => {
    e.preventDefault();
    const entityId = Number(form.entityId);
    if (!Number.isFinite(entityId) || entityId <= 0) {
      notify('error', 'Entity ID должен быть положительным числом.');
      return;
    }
    setBusy('add-device');
    try {
      await client.saveDevice(server.id, {
        entityId,
        kind: form.kind,
        name: form.name.trim(),
        enabled: true,
        cooldownSeconds: Number(form.cooldownSeconds) || 60,
        turretGroupId: form.turretGroupId || null,
      });
      setForm({ entityId: '', kind: 'alarm', name: '', cooldownSeconds: '60', turretGroupId: '' });
      notify('ok', 'Устройство сохранено. Подписка на Rust+ обновлена.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось сохранить устройство.');
    } finally {
      setBusy(null);
    }
  };

  const toggleDevice = async (d: DeviceDto) => {
    setBusy(`toggle-${d.id}`);
    try {
      await client.saveDevice(server.id, {
        id: d.id,
        entityId: d.entityId,
        kind: d.kind,
        name: d.name,
        enabled: !d.enabled,
        cooldownSeconds: d.cooldownSeconds,
        turretGroupId: d.turretGroupId,
      });
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось изменить устройство.');
    } finally {
      setBusy(null);
    }
  };

  const removeDevice = async (d: DeviceDto) => {
    if (!window.confirm(`Удалить устройство «${d.name || d.entityId}»? История тревог останется.`)) return;
    setBusy(`del-${d.id}`);
    try {
      await client.deleteDevice(server.id, d.id);
      notify('ok', 'Устройство удалено.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось удалить устройство.');
    } finally {
      setBusy(null);
    }
  };

  const checkDevice = async (d: DeviceDto) => {
    setBusy(`check-${d.id}`);
    try {
      const updated = await client.checkDevice(server.id, d.id);
      notify('ok', `Ответ Rust+ получен: «${updated.name || updated.entityId}» ${updated.value ? 'включён' : 'выключен'}.`);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Устройство не ответило.');
    } finally {
      setBusy(null);
    }
  };

  const ack = async (a: AlertDto) => {
    setBusy(`ack-${a.id}`);
    try {
      await client.ackAlert(server.id, a.id);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось подтвердить тревогу.');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-slate-400">
        <Spinner /> Загружаю устройства и тревоги…
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-4">
        <Card
          title={
            <>
              <BellRing size={18} className="text-rust-accent" /> Тревоги
            </>
          }
          actions={
            <>
              {unack > 0 ? <Badge tone="red">неподтверждённых: {unack}</Badge> : <Badge tone="green">всё спокойно</Badge>}
              <button type="button" className={btnGhost} onClick={() => void load()}>
                <RefreshCw size={14} /> Обновить
              </button>
            </>
          }
        >
          <p className="mb-3 text-xs leading-relaxed text-slate-400">
            Источник тревоги — только срабатывание Smart Alarm через официальный Rust+ (значение <span className="font-mono">true</span>). Повторы в пределах кулдауна устройства гасятся. В Telegram уходит сообщение с кнопкой «Включить турели».
          </p>
          {alerts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-rust-line p-5 text-center text-sm text-slate-400">
              Тревог пока нет. Сработает Smart Alarm — появится здесь и придёт в Telegram.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-rust-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/5 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Время</th>
                    <th className="px-3 py-2">Устройство</th>
                    <th className="px-3 py-2">Статус</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {alerts.map((a) => (
                    <tr key={a.id} className={`border-t border-rust-line ${a.acknowledged ? 'opacity-60' : 'bg-red-500/[0.04]'}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-300">{formatDateTime(a.createdAt)}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold">{a.deviceName}</div>
                        <div className="text-[11px] text-slate-400">entity {a.entityId}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {a.acknowledged ? <Badge tone="slate">подтверждена</Badge> : <Badge tone="red">новая тревога</Badge>}
                          {a.notified ? <Badge tone="blue">Telegram отправлен</Badge> : <Badge tone="slate">без Telegram</Badge>}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!a.acknowledged ? (
                          <button type="button" className={btnGhost} onClick={() => void ack(a)} disabled={busy !== null}>
                            {busy === `ack-${a.id}` ? <Spinner size={13} /> : <Check size={14} />} Понял
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={<>Устройства Rust+</>} actions={<Badge tone="slate">{devices.length}</Badge>}>
          <p className="mb-3 text-xs leading-relaxed text-slate-400">
            Entity ID — из игры: нажми <span className="font-mono">E</span> на Smart Alarm / Smart Switch и посмотри ID устройства в Rust+. Storage Monitor подключается для состояния, но тревоги MVP идут только с Alarm.
          </p>
          {devices.length === 0 ? (
            <p className="rounded-xl border border-dashed border-rust-line p-4 text-sm text-slate-400">Устройств пока нет. Админ добавляет их справа.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-rust-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/5 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Название</th>
                    <th className="px-3 py-2">Тип</th>
                    <th className="px-3 py-2">Entity ID</th>
                    <th className="px-3 py-2">Кулдаун</th>
                    <th className="px-3 py-2">Статус</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => (
                    <tr key={d.id} className="border-t border-rust-line">
                      <td className="px-3 py-2">
                        <div className="font-semibold">{d.name || 'Без названия'}</div>
                        {d.turretGroupId ? (
                          <div className="text-[11px] text-slate-400">Турели: {groups.find((g) => g.id === d.turretGroupId)?.name || 'группа'}</div>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={d.kind === 'alarm' ? 'orange' : d.kind === 'switch' ? 'blue' : 'slate'}>{KIND_LABEL[d.kind]}</Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{d.entityId}</td>
                      <td className="px-3 py-2 text-xs">{d.kind === 'alarm' ? `${d.cooldownSeconds} с` : '—'}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {d.enabled ? <Badge tone="green">вкл</Badge> : <Badge tone="slate">выкл</Badge>}
                          {d.online === false ? <Badge tone="red">нет связи</Badge> : null}
                          {typeof d.value === 'boolean' ? <Badge tone={d.value ? 'yellow' : 'slate'}>{d.value ? 'включено' : 'выключено'}</Badge> : null}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <button type="button" className={btnGhost} onClick={() => void checkDevice(d)} disabled={busy !== null} title="Запросить getEntityInfo у Rust+">
                            {busy === `check-${d.id}` ? <Spinner size={13} /> : <RefreshCw size={13} />} Проверить
                          </button>
                          {isAdmin ? (
                            <>
                              <button type="button" className={btnGhost} onClick={() => void toggleDevice(d)} disabled={busy !== null}>
                                {d.enabled ? 'Выключить' : 'Включить'}
                              </button>
                              <button type="button" className={btnGhost} onClick={() => void removeDevice(d)} disabled={busy !== null} aria-label="Удалить устройство">
                                <Trash2 size={14} />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4">
        {isAdmin ? (
          <Card title={<><Plus size={18} className="text-rust-accent" /> Добавить устройство</>}>
            <form onSubmit={addDevice} className="space-y-3">
              <Field label="Entity ID" hint="Число из Rust+ (нажми E на устройстве в игре).">
                <input className={inputCls} inputMode="numeric" value={form.entityId} onChange={(e) => setForm({ ...form, entityId: e.target.value })} placeholder="1001" />
              </Field>
              <Field label="Тип">
                <select className={inputCls} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                  <option value="alarm">Smart Alarm (тревога рейда)</option>
                  <option value="switch">Smart Switch (тут можно включать группы турелей)</option>
                  <option value="storage">Storage Monitor (только статус)</option>
                </select>
              </Field>
              <Field label="Название">
                <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Внешний периметр / Шкаф" />
              </Field>
              {form.kind === 'alarm' ? (
                <>
                  <Field label="Кулдаун, секунд" hint="Повторные срабатывания в этом окне не создают новую тревогу.">
                    <input className={inputCls} inputMode="numeric" value={form.cooldownSeconds} onChange={(e) => setForm({ ...form, cooldownSeconds: e.target.value })} />
                  </Field>
                  <Field label="Турели для кнопки в Telegram">
                    <select className={inputCls} value={form.turretGroupId} onChange={(e) => setForm({ ...form, turretGroupId: e.target.value })}>
                      <option value="">— все группы (до 5) —</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              ) : null}
              <button type="submit" className={`${btnPrimary} w-full`} disabled={busy !== null || !form.entityId}>
                {busy === 'add-device' ? <Spinner size={14} /> : <Plus size={15} />} Сохранить устройство
              </button>
            </form>
          </Card>
        ) : (
          <Card title={<><ShieldAlert size={18} className="text-rust-accent" /> Права участника</>}>
            <p className="text-sm leading-relaxed text-slate-300">
              Ты можешь подтверждать тревоги, проверять устройства, включать турели, ставить метки и таймеры. Добавлять устройства и менять серверы может только админ.
            </p>
          </Card>
        )}
        <Card title={<>Как это работает</>}>
          <ul className="list-inside list-disc space-y-2 text-xs leading-relaxed text-slate-400">
            <li>Соединение с Rust+ держит один менеджер на сервер: авто-реконнект и очередь команд с интервалом (защита от rate-limit).</li>
            <li>Алерт приходит с сервера через официальный WebSocket, когда Smart Alarm сработал. Память игры не читается.</li>
            <li>Границы MVP: тревоги только с Alarm. Датчики дверей и камеры — вне скоупа.</li>
            <li>Турели включаются только через Smart Switch командой Rust+ setEntityValue(true). Каждое нажатие пишется в лог.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
