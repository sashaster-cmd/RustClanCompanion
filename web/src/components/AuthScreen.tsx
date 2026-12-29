import { useState, type FormEvent } from 'react';
import { Shield, Users, Radio } from 'lucide-react';
import type { ApiClient, LoginResult } from '../lib/client';
import { btnPrimary, inputCls } from './ui';

export function AuthScreen({
  client,
  needsSetup,
  onDone,
}: {
  client: ApiClient;
  needsSetup: boolean;
  onDone: (result: LoginResult) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setup = needsSetup;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = setup
        ? await client.setup({ username, password, displayName: displayName || undefined })
        : await client.login({ username, password });
      onDone(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось войти.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-[radial-gradient(ellipse_at_top,#1e1b16_0%,#0c0f14_55%)] p-5">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-orange-500/40 bg-orange-500/10 text-rust-accent">
            <Radio size={26} />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight">RUST CLAN COMPANION</h1>
            <p className="text-xs text-slate-400">Официальный Rust+ · карта, тревоги, турели, таймеры</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-rust-line bg-rust-panel p-6 shadow-2xl">
          <div>
            <h2 className="text-lg font-bold">{setup ? 'Первый запуск клана' : 'Вход в аккаунт'}</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              {setup
                ? 'Создай главного администратора. Потом он добавит участников, Rust+ серверы и устройства.'
                : 'Используй логин и пароль клана. Роль участника может отмечать метки, ставить таймеры и включать турели.'}
            </p>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-slate-300">Логин</span>
            <input className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" placeholder="admin" />
          </label>
          {setup ? (
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-semibold text-slate-300">Имя в клане (необязательно)</span>
              <input className={inputCls} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Например, Клан-лидер" />
            </label>
          ) : null}
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold text-slate-300">Пароль</span>
            <input
              className={inputCls}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={setup ? 'new-password' : 'current-password'}
              placeholder={setup ? 'Минимум 6 символов' : '••••••••'}
            />
          </label>
          {error ? <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</p> : null}
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || !username.trim() || !password}>
            {busy ? 'Подожди…' : setup ? 'Создать админа и войти' : 'Войти'}
          </button>
          <div className="grid grid-cols-3 gap-2 border-t border-rust-line pt-4 text-[11px] text-slate-400">
            <div className="flex flex-col items-center gap-1 text-center">
              <Shield size={15} className="text-emerald-400" /> Только Rust+
            </div>
            <div className="flex flex-col items-center gap-1 text-center">
              <Users size={15} className="text-sky-400" /> Роли клана
            </div>
            <div className="flex flex-col items-center gap-1 text-center">
              <Radio size={15} className="text-orange-400" /> Telegram-бот
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
