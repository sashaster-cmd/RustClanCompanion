import { describe, expect, it } from 'vitest';
import { isVendingMarker, parseVendingMarkers } from '../src/modules/vending/vending-parser';
import type { MapMarkerRaw } from '../src/rustplus/types';

const markers: MapMarkerRaw[] = [
  {
    id: 9001,
    type: 3,
    x: 1200,
    y: 800,
    name: 'Shop A',
    sellOrders: [
      { itemId: 100, quantity: 1, currencyId: 200, costInCurrency: 80 },
      { itemId: 100, quantity: 10, currencyId: 200, costInCurrency: 400 },
      { itemId: 101, quantity: 0, currencyId: 200, costInCurrency: 50 }, // битый заказ
    ],
  },
  { id: 9002, type: 3, x: 1, y: 1, name: 'Empty', outOfStock: true, sellOrders: [{ itemId: 1, quantity: 1, currencyId: 2, costInCurrency: 1 }] },
  { id: 9003, type: 1, x: 50, y: 50, name: 'Player' },
  {
    id: 9004,
    type: 'VendingMachine',
    x: 10,
    y: 20,
    sellOrders: [{ itemId: 100, quantity: 2, currencyId: 200, costInCurrency: 150 }],
  },
];

describe('vending parser', () => {
  it('распознаёт вендинги и пропускает игроков/пустые автоматы', () => {
    expect(isVendingMarker(markers[0])).toBe(true);
    expect(isVendingMarker(markers[1])).toBe(false);
    expect(isVendingMarker(markers[2])).toBe(false);
    expect(isVendingMarker(markers[3])).toBe(true);
  });

  it('считает цену за единицу, помечает опт и подставляет имена из словаря', () => {
    const offers = parseVendingMarkers(markers, { '100': 'Metal Fragments', '200': 'Scrap', '101': 'Cloth' });
    expect(offers.length).toBe(3);
    const [single, bulk, other] = offers;
    expect(single.itemName).toBe('Metal Fragments');
    expect(single.currencyName).toBe('Scrap');
    expect(single.unitPrice).toBe(80);
    expect(single.wholesale).toBe(false);
    expect(bulk.unitPrice).toBe(40);
    expect(bulk.quantity).toBe(10);
    expect(bulk.wholesale).toBe(true);
    expect(other.itemName).toBe('Metal Fragments');
    expect(other.currencyName).toBe('Scrap');
    expect(other.unitPrice).toBe(75);
    expect(other.wholesale).toBe(true);
  });

  it('имена по умолчанию — числовые ID, без выдумок', () => {
    const offers = parseVendingMarkers([markers[3]]);
    expect(offers[0].itemName).toBe('Товар #100');
    expect(offers[0].unitPrice).toBe(75);
  });
});
