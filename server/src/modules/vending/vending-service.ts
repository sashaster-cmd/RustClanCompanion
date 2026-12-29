import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../../config';
import { query, withTransaction } from '../../db/pool';
import { evaluateOffer, type PriceSample } from '@shared/pricing';
import type { VendingEvaluationDto, VendingOfferDto } from '@shared/types';
import type { MapMarkerRaw } from '../../rustplus/types';
import { parseVendingMarkers, type ItemDictionary } from './vending-parser';

interface CurrentRow {
  marker_id: string;
  item_id: string;
  currency_id: string;
  x: number;
  y: number;
  shop_name: string;
  item_name: string;
  currency_name: string;
  quantity: number;
  cost: number;
  unit_price: number;
  wholesale: boolean;
}

interface SampleRow {
  marker_id: string;
  item_id: string;
  currency_id: string;
  unit_price: number;
  quantity: number;
  captured_at: Date;
}

const here = path.dirname(fileURLToPath(import.meta.url));

function loadItemDictionary(): ItemDictionary {
  try {
    const file = path.join(here, 'item-names.json');
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/**
 * Упрощённая оценка цен вендингов: история строго по одному серверу,
 * медиана за окно (6–12 часов), отклонение в процентах, пороги цветов.
 * Это не полноценный BI-анализ рынка.
 */
export class VendingService {
  private dictionary: ItemDictionary;
  private cache = new Map<string, { at: number; data: VendingEvaluationDto[] }>();

  constructor(itemNames?: ItemDictionary) {
    this.dictionary = itemNames ?? loadItemDictionary();
  }

  /** Принимает свежие маркеры карты (getMapMarkers), сохраняет предложения и историю цен. */
  async ingestMarkers(serverId: string, markers: MapMarkerRaw[]): Promise<{ offers: number }> {
    const offers = parseVendingMarkers(markers, this.dictionary);
    const now = new Date();
    await withTransaction(async (client) => {
      for (const offer of offers) {
        await client.query(
          `INSERT INTO vending_samples
            (server_id, marker_id, x, y, shop_name, item_id, item_name, currency_id, currency_name, quantity, cost, unit_price, captured_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            serverId,
            offer.markerId,
            offer.x,
            offer.y,
            offer.shopName,
            offer.itemId,
            offer.itemName,
            offer.currencyId,
            offer.currencyName,
            offer.quantity,
            offer.cost,
            offer.unitPrice,
            now,
          ],
        );
        await client.query(
          `INSERT INTO vending_current
            (server_id, marker_id, item_id, currency_id, x, y, shop_name, item_name, currency_name, quantity, cost, unit_price, wholesale, captured_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (server_id, marker_id, item_id, currency_id) DO UPDATE SET
             x = EXCLUDED.x, y = EXCLUDED.y, shop_name = EXCLUDED.shop_name, item_name = EXCLUDED.item_name,
             currency_name = EXCLUDED.currency_name, quantity = EXCLUDED.quantity, cost = EXCLUDED.cost,
             unit_price = EXCLUDED.unit_price, wholesale = EXCLUDED.wholesale, captured_at = EXCLUDED.captured_at`,
          [
            serverId,
            offer.markerId,
            offer.itemId,
            offer.currencyId,
            offer.x,
            offer.y,
            offer.shopName,
            offer.itemName,
            offer.currencyName,
            offer.quantity,
            offer.cost,
            offer.unitPrice,
            offer.wholesale,
            now,
          ],
        );
      }
      // Убираем предложения, которых больше нет в последнем снимке этого сервера.
      await client.query('DELETE FROM vending_current WHERE server_id = $1 AND captured_at < $2', [serverId, now]);
      // Ретенция истории: 7 дней.
      await client.query("DELETE FROM vending_samples WHERE server_id = $1 AND captured_at < now() - interval '7 days'", [serverId]);
    });
    this.cache.delete(serverId);
    return { offers: offers.length };
  }

  /** Возвращает оценки всех текущих предложений сервера (кэш 30–60 секунд). */
  async evaluate(serverId: string, force = false): Promise<VendingEvaluationDto[]> {
    const cached = this.cache.get(serverId);
    const now = Date.now();
    if (!force && cached && now - cached.at < config.vending.cacheSeconds * 1000) {
      return cached.data;
    }
    const windowHours = config.vending.windowHours;
    const minSamples = config.vending.minSamples;
    const since = new Date(now - windowHours * 3600 * 1000);

    const current = await query<CurrentRow>('SELECT * FROM vending_current WHERE server_id = $1 ORDER BY item_name ASC, unit_price ASC', [serverId]);
    // Последняя цена каждого магазина по каждому предмету внутри окна (без раздувания выборки повторами).
    const samples = await query<SampleRow>(
      `SELECT DISTINCT ON (marker_id, item_id, currency_id)
              marker_id, item_id, currency_id, unit_price, quantity, captured_at
       FROM vending_samples
       WHERE server_id = $1 AND captured_at >= $2
       ORDER BY marker_id, item_id, currency_id, captured_at DESC`,
      [serverId, since],
    );

    const grouped = new Map<string, PriceSample[]>();
    for (const s of samples.rows) {
      const key = `${s.item_id}|${s.currency_id}`;
      const list = grouped.get(key) || [];
      list.push({ unitPrice: Number(s.unit_price), quantity: Number(s.quantity), capturedAt: new Date(s.captured_at).getTime() });
      grouped.set(key, list);
    }

    const result: VendingEvaluationDto[] = current.rows.map((row) => {
      const offer: VendingOfferDto = {
        markerId: row.marker_id,
        x: Number(row.x),
        y: Number(row.y),
        shopName: row.shop_name,
        itemId: row.item_id,
        itemName: row.item_name,
        quantity: Number(row.quantity),
        cost: Number(row.cost),
        currencyId: row.currency_id,
        currencyName: row.currency_name,
        unitPrice: Number(row.unit_price),
        wholesale: Boolean(row.wholesale),
      };
      const evalResult = evaluateOffer({
        unitPrice: offer.unitPrice,
        quantity: offer.quantity,
        samples: grouped.get(`${row.item_id}|${row.currency_id}`) || [],
        windowHours,
        minSamples,
        now,
      });
      return {
        offer,
        verdict: evalResult.verdict,
        deviationPct: evalResult.deviationPct,
        median: evalResult.median,
        average: evalResult.average,
        sampleCount: evalResult.sampleCount,
        windowHours,
        wholesale: evalResult.wholesale,
      };
    });

    this.cache.set(serverId, { at: now, data: result });
    return result;
  }
}
