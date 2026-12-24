export const BAZAAR_FIXTURE_LABEL = 'داده آزمایشی کافه‌بازار — خارج از حساب‌های واقعی';

export function createBazaarFixtureReceipt(skuId: string, tenantId: string, clientId: string): Record<string, unknown> {
  return {
    fixture: true,
    skuId,
    tenantId,
    clientId,
    purchaseToken: `fixture-${tenantId}-${skuId}`,
    orderId: `fixture-order-${Date.now()}`
  };
}
