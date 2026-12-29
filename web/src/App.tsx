import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { BellRing, Crosshair, FlaskConical, LogOut, Map as MapIcon, Radio, Server, Settings, ShoppingCart, X } from 'lucide-react';
import type { AlertDto, RustSessionStatus, ServerDto, UserDto } from '@shared/types';
import { client, isDemo } from './lib/clientInstance';
import { getToken, setToken, type LoginResult } from './lib/client';
import { AuthScreen } from './components/AuthScreen';
import { Spinner, cx } from './components/ui';
import { AlertsPage } from './pages/AlertsPage';
import { MapPage } from './pages/MapPage';
import { SettingsPage } from './pages/SettingsPage';
import { ShopsPage } from './pages/ShopsPage';
import { TimersPage } from './pages/TimersPage';
import { TurretsPage } from './pages/TurretsPage';
import type { PageProps, ToastKind } from './pages/types';

type PageId = 'map' | 'alerts' | 'turrets' | 'timers' | 'shops' | 'settings';

const NAV: { id: PageId; label: string; icon: typeof MapIcon }[] = [
  { id: 'map', label: 'Карта', icon: MapIcon },
  { id: 'alerts', label: 'Тревоги', icon: BellRing },
  { id: 'turrets', label: 'Турели', icon: Crosshair },
  { id: 'timers', label: 'Печи и таймеры', icon: FlaskConical },
  { id: 'shops', label: 'Магазины', icon: ShoppingCart },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

const STATE_DOT: Record<string, string> = {
  connected: 'bg-emerald-400',
  connecting: 'bg-amber-400',
  disconnected: 'bg-slate-500',
  error: 'bg-red-500',
};

export function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<UserDto | null>(null);
  const [servers, setServers] = useState<ServerDto[]>([]);
  const [activeServerId, setActiveServerId] = useState('');
  const [page, setPage] = useState<PageId>('map');
  const [reloadKey, setReloadKey] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const socketRef = useRef<Socket | null>(null);

  const notify = useCallback((kind: ToastKind, text: string) => {
    const id = ++toastSeq.current;
    setToasts((list) => [...list.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const bump = useCallback(() => setReloadKey((k) => k + 1), []);

  const loadServers = useCallback(async () => {
    try {
      const list = await client.listServers();
      setServers(list);
      setActiveServerId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || ''));
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось загрузить серверы.');
    }
  }, [notify]);

  // Boot: auth status + restore session.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const st = await client.authStatus();
        if (cancelled) return;
        setNeedsSetup(st.needsSetup);
        if (isDemo) {
          const u = await client.me();
          if (!cancelled) setUser(u);
        } else if (getToken()) {
          try {
            const u = await client.me();
            if (!cancelled) setUser(u);
          } catch {
            setToken('');
          }
        }
      } catch (error) {
        if (!cancelled) setBootError(error instanceof Error ? error.message : 'Сервер не отвечает. Проверь, что backend запущен.');
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (user) void loadServers();
  }, [user, loadServers]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => void loadServers(), 15000);
    return () => window.clearInterval(timer);
  }, [user, loadServers]);

  // Live socket (real mode only).
  useEffect(() => {
    if (isDemo || !user) return;
    const socket = io({ auth: { token: client.socketToken() }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('alert', (a: AlertDto) => {
      notify('error', `ТРЕВОГА: ${a.deviceName} (${new Date(a.createdAt).toLocaleTimeString('ru-RU')})`);
      bump();
    });
    socket.on('alertAck', bump);
    socket.on('turretAction', bump);
    socket.on('markersChanged', bump);
    socket.on('monumentsChanged', bump);
    socket.on('mapUpdate', bump);
    socket.on('vendingUpdate', bump);
    socket.on('teamUpdate', bump);
    socket.on('sessionStatus', (st: RustSessionStatus | null) => {
      if (!st || !st.serverId) return;
      setServers((prev) => prev.map((s) => (s.id === st.serverId ? { ...s, status: st } : s)));
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user, notify, bump]);

  const onAuthed = (res: LoginResult) => {
    if (!isDemo) setToken(res.token);
    setUser(res.user);
  };

  const logout = () => {
    socketRef.current?.disconnect();
    setToken('');
    setUser(null);
    setServers([]);
    setActiveServerId('');
    setPage('map');
  };

  const activeServer = useMemo(() => servers.find((s) => s.id === activeServerId) || null, [servers, activeServerId]);

  const pageProps: PageProps | null = activeServer && user ? { client, user, server: activeServer, notify, reloadKey } : null;

  if (booting) {
    return (
      <div className="flex min-h-full items-center justify-center gap-3 bg-rust-bg text-sm text-slate-300">
        <Spinner size={20} /> Загружаю Rust Clan Companion…
      </div>
    );
  }

  if (!user) {
    if (bootError && !isDemo) {
      return (
        <div className="flex min-h-full items-center justify-center p-6">
          <div className="max-w-md rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-sm text-red-200">
            <h1 className="mb-2 text-base font-bold text-red-100">Backend недоступен</h1>
            <p className="leading-relaxed">{bootError}</p>
            <p className="mt-3 text-xs text-red-200/80">
              Запусти <span className="font-mono">npm run dev:server</span> и обнови страницу. Для просмотра интерфейса без backend открой <span className="font-mono">/?demo=1</span>.
            </p>
            <button type="button" className="mt-4 rounded-lg border border-red-400/40 px-3 py-2 text-xs font-semibold text-red-100 hover:bg-red-500/20" onClick={() => window.location.reload()}>
              Повторить
            </button>
          </div>
        </div>
      );
    }
    return <AuthScreen client={client} needsSetup={needsSetup} onDone={onAuthed} />;
  }

  return (
    <div className="flex min-h-full flex-col bg-rust-bg">
      <header className="sticky top-0 z-[1000] border-b border-rust-line bg-[#0f131a]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-500/40 bg-orange-500/10 text-rust-accent">
              <Radio size={20} />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-black tracking-tight">RUST CLAN COMPANION</div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">официальный Rust+ · {isDemo ? 'демо' : 'live'}</div>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <Server size={15} className="text-slate-500" />
            <select
              className="max-w-[240px] rounded-lg border border-rust-line bg-black/30 px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-rust-accent"
              value={activeServerId}
              onChange={(e) => setActiveServerId(e.target.value)}
              disabled={!servers.length}
              aria-label="Сервер"
            >
              {servers.length === 0 ? <option value="">Нет серверов</option> : null}
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            {activeServer ? (
              <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span className={cx('inline-block h-2 w-2 rounded-full', STATE_DOT[activeServer.status?.state || 'disconnected'])} />
                {activeServer.status?.state === 'connected' ? 'Rust+ онлайн' : activeServer.status?.state === 'connecting' ? 'подключается' : activeServer.status?.state === 'error' ? 'ошибка Rust+' : 'Rust+ отключён'}
              </span>
            ) : null}
          </div>

          <div className="ml-auto flex items-center gap-2">
            {isDemo ? <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-amber-300">Демо-режим · данные в памяти</span> : null}
            <div className="text-right leading-tight">
              <div className="text-xs font-semibold">{user.displayName || user.username}</div>
              <div className="text-[10px] uppercase tracking-wide text-slate-500">{user.role === 'admin' ? 'админ' : 'участник'}</div>
            </div>
            {!isDemo ? (
              <button type="button" onClick={logout} className="rounded-lg border border-rust-line p-2 text-slate-400 hover:border-slate-500 hover:text-slate-100" title="Выйти" aria-label="Выйти">
                <LogOut size={15} />
              </button>
            ) : null}
          </div>
        </div>

        <nav className="mx-auto flex max-w-[1500px] gap-1 overflow-x-auto px-3 pb-2">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                className={cx(
                  'flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                  active ? 'bg-orange-500/15 text-rust-accent' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
                )}
              >
                <Icon size={15} /> {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-4">
        {page === 'settings' || !pageProps ? (
          <SettingsPage client={client} user={user} notify={notify} reloadKey={reloadKey} />
        ) : page === 'map' ? (
          <MapPage {...pageProps} />
        ) : page === 'alerts' ? (
          <AlertsPage {...pageProps} />
        ) : page === 'turrets' ? (
          <TurretsPage {...pageProps} />
        ) : page === 'timers' ? (
          <TimersPage {...pageProps} />
        ) : (
          <ShopsPage {...pageProps} />
        )}
      </main>

      {page !== 'settings' && user.role !== 'admin' && !activeServer ? (
        <div className="mx-auto w-full max-w-[1500px] px-4 pb-4 text-xs text-slate-500">Серверы ещё не добавлены. Попроси админа клана добавить Rust+ сервер в «Настройках».</div>
      ) : null}

      <footer className="border-t border-rust-line px-4 py-3 text-center text-[11px] text-slate-600">
        Только официальный Rust+ Companion API. Без чтения памяти игры, без читов и без вмешательства в клиент.
      </footer>

      <div className="pointer-events-none fixed right-4 top-4 z-[1300] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              'pointer-events-auto flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm shadow-2xl backdrop-blur',
              t.kind === 'error'
                ? 'border-red-500/50 bg-red-950/90 text-red-100'
                : t.kind === 'ok'
                  ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-100'
                  : 'border-sky-500/50 bg-sky-950/90 text-sky-100',
            )}
          >
            <span className="flex-1 leading-snug">{t.text}</span>
            <button type="button" onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))} className="mt-0.5 text-current opacity-70 hover:opacity-100" aria-label="Закрыть уведомление">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
