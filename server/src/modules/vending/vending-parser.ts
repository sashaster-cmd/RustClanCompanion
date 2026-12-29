import type { VendingOfferDto } from '@shared/types';
import type { MapMarkerRaw } from '../../rustplus/types';

export interface ItemDictionary {
  [itemId: string]: string;
}

export function isVendingMarker(marker: MapMarkerRaw): boolean {
  if (!marker || marker.outOfStock) return false;
  const type = marker.type as unknown;
  const byType = type === 3 || (typeof type === 'string' && type.toLowerCase() === 'vendingmachine');
  const hasOrders = Array.isArray(marker.sellOrders) && marker.sellOrders.length > 0;
  return byType || hasOrders;
}

/**
 * Превращает маркеры карты Rust+ в предложения вендингов.
 * Цена считается за единицу товара: cost / quantity. Опт (quantity > 1) помечается.
 */
export function parseVendingMarkers(markers: MapMarkerRaw[], itemNames: ItemDictionary = {}): VendingOfferDto[] {
  const offers: VendingOfferDto[] = [];
  for (const marker of markers || []) {
    if (!isVendingMarker(marker)) continue;
    const shopName = marker.name || `Магазин #${marker.id}`;
    for (const order of marker.sellOrders || []) {
      const quantity = Number(order.quantity) || 0;
      const cost = Number(order.costInCurrency) || 0;
      if (quantity <= 0 || cost <= 0) continue;
      const itemId = String(order.itemId);
      const currencyId = String(order.currencyId);
      const unitPrice = Math.round((cost / quantity) * 1000) / 1000;
      offers.push({
        markerId: String(marker.id),
        x: Number(marker.x) || 0,
        y: Number(marker.y) || 0,
        shopName,
        itemId,
        itemName: itemNames[itemId] || `Товар #${itemId}`,
        quantity,
        cost,
        currencyId,
        currencyName: itemNames[currencyId] || `Валюта #${currencyId}`,
        unitPrice,
        wholesale: quantity > 1,
      });
    }
  }
  return offers;
}
