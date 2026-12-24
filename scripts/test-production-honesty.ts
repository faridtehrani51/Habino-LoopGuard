import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  getStoredApiKeys,
  getStoredWebhooks,
  OPEN_COMMERCE_BETA_LABEL
} from '../src/lib/commerceApiEngine';
import { executePcPosPayment, POS_SIMULATOR_LABEL } from '../src/lib/pcPosEngine';
import { TAXPAYER_SIMULATOR_LABEL, TaxpayerEngine } from '../src/lib/taxpayerEngine';
import { BAZAAR_FIXTURE_LABEL, createBazaarFixtureReceipt } from '../src/lib/bazaarFixtures';

const memoryStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => memoryStorage.set(key, value),
  removeItem: (key: string) => memoryStorage.delete(key)
};

assert.deepEqual(getStoredApiKeys(), []);
assert.deepEqual(getStoredWebhooks(), []);
assert.match(OPEN_COMMERCE_BETA_LABEL, /نسخه بتا/);
assert.match(POS_SIMULATOR_LABEL, /شبیه‌ساز آزمایش کارت‌خوان/);
assert.match(TAXPAYER_SIMULATOR_LABEL, /معتمد مالیاتی/);
assert.match(BAZAAR_FIXTURE_LABEL, /داده آزمایشی/);

const taxpayerPacket = TaxpayerEngine.createTaxpayerInvoiceFromBazaarPurchase({
  tenantId: 'tenant-real',
  clientName: 'مشتری واقعی',
  bazaarSkuTitle: 'لایسنس آزمایشی',
  amountToman: 100_000,
  orderId: 'order-1',
  purchaseToken: 'purchase-1'
});
assert.equal(taxpayerPacket.header.tins, '');

await assert.rejects(
  executePcPosPayment({
    amount: 100_000,
    currency: 'IRT',
    terminalConfig: {
      id: 'sim',
      name: 'کارتخوان آزمایش',
      protocol: 'simulator',
      bankAccountId: 'bank-real',
      bankName: 'بانک آزمایش',
      terminalId: '1',
      merchantId: '1',
      ipAddress: '127.0.0.1',
      port: 1,
      connectionType: 'lan',
      timeoutSeconds: 1,
      autoPrintReceipt: false,
      isActive: false
    }
  }, () => undefined),
  /ممنوع است/
);

const fixture = createBazaarFixtureReceipt('sku-1', 'tenant-real', 'client-1');
assert.equal(fixture.fixture, true);

const openCommerceSource = fs.readFileSync(
  'src/components/OpenCommerceStudio.tsx',
  'utf8'
);
assert.match(openCommerceSource, /نسخه بتا — داده محلی|OPEN_COMMERCE_BETA_LABEL/);

console.log('✔ Prompt 22-C production honesty gates passed');
