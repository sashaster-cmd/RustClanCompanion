import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, KeyRound, Plus, RefreshCw, Server, Trash2, UserPlus, Users, Wifi } from 'lucide-react';
import type { ServerDto, UserDto } from '@shared/types';
import type { PageProps } from './types';
import { Badge, Card, Field, btnDanger, btnGhost, btnPrimary, formatDateTime, inputCls, Spinner } from '../components/ui';

const STATE_LABEL: Record<string, string> = {
  connected: 'подключён',
  connecting: 'подключается',
  disconnected: 'отключён',
  error: 'ошибка',
};
const STATE_TONE: Record<string, string> = { connected: 'green', connecting: 'yellow', disconnected: 'slate', error: 'red' };

const emptyServerForm = { name: '', host: '', port: '28082', playerId: '', playerToken: '' };

export function SettingsPage({ client, user, notify, reloadKey }: Omit<PageProps, 'server'>) {
  const [servers, setServers] = useState<ServerDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState(emptyServerForm);
  const [showToken, setShowToken] = useState(false);
  const [userForm, setUserForm] = useState({ username: '', password: '', displayName: '', role: 'member' });
  const isAdmin = user.role === 'admin';

  const load = useCallback(async () => {
    try {
      const list = await client.listServers();
      setServers(list);
      if (isAdmin) {
        try {
          setUsers(await client.listUsers());
        } catch {
          setUsers([]);
        }
      }
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось загрузить настройки.');
    } finally {
      setLoading(false);
    }
  }, [client, isAdmin, notify]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    const timer = window.setInterval(() => void load(), 10000);
    return () => window.clearInterval(timer);
  }, [load]);

  const addServer = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('add-server');
    try {
      const port = Number(form.port) || 28082;
      await client.createServer({
        name: form.name.trim(),
        host: form.host.trim(),
        port,
        playerId: form.playerId.trim(),
        playerToken: form.playerToken.trim(),
      });
      setForm(emptyServerForm);
      notify('ok', 'Сервер добавлен. Rust+-соединение запускается.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось добавить сервер.');
    } finally {
      setBusy(null);
    }
  };

  const toggleServer = async (s: ServerDto) => {
    setBusy(`toggle-${s.id}`);
    try {
      await client.updateServer(s.id, { enabled: !s.enabled });
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось изменить сервер.');
    } finally {
      setBusy(null);
    }
  };

  const reconnect = async (s: ServerDto) => {
    setBusy(`recon-${s.id}`);
    try {
      await client.reconnectServer(s.id);
      notify('info', `Переподключаю «${s.name}»…`);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось переподключиться.');
    } finally {
      setBusy(null);
    }
  };

  const removeServer = async (s: ServerDto) => {
    if (!window.confirm(`Удалить сервер «${s.name}» вместе с метками, устройствами и историей?`)) return;
    setBusy(`del-${s.id}`);
    try {
      await client.deleteServer(s.id);
      notify('ok', 'Сервер удалён.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось удалить сервер.');
    } finally {
      setBusy(null);
    }
  };

  const newLinkCode = async (s: ServerDto) => {
    setBusy(`code-${s.id}`);
    try {
      await client.regenerateLinkCode(s.id);
      notify('ok', 'Новый код привязки Telegram готов.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось обновить код.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('ok', 'Скопировано в буфер.');
    } catch {
      notify('error', 'Не удалось скопировать.');
    }
  };

  const addUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('add-user');
    try {
      await client.createUser({
        username: userForm.username.trim(),
        password: userForm.password,
        displayName: userForm.displayName.trim() || undefined,
        role: userForm.role === 'admin' ? 'admin' : 'member',
      });
      setUserForm({ username: '', password: '', displayName: '', role: 'member' });
      notify('ok', 'Участник создан.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось создать участника.');
    } finally {
      setBusy(null);
    }
  };

  const removeUser = async (u: UserDto) => {
    if (!window.confirm(`Удалить пользователя «${u.username}»?`)) return;
    setBusy(`deluser-${u.id}`);
    try {
      await client.deleteUser(u.id);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось удалить пользователя.');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-slate-400">
        <Spinner /> Загружаю настройки…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card
        title={
          <>
            <Server size={18} className="text-rust-accent" /> Серверы Rust+ ({servers.length})
          </>
        }
        actions={
          <button type="button" className={btnGhost} onClick={() => void load()}>
            <RefreshCw size={14} /> Обновить
          </button>
        }
      >
        <p className="mb-3 text-xs leading-relaxed text-slate-400">
          Одна строка = один Rust-сервер и один привязанный игрок. Нужны IP/хост, порт Rust+ (обычно 28082, не игровой!), SteamID64 и playerToken. Как получить токен — см. <span className="font-mono">docs/RUSTPLUS_PAIRING.md</span>. Несколько серверов работают одновременно, у каждого своя очередь команд и авто-реконнект.
        </p>
        {servers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-rust-line p-5 text-center text-sm text-slate-400">
            Серверов пока нет. {isAdmin ? 'Добавь первый справа.' : 'Попроси админа добавить сервер.'}
          </p>
        ) : (
          <div className="space-y-3">
            {servers.map((s) => (
              <div key={s.id} className="rounded-xl border border-rust-line bg-black/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-bold">{s.name}</h3>
                      <Badge tone={STATE_TONE[s.status?.state || 'disconnected']}>
                        <Wifi size={11} /> {STATE_LABEL[s.status?.state || 'disconnected']}
                      </Badge>
                      {!s.enabled ? <Badge tone="slate">выключен</Badge> : null}
                      {s.hasToken ? <Badge tone="green">токен задан</Badge> : <Badge tone="red">нет токена</Badge>}
                    </div>
                    <p className="mt-1 font-mono text-xs text-slate-400">
                      {s.host}:{s.port} · playerId {s.playerId}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      добавлен {formatDateTime(s.createdAt)}
                      {s.status?.lastConnectedAt ? ` · последнее соединение ${formatDateTime(new Date(s.status.lastConnectedAt).toISOString())}` : ''}
                      {s.status?.lastError ? ` · ошибка: ${s.status.lastError}` : ''}
                    </p>
                  </div>
                  {isAdmin ? (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={btnGhost} onClick={() => void reconnect(s)} disabled={busy !== null}>
                        {busy === `recon-${s.id}` ? <Spinner size={13} /> : <RefreshCw size={13} />} Переподключить
                      </button>
                      <button type="button" className={btnGhost} onClick={() => void toggleServer(s)} disabled={busy !== null}>
                        {s.enabled ? 'Выключить' : 'Включить'}
                      </button>
                      <button type="button" className={btnDanger} onClick={() => void removeServer(s)} disabled={busy !== null} aria-label="Удалить сервер">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-rust-line bg-white/[0.03] px-3 py-2 text-xs">
                  <KeyRound size={14} className="text-rust-accent" />
                  <span className="text-slate-400">Код привязки Telegram:</span>
                  <span className="font-mono font-bold text-orange-300">{s.linkCode}</span>
                  <button type="button" className={btnGhost} onClick={() => void copy(`/link ${s.linkCode}`)}>
                    <Copy size={12} /> /link {s.linkCode}
                  </button>
                  {isAdmin ? (
                    <button type="button" className={btnGhost} onClick={() => void newLinkCode(s)} disabled={busy !== null}>
                      Новый код
                    </button>
                  ) : null}
                  <span className="text-slate-500">
                    В Telegram отправь <span className="font-mono">/link {s.linkCode}</span> в нужном чате — туда придут тревоги и таймеры.
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        {isAdmin ? (
          <Card title={<><Plus size={18} className="text-rust-accent" /> Добавить сервер</>}>
            <form onSubmit={addServer} className="space-y-3">
              <Field label="Название">
                <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="EU Main 2x" />
              </Field>
              <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
                <Field label="IP или хост сервера">
                  <input className={inputCls} value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="203.0.113.10" />
                </Field>
                <Field label="Порт Rust+">
                  <input className={inputCls} value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} placeholder="28082" />
                </Field>
              </div>
              <Field label="SteamID64 (playerId)" hint="Твой SteamID64, который привязан к Rust+.">
                <input className={inputCls} value={form.playerId} onChange={(e) => setForm({ ...form, playerId: e.target.value })} placeholder="76561198000000000" />
              </Field>
              <Field label="playerToken" hint="Секрет из привязки Rust+. Хранится на сервере и не отдаётся в списках.">
                <div className="flex gap-2">
                  <input
                    className={inputCls}
                    type={showToken ? 'text' : 'password'}
                    value={form.playerToken}
                    onChange={(e) => setForm({ ...form, playerToken: e.target.value })}
                    placeholder="длинная строка из привязки"
                    autoComplete="off"
                  />
                  <button type="button" className={btnGhost} onClick={() => setShowToken((v) => !v)}>
                    {showToken ? 'Скрыть' : 'Показать'}
                  </button>
                </div>
              </Field>
              <button
                type="submit"
                className={`${btnPrimary} w-full`}
                disabled={busy !== null || !form.name.trim() || !form.host.trim() || !form.playerId.trim() || !form.playerToken.trim()}
              >
                {busy === 'add-server' ? <Spinner size={14} /> : <Plus size={15} />} Добавить и подключить
              </button>
            </form>
          </Card>
        ) : (
          <Card title={<>Права участника</>}>
            <p className="text-sm leading-relaxed text-slate-300">
              Серверы, токены, устройства и роли настраивает админ клана. Ты можешь смотреть статус, привязывать Telegram-чат кодом выше, ставить метки и таймеры, включать турели.
            </p>
          </Card>
        )}

        {isAdmin ? (
          <Card
            title={
              <>
                <Users size={18} className="text-rust-accent" /> Участники клана ({users.length})
              </>
            }
          >
            <div className="mb-3 space-y-2">
              {users.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      {u.displayName || u.username}
                      <span className="text-xs font-normal text-slate-500">@{u.username}</span>
                    </div>
                    <Badge tone={u.role === 'admin' ? 'orange' : 'slate'}>{u.role === 'admin' ? 'админ' : 'участник'}</Badge>
                  </div>
                  {u.id !== user.id ? (
                    <button type="button" className={btnGhost} onClick={() => void removeUser(u)} disabled={busy !== null} aria-label="Удалить пользователя">
                      <Trash2 size={14} />
                    </button>
                  ) : (
                    <Badge tone="green">это ты</Badge>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={addUser} className="space-y-3 border-t border-rust-line pt-3">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <UserPlus size={15} /> Новый участник
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Логин">
                  <input className={inputCls} value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} placeholder="rizhik" />
                </Field>
                <Field label="Имя в клане">
                  <input className={inputCls} value={userForm.displayName} onChange={(e) => setUserForm({ ...userForm, displayName: e.target.value })} placeholder="Рыжик" />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Пароль">
                  <input className={inputCls} type="password" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} placeholder="Минимум 6 символов" autoComplete="new-password" />
                </Field>
                <Field label="Роль">
                  <select className={inputCls} value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
                    <option value="member">Участник</option>
                    <option value="admin">Админ</option>
                  </select>
                </Field>
              </div>
              <button type="submit" className={`${btnPrimary} w-full`} disabled={busy !== null || !userForm.username.trim() || userForm.password.length < 6}>
                {busy === 'add-user' ? <Spinner size={14} /> : <UserPlus size={15} />} Создать участника
              </button>
            </form>
          </Card>
        ) : null}
      </div>

      <Card title={<>Telegram-бот</>}>
        <ul className="list-inside list-disc space-y-2 text-xs leading-relaxed text-slate-400">
          <li>Бот запускается вместе с backend, если в <span className="font-mono">.env</span> задан <span className="font-mono">TELEGRAM_BOT_TOKEN</span>.</li>
          <li>Привязка чата: напиши в чате <span className="font-mono">/link &lt;код&gt;</span> (код выше). Один чат может быть привязан к нескольким серверам.</li>
          <li>Команды: <span className="font-mono">/status</span>, <span className="font-mono">/alerts</span>, <span className="font-mono">/turrets</span>, <span className="font-mono">/link</span>.</li>
          <li>Тревога приходит с кнопкой «Включить турели». Нажатие кнопки пишется в лог как <span className="font-mono">Telegram:&lt;username&gt;</span>.</li>
          <li>Таймеры печей и миксера присылают напоминание за N минут до готовности и сообщение в момент готовности.</li>
        </ul>
      </Card>
    </div>
  );
}
