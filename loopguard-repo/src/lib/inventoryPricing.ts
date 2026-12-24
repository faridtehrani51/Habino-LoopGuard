import { Client, InventoryItem } from '../types';

export type ClientPriceTier = 'retail' | 'partner' | 'wholesale';

export function getClientPriceTier(client?: Client): ClientPriceTier {
  const tier = client?.metadata?.priceTier;
  return tier === 'partner' || tier === 'wholesale' ? tier : 'retail';
}

export function getInventorySalesPrice(item: InventoryItem, client?: Client): number {
  const tier = getClientPriceTier(client);
  const tierPrice = tier === 'wholesale'
    ? item.wholesalePrice
    : tier === 'partner'
      ? item.partnerPrice
      : item.sellPrice;
  return Number.isFinite(Number(tierPrice)) && Number(tierPrice) > 0
    ? Number(tierPrice)
    : Number(item.sellPrice) || 0;
}
