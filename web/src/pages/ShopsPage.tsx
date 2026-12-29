import { useCallback, useEffect, useMemo, useState } from 'react';
import { Info, RefreshCw, Search, ShoppingCart, Tag } from 'lucide-react';
import type { VendingEvaluationDto } from '@shared/types';
import { formatDeviation, PRICE_THRESHOLDS, verdictColor } from '@shared/pricing';
import type { PageProps } from './types';
import { Badge, Card, btnGhost, btnPrimary, cx, inputCls, Spinner } from '../components/ui';
import type { VendingResponse } from '../lib/client';

function norm(value: string): string {
  return value.toLowerCase().replace('ё', 'е');
}

export function ShopsPage({ client, server, notify, reloadKey }: PageProps) {
  const [data, setData] = useState<VendingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyDeals, setOnlyDeals] = useState(false);

  const load = useCallback(
    async (force = false) => {
      try {
        const res = await client.getVending(server.id, force);
        setData(res);
      } catch (error) {
        notify('error', error instanceof Error ? error.message : 'Не удалось загрузить цены вендингов.');
      } finally {
        setLoading(false);
      }
    },
    [client, server.id, notify],
  );

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    const timer = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const refreshFromServer = async () => {
    setBusy('refresh');
    try {
      const res = await client.refreshVending(server.id);
      notify('ok', `Свежих предложений из Rust+: ${res.offers}. Пересчитал медианы.`);
      await load(true);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Не удалось обновить предложения.');
    } finally {
      setBusy(null);
    }
  };

  const offers = useMemo(() => {
    const list = data?.offers || [];
    const q = norm(query.trim());
    return list
      .filter((o) => (onlyDeals ? o.verdict === 'cheap' || o.verdict === 'very-cheap' : true))
      .filter((o) => !q || norm(o.offer.itemName).includes(q) || norm(o.offer.shopName).includes(q) || norm(o.offer.currencyName).includes(q))
      .sort((a, b) => {
        if (a.verdict === 'insufficient' && b.verdict !== 'insufficient') return 1;
        if (b.verdict === 'insufficient' && a.verdict !== 'insufficient') return -1;
        return (a.deviationPct ?? 0) - (b.deviationPct ?? 0);
      });
  }, [data, query, onlyDeals]);

  const stats = useMemo(() => {
    const all = data?.offers || [];
    return {
      total: all.length,
      deals: all.filter((o) => o.verdict === 'cheap' || o.verdict === 'very-cheap').length,
      expensive: all.filter((o) => o.verdict === 'expensive' || o.verdict === 'very-expensive').length,
      insufficient: all.filter((o) => o.verdict === 'insufficient').length,
    };
  }, [data]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-slate-400">
        <Spinner /> Считаю цены по этому серверу…
      </div>
    );
  }

  const windowHours = data?.windowHours ?? 12;
  const minSamples = data?.minSamples ?? 5;

  return (
    <div className="space-y-4">
      <Card
        title={
          <>
            <ShoppingCart size={18} className="text-rust-accent" /> Цены вендингов этого сервера
          </>
        }
        actions={
          <>
            <Badge tone="slate">данных мало → без цвета</Badge>
            <button type="button" className={btnGhost} onClick={() => void load(true)} disabled={busy !== null}>
              <RefreshCw size={14} /> Пересчитать
            </button>
            <button type="button" className={btnPrimary} onClick={() => void refreshFromServer()} disabled={busy !== null}>
              {busy === 'refresh' ? <Spinner size={14} /> : <RefreshCw size={14} />} Запросить у Rust+
            </button>
          </>
        }
      >
        <p className="mb-3 text-xs leading-relaxed text-slate-400">
          Упрощённая оценка: медиана цены за единицу товара за последние {windowHours} ч, строго по серверу «{server.name}». Никакой глобальной экономики. Если предложений меньше {minSamples} — пишем «Недостаточно данных». Оптовые предложения (количество больше 1) считаются по цене за штуку и помечаются.
        </p>
        <div className="mb-4 grid gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2.5">
            <div className="text-[11px] uppercase text-slate-500">Предложений</div>
            <div className="text-lg font-bold">{stats.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5">
            <div className="text-[11px] uppercase text-slate-500">Выгодных</div>
            <div className="text-lg font-bold text-emerald-300">{stats.deals}</div>
          </div>
          <div className="rounded-xl border border-orange-500/30 bg-orange-500/5 px-3 py-2.5">
            <div className="text-[11px] uppercase text-slate-500">Дорогих</div>
            <div className="text-lg font-bold text-orange-300">{stats.expensive}</div>
          </div>
          <div className="rounded-xl border border-rust-line bg-black/20 px-3 py-2.5">
            <div className="text-[11px] uppercase text-slate-500">Без оценки</div>
            <div className="text-lg font-bold text-slate-300">{stats.insufficient}</div>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input className={cx(inputCls, 'pl-9')} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск: предмет, магазин, валюта…" />
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-rust-line bg-white/5 px-3 py-2 text-xs">
            <input type="checkbox" checked={onlyDeals} onChange={(e) => setOnlyDeals(e.target.checked)} className="accent-orange-500" />
            Только выгодные (−8% и ниже)
          </label>
        </div>

        {stats.total === 0 ? (
          <p className="rounded-xl border border-dashed border-rust-line p-6 text-center text-sm text-slate-400">
            Предложений пока нет. Проверь соединение с Rust+ в «Настройках» и нажми «Запросить у Rust+».
          </p>
        ) : offers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-rust-line p-5 text-center text-sm text-slate-400">Под фильтр ничего не подошло.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-rust-line">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/5 text-[11px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-3 py-2">Предмет</th>
                  <th className="px-3 py-2">Магазин</th>
                  <th className="px-3 py-2">Предложение</th>
                  <th className="px-3 py-2">За 1 шт.</th>
                  <th className="px-3 py-2">Отклонение</th>
                  <th className="px-3 py-2">Медиана</th>
                  <th className="px-3 py-2">Данных</th>
                </tr>
              </thead>
              <tbody>
                {offers.map((o) => (
                  <OfferRow key={`${o.offer.markerId}-${o.offer.itemId}-${o.offer.currencyId}`} item={o} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[11px] text-slate-500">
          Кэш оценки: до {data?.cacheSeconds ?? 45} с. Новые цены подтягиваются опросом маркеров карты каждые ~50 с. Названия товаров берутся из словаря по ID (протокол Rust+ отдаёт только числовые ID): неизвестные показываются как «Товар #ID».
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<><Tag size={18} className="text-rust-accent" /> Цвета и пороги</>}>
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
              <span style={{ color: verdictColor('very-cheap') }} className="font-semibold">≤ {PRICE_THRESHOLDS.veryCheap}%</span>
              <span className="text-slate-300">очень выгодно</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
              <span style={{ color: verdictColor('cheap') }} className="font-semibold">{PRICE_THRESHOLDS.veryCheap}% … {PRICE_THRESHOLDS.cheap}%</span>
              <span className="text-slate-300">хорошая цена</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
              <span style={{ color: verdictColor('normal') }} className="font-semibold">{PRICE_THRESHOLDS.cheap}% … +{PRICE_THRESHOLDS.expensive}%</span>
              <span className="text-slate-300">обычная цена</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
              <span style={{ color: verdictColor('expensive') }} className="font-semibold">+{PRICE_THRESHOLDS.expensive}% … +{PRICE_THRESHOLDS.veryExpensive}%</span>
              <span className="text-slate-300">дорого</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
              <span style={{ color: verdictColor('very-expensive') }} className="font-semibold">&gt; +{PRICE_THRESHOLDS.veryExpensive}%</span>
              <span className="text-slate-300">очень дорого</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-rust-line bg-black/20 px-3 py-2">
              <span style={{ color: verdictColor('insufficient') }} className="font-semibold">мало данных</span>
              <span className="text-slate-300">«Недостаточно данных»</span>
            </div>
          </div>
        </Card>
        <Card title={<><Info size={18} className="text-rust-accent" /> Честно про оценку</>}>
          <ul className="list-inside list-disc space-y-2 text-xs leading-relaxed text-slate-400">
            <li>Формула: (цена − медиана) / медиана × 100%. Медиана устойчива к паре случайных дорогих лотов.</li>
            <li>Каждое предложение — стоимость / количество, то есть цена за одну штуку. Опт помечается бейджем «опт».</li>
            <li>В выборку идёт последняя цена каждого магазина за окно. Товар без валюты или без наличия не учитывается.</li>
            <li>Это не полноценный BI рынка: история хранится 7 дней, без графиков и прогнозов.</li>
            <li>Цены — ориентир. Всегда проверяй, что товар реально есть в автомате: вендинг мог опустеть.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

function OfferRow({ item }: { item: VendingEvaluationDto }) {
  const o = item.offer;
  const color = verdictColor(item.verdict);
  return (
    <tr className="border-t border-rust-line">
      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5 font-semibold">
          {o.itemName}
          {item.wholesale ? <Badge tone="blue">опт ×{o.quantity}</Badge> : null}
        </div>
        <div className="text-[11px] text-slate-500">ID {o.itemId}</div>
      </td>
      <td className="px-3 py-2">
        <div className="text-xs text-slate-200">{o.shopName}</div>
        <div className="font-mono text-[10px] text-slate-500">
          x {Math.round(o.x)} · y {Math.round(o.y)}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-300">
        {o.cost} {o.currencyName} за {o.quantity} шт.
      </td>
      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-bold" style={{ color }}>
        {o.unitPrice} {o.currencyName}
      </td>
      <td className="px-3 py-2" title={item.windowHours ? `Окно ${item.windowHours} ч, предложений в выборке: ${item.sampleCount}` : undefined}>
        {item.verdict === 'insufficient' ? (
          <Badge tone="slate">Недостаточно данных</Badge>
        ) : (
          <span className="font-semibold" style={{ color }}>
            {formatDeviation(item.deviationPct)}
          </span>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-300">
        {item.median === null ? '—' : `${Math.round(item.median * 100) / 100} ${o.currencyName}`}
        <div className="text-[10px] text-slate-500">за {item.windowHours} ч</div>
      </td>
      <td className="px-3 py-2 text-xs text-slate-300">
        {item.sampleCount}
        <div className="text-[10px] text-slate-500">предложений</div>
      </td>
    </tr>
  );
}
