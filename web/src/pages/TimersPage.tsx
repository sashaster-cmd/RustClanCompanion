import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Clock, Flame, FlaskConical, Hourglass, Plus, Timer, XCircle } from 'lucide-react';
import type { TimerDto } from '@shared/types';
import {
  buildFurnaceLayout,
  calculateFurnace,
  calculateMixer,
  DEFAULT_MIXER_PRESETS,
  formatDuration,
  FURNACES,
  ORES,
  type FurnaceType,
  type MixerPreset,
  type OreType,
} from '@shared/smelting';
import type { PageProps } from './types';
import { Badge, Card, Field, btnGhost, btnPrimary, formatDateTime, inputCls, Spinner, timeLeft } from '../components/ui';

const FURNACE_ORDER: FurnaceType[] = ['furnace', 'large_furnace', 'electric_furnace'];
const ORE_ORDER: OreType[] = ['metal', 'hqm', 'sulfur'];
const REMIND_OPTIONS = [1, 3, 5, 10, 15];

export function TimersPage({ client, server, notify, reloadKey }: PageProps) {
  const [timers, setTimers] = useState<TimerDto[]>([]);
  const [presets, setPresets] = useState<MixerPreset[]>(DEFAULT_MIXER_PRESETS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const [furnace, setFurnace] = useState<{ furnace: FurnaceType; ore: OreType; amount: string }>({ furnace: 'large_furnace', ore: 'metal', amount: '500' });
  const [mixer, setMixer] = useState<{ presetId: string; batches: string }>({ presetId: 'ore-tea', batches: '1' });
  const [furnaceTitle, setFurnaceTitle] = useState('');
  const [mixerTitle, setMixerTitle] = useState('');
  const [furnaceRemind, setFurnaceRemind] = useState(5);
  const [mixerRemind, setMixerRemind] = useState(5);

  const load = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([client.listTimers(server.id), client.getMixerPresets(server.id)]);
      setTimers(t);
      if (p.length) setPresets(p);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось загрузить таймеры.');
    } finally {
      setLoading(false);
    }
  }, [client, server.id, notify]);

  useEffect(() => {
    setNow(Date.now());
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
      void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  const furnaceAmount = Math.max(0, Math.floor(Number(furnace.amount) || 0));
  const furnaceResult = useMemo(
    () => calculateFurnace({ furnace: furnace.furnace, ore: furnace.ore, amount: furnaceAmount }),
    [furnace.furnace, furnace.ore, furnaceAmount],
  );
  const furnaceLayout = useMemo(
    () => buildFurnaceLayout({ furnace: furnace.furnace, ore: furnace.ore, amount: furnaceAmount }),
    [furnace.furnace, furnace.ore, furnaceAmount],
  );

  const mixerBatches = Math.max(1, Math.floor(Number(mixer.batches) || 1));
  const mixerResult = useMemo(() => calculateMixer({ presetId: mixer.presetId, batches: mixerBatches, presets }), [mixer.presetId, mixerBatches, presets]);
  const activePreset = presets.find((p) => p.id === mixer.presetId) || presets[presets.length - 1];

  const createFurnaceTimer = async () => {
    if (furnaceResult.smeltSeconds <= 0) return;
    const defaultTitle = `${FURNACES[furnace.furnace].name}: ${furnaceResult.amount} ${ORES[furnace.ore].name}`;
    setBusy('furnace');
    try {
      await client.createTimer(server.id, {
        kind: 'furnace',
        title: furnaceTitle.trim() || defaultTitle,
        payload: { furnace: furnace.furnace, ore: furnace.ore, amount: furnaceResult.amount, fuelUnits: furnaceResult.fuelUnits },
        readyMinutes: Math.max(0.1, Math.round((furnaceResult.smeltSeconds / 60) * 100) / 100),
        remindBeforeMin: furnaceRemind,
      });
      setFurnaceTitle('');
      notify('ok', `Таймер печи создан на ${formatDuration(furnaceResult.smeltSeconds)}. Напоминание в Telegram за ${furnaceRemind} мин до готовности.`);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось создать таймер печи.');
    } finally {
      setBusy(null);
    }
  };

  const createMixerTimer = async () => {
    const defaultTitle = `${mixerResult.name} ×${mixerResult.batches}`;
    setBusy('mixer');
    try {
      await client.createTimer(server.id, {
        kind: 'mixer',
        title: mixerTitle.trim() || defaultTitle,
        payload: { presetId: mixerResult.presetId, batches: mixerResult.batches, ingredients: mixerResult.ingredients },
        readyMinutes: Math.max(0.1, Math.round((mixerResult.totalSeconds / 60) * 100) / 100),
        remindBeforeMin: mixerRemind,
      });
      setMixerTitle('');
      notify('ok', `Таймер миксера создан на ${formatDuration(mixerResult.totalSeconds)}. Напоминание в Telegram за ${mixerRemind} мин.`);
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось создать таймер миксера.');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async (t: TimerDto) => {
    setBusy(`cancel-${t.id}`);
    try {
      await client.cancelTimer(server.id, t.id);
      notify('ok', 'Таймер отменён.');
      await load();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось отменить таймер.');
    } finally {
      setBusy(null);
    }
  };

  const pending = timers.filter((t) => t.status === 'pending');
  const finished = timers.filter((t) => t.status !== 'pending');

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <Card
          title={
            <>
              <Flame size={18} className="text-rust-accent" /> Калькулятор печей
            </>
          }
          actions={<Badge tone="slate">руда → плавка 1:1</Badge>}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Печь">
              <select className={inputCls} value={furnace.furnace} onChange={(e) => setFurnace({ ...furnace, furnace: e.target.value as FurnaceType })}>
                {FURNACE_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {FURNACES[id].name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Руда">
              <select className={inputCls} value={furnace.ore} onChange={(e) => setFurnace({ ...furnace, ore: e.target.value as OreType })}>
                {ORE_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {ORES[id].name} → {ORES[id].output}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Количество руды">
              <input className={inputCls} inputMode="numeric" value={furnace.amount} onChange={(e) => setFurnace({ ...furnace, amount: e.target.value })} placeholder="500" />
            </Field>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{FURNACES[furnace.furnace].note} Данные: wiki.facepunch.com (время плавки), RustLite (слоты и скорость).</p>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Время плавки</div>
              <div className="text-base font-bold text-rust-accent">{formatDuration(furnaceResult.smeltSeconds)}</div>
            </div>
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Волн загрузки</div>
              <div className="text-base font-bold">{furnaceResult.waves}</div>
            </div>
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Дерево</div>
              <div className="text-base font-bold">{FURNACES[furnace.furnace].needsFuel ? furnaceResult.fuelUnits : '—'}</div>
            </div>
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Уголь (примерно)</div>
              <div className="text-base font-bold">{FURNACES[furnace.furnace].needsFuel ? `~${furnaceResult.estimatedCharcoal}` : '—'}</div>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-rust-line bg-black/20 p-3">
            <div className="mb-2 text-xs font-semibold text-slate-300">Раскладка по слотам ({furnaceLayout.length} слотов, слотов под руду: {furnaceResult.oreSlots})</div>
            <div className="flex flex-wrap gap-1.5">
              {furnaceLayout.map((slot) => (
                <span
                  key={slot.slot}
                  className={
                    slot.content === 'ore'
                      ? 'rounded-md border border-orange-500/40 bg-orange-500/10 px-2 py-1 text-[11px] font-mono text-orange-200'
                      : slot.content === 'fuel'
                        ? 'rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-mono text-amber-200'
                        : 'rounded-md border border-rust-line px-2 py-1 text-[11px] font-mono text-slate-500'
                  }
                  title={slot.label}
                >
                  #{slot.slot} {slot.content === 'empty' ? '—' : `${slot.amount} ${slot.content === 'fuel' ? 'дер.' : 'руды'}`}
                </span>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              Руда разложена по слотам поровну. Волна — одновременная плавка всех слотов; время = волны × секунд на единицу руды. Дерево горит 2 секунды, поэтому на длинную плавку его нужно много — кладётся в последний слот (в игре можно подкладывать по ходу).
            </p>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:items-end">
            <Field label="Название таймера">
              <input className={inputCls} value={furnaceTitle} onChange={(e) => setFurnaceTitle(e.target.value)} placeholder={`${FURNACES[furnace.furnace].name}: ${furnaceResult.amount} ${ORES[furnace.ore].name}`} />
            </Field>
            <Field label="Напомнить за">
              <select className={inputCls} value={furnaceRemind} onChange={(e) => setFurnaceRemind(Number(e.target.value))}>
                {REMIND_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    за {m} мин
                  </option>
                ))}
              </select>
            </Field>
            <button type="button" className={btnPrimary} onClick={() => void createFurnaceTimer()} disabled={busy !== null || furnaceResult.smeltSeconds <= 0}>
              {busy === 'furnace' ? <Spinner size={14} /> : <Plus size={15} />} Создать таймер
            </button>
          </div>
        </Card>

        <Card
          title={
            <>
              <FlaskConical size={18} className="text-rust-accent" /> Миксер: чай и смеси
            </>
          }
          actions={<Badge tone="yellow">пресеты — ориентир</Badge>}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Рецепт / пресет">
              <select className={inputCls} value={mixer.presetId} onChange={(e) => setMixer({ ...mixer, presetId: e.target.value })}>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Партий (замесов)">
              <input className={inputCls} inputMode="numeric" value={mixer.batches} onChange={(e) => setMixer({ ...mixer, batches: e.target.value })} placeholder="1" />
            </Field>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            {activePreset?.note || 'Пресеты задают время готовности и ингредиенты. Админ может переопределить их в API.'} Значения по умолчанию — стартовые ориентиры, сверь с текущей версией Rust.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Готовность партии</div>
              <div className="text-base font-bold">{mixerResult.readyMinutes} мин</div>
            </div>
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Общее время</div>
              <div className="text-base font-bold text-rust-accent">{formatDuration(mixerResult.totalSeconds)}</div>
            </div>
            <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2">
              <div className="text-[11px] uppercase text-slate-500">Партий</div>
              <div className="text-base font-bold">{mixerResult.batches}</div>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-rust-line bg-black/20 p-3">
            <div className="mb-2 text-xs font-semibold text-slate-300">Ингредиенты на {mixerResult.batches} парт.</div>
            {mixerResult.ingredients.length ? (
              <div className="flex flex-wrap gap-1.5">
                {mixerResult.ingredients.map((i) => (
                  <span key={i.item} className="rounded-md border border-rust-line bg-white/5 px-2 py-1 text-[11px] font-mono text-slate-200">
                    {i.item} × {i.amount}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">У своей смеси ингредиенты задаются вручную в игре; таймер считает только время.</p>
            )}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:items-end">
            <Field label="Название таймера">
              <input className={inputCls} value={mixerTitle} onChange={(e) => setMixerTitle(e.target.value)} placeholder={`${mixerResult.name} ×${mixerResult.batches}`} />
            </Field>
            <Field label="Напомнить за">
              <select className={inputCls} value={mixerRemind} onChange={(e) => setMixerRemind(Number(e.target.value))}>
                {REMIND_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    за {m} мин
                  </option>
                ))}
              </select>
            </Field>
            <button type="button" className={btnPrimary} onClick={() => void createMixerTimer()} disabled={busy !== null}>
              {busy === 'mixer' ? <Spinner size={14} /> : <Plus size={15} />} Создать таймер
            </button>
          </div>
        </Card>
      </div>

      <Card
        title={
          <>
            <Hourglass size={18} className="text-rust-accent" /> Таймеры сервера «{server.name}»
          </>
        }
        actions={<Badge tone={pending.length ? 'orange' : 'slate'}>активных: {pending.length}</Badge>}
      >
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <Spinner /> Загружаю таймеры…
          </div>
        ) : pending.length === 0 ? (
          <p className="rounded-xl border border-dashed border-rust-line p-5 text-center text-sm text-slate-400">
            Активных таймеров нет. Посчитай печь или миксер и нажми «Создать таймер» — напоминание придёт в Telegram.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pending.map((t) => {
              const left = new Date(t.readyAt).getTime() - now;
              const total = new Date(t.readyAt).getTime() - new Date(t.createdAt).getTime();
              const pct = total > 0 ? Math.max(0, Math.min(100, 100 - (left / total) * 100)) : left <= 0 ? 100 : 0;
              return (
                <div key={t.id} className="rounded-xl border border-rust-line bg-black/20 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {t.kind === 'furnace' ? <Flame size={16} className="text-orange-400" /> : <FlaskConical size={16} className="text-emerald-400" />}
                      <h3 className="text-sm font-bold">{t.title}</h3>
                    </div>
                    <Badge tone={left <= 0 ? 'green' : 'orange'}>{left <= 0 ? 'готово' : timeLeft(t.readyAt, now)}</Badge>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full bg-rust-accent transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} /> {formatDateTime(t.readyAt)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Bell size={12} /> за {t.remindBeforeMin} мин
                    </span>
                  </div>
                  <div className="mt-3 flex justify-end">
                    <button type="button" className={btnGhost} onClick={() => void cancel(t)} disabled={busy !== null}>
                      {busy === `cancel-${t.id}` ? <Spinner size={13} /> : <XCircle size={14} />} Отменить
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {finished.length ? (
          <div className="mt-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Завершённые и отменённые</div>
            <div className="overflow-x-auto rounded-xl border border-rust-line">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/5 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Таймер</th>
                    <th className="px-3 py-2">Тип</th>
                    <th className="px-3 py-2">Готовность</th>
                    <th className="px-3 py-2">Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {finished.slice(0, 20).map((t) => (
                    <tr key={t.id} className="border-t border-rust-line opacity-70">
                      <td className="px-3 py-2 font-medium">{t.title}</td>
                      <td className="px-3 py-2 text-xs">{t.kind === 'furnace' ? 'Печь' : 'Миксер'}</td>
                      <td className="px-3 py-2 font-mono text-xs">{formatDateTime(t.readyAt)}</td>
                      <td className="px-3 py-2">
                        <Badge tone={t.status === 'done' ? 'green' : 'slate'}>{t.status === 'done' ? 'готово' : 'отменён'}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          Таймеры хранятся в PostgreSQL, задачи — в Redis/BullMQ. Напоминание за N минут и сообщение «готово» уходят в Telegram-чаты, привязанные к серверу. Если Redis недоступен, таймер всё равно сохраняется, а уведомление не отправится.
        </p>
      </Card>
    </div>
  );
}
