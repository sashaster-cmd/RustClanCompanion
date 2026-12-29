import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Crosshair, History, Plus, Power, Trash2, Zap } from 'lucide-react';
import type { TurretActionDto, TurretGroupDto } from '@shared/types';
import type { PageProps } from './types';
import { Badge, Card, Field, btnDanger, btnGhost, btnPrimary, formatDateTime, inputCls, Spinner } from '../components/ui';

export function TurretsPage({ client, user, server, notify, reloadKey }: PageProps) {
  const [groups, setGroups] = useState<TurretGroupDto[]>([]);
  const [actions, setActions] = useState<TurretActionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', ids: '' });
  const isAdmin = user.role === 'admin';

  const load = useCallback(async () => {
    try {
      const [g, a] = await Promise.all([client.listGroups(server.id), client.listActions(server.id)]);
      setGroups(g);
      setActions(a);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось загрузить турели.');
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

  const parseIds = (text: string): number[] =>
    text
      .split(/[\s,;]+/)
      .map((x) => Number(x.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

  const addGroup = async (e: FormEvent) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) return;
    setBusy('add');
    try {
      await client.saveGroup(server.id, { name, switchEntityIds: parseIds(form.ids) });
      setForm({ name: '', ids: '' });
      notify('ok', 'Группа турелей сохранена.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось сохранить группу.');
    } finally {
      setBusy(null);
    }
  };

  const removeGroup = async (g: TurretGroupDto) => {
    if (!window.confirm(`Удалить группу «${g.name}»? Лог нажатий останется.`)) return;
    setBusy(`del-${g.id}`);
    try {
      await client.deleteGroup(server.id, g.id);
      notify('ok', 'Группа удалена.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось удалить группу.');
    } finally {
      setBusy(null);
    }
  };

  const trigger = async (g: TurretGroupDto, action: 'on' | 'off') => {
    setBusy(`trig-${g.id}`);
    try {
      const res = await client.triggerTurrets(server.id, g.id, action);
      notify(res.ok ? 'ok' : 'error', res.message);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Команда не отправилась.');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-slate-400">
        <Spinner /> Загружаю турели…
      </div>
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <Card
          title={
            <>
              <Crosshair size={18} className="text-rust-accent" /> Группы турелей
            </>
          }
          actions={<Badge tone="orange">{groups.length}</Badge>}
        >
          <p className="mb-3 text-xs leading-relaxed text-slate-400">
            Группа — это один или несколько Smart Switch, которые включают турели. Нажатие отправляет официальную команду Rust+ <span className="font-mono">setEntityValue(true)</span> на каждый переключатель. Кто и когда нажал, статус ответа сервера — в логе ниже.
          </p>
          {groups.length === 0 ? (
            <p className="rounded-xl border border-dashed border-rust-line p-5 text-center text-sm text-slate-400">Групп пока нет. Админ добавляет их справа.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {groups.map((g) => (
                <div key={g.id} className="rounded-xl border border-rust-line bg-black/20 p-4">
                  <div className="mb-1 flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold">{g.name}</h3>
                      <p className="text-xs text-slate-400">Smart Switch: {g.switchEntityIds.length ? g.switchEntityIds.join(', ') : 'не назначены'}</p>
                    </div>
                    <Badge tone={g.switchEntityIds.length ? 'green' : 'red'}>{g.switchEntityIds.length ? 'готова' : 'пустая'}</Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className={btnPrimary} onClick={() => void trigger(g, 'on')} disabled={busy !== null || !g.switchEntityIds.length}>
                      {busy === `trig-${g.id}` ? <Spinner size={14} /> : <Power size={15} />} Включить турели
                    </button>
                    <button type="button" className={btnGhost} onClick={() => void trigger(g, 'off')} disabled={busy !== null || !g.switchEntityIds.length}>
                      <Zap size={14} /> Выключить
                    </button>
                    {isAdmin ? (
                      <button type="button" className={btnGhost} onClick={() => void removeGroup(g)} disabled={busy !== null} aria-label="Удалить группу">
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={
            <>
              <History size={18} className="text-rust-accent" /> Лог нажатий
            </>
          }
          actions={<Badge tone="slate">{actions.length}</Badge>}
        >
          {actions.length === 0 ? (
            <p className="text-sm text-slate-400">Пока никто не включал турели.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-rust-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/5 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Время</th>
                    <th className="px-3 py-2">Группа</th>
                    <th className="px-3 py-2">Кто</th>
                    <th className="px-3 py-2">Команда</th>
                    <th className="px-3 py-2">Статус</th>
                    <th className="px-3 py-2">Ответ сервера</th>
                  </tr>
                </thead>
                <tbody>
                  {actions.map((a) => (
                    <tr key={a.id} className="border-t border-rust-line">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-300">{formatDateTime(a.createdAt)}</td>
                      <td className="px-3 py-2 font-semibold">{a.groupName || '—'}</td>
                      <td className="px-3 py-2">{a.actor}</td>
                      <td className="px-3 py-2">
                        <Badge tone={a.action === 'on' ? 'orange' : 'slate'}>{a.action === 'on' ? 'включить' : 'выключить'}</Badge>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={a.status === 'ok' ? 'green' : a.status === 'timeout' ? 'yellow' : 'red'}>
                          {a.status === 'ok' ? 'успех' : a.status === 'timeout' ? 'таймаут' : 'ошибка'}
                        </Badge>
                      </td>
                      <td className="max-w-[280px] px-3 py-2 text-xs text-slate-400">{a.detail}</td>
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
          <Card title={<><Plus size={18} className="text-rust-accent" /> Новая группа</>}>
            <form onSubmit={addGroup} className="space-y-3">
              <Field label="Название группы">
                <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Турели у входа" />
              </Field>
              <Field label="Entity ID Smart Switch" hint="Через запятую или пробел. Все переключатели группы нажмутся по очереди через очередь команд.">
                <input className={inputCls} value={form.ids} onChange={(e) => setForm({ ...form, ids: e.target.value })} placeholder="2001, 2002" />
              </Field>
              {parseIds(form.ids).length ? <p className="text-[11px] text-slate-400">Распознано переключателей: {parseIds(form.ids).length}</p> : null}
              <button type="submit" className={`${btnPrimary} w-full`} disabled={busy !== null || !form.name.trim()}>
                {busy === 'add' ? <Spinner size={14} /> : <Plus size={15} />} Сохранить группу
              </button>
            </form>
          </Card>
        ) : null}
        <Card title={<>Правила безопасности</>}>
          <ul className="list-inside list-disc space-y-2 text-xs leading-relaxed text-slate-400">
            <li>Только официальный Smart Switch через Rust+ WebSocket. Никаких инъекций, макросов и чтения памяти.</li>
            <li>Команды идут через общую очередь с интервалом: если нажать десять раз подряд, Rust+ не заблокирует соединение.</li>
            <li>Ошибка или таймаут команды не скрывается: она попадает в лог со статусом «ошибка» или «таймаут».</li>
            <li>Турели включаются и из Telegram: кнопка в уведомлении о тревоге и команда /turrets.</li>
            <li>Выключать турели может любой участник — если хочешь ограничить, не давай роль участника.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
