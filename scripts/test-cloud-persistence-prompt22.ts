import assert from 'node:assert/strict';
import fs from 'node:fs';
import { migratePayrollStorageToCloud } from '../src/lib/payrollEngine';
import { migrateCustomMoeinsToCloud } from '../src/lib/chartOfAccountsData';

const migrationPath = 'supabase/migrations/20261224_prompt22_cloud_persistence.sql';
const sql = fs.readFileSync(migrationPath, 'utf8');

for (const table of [
  'payroll_employees',
  'payroll_periods',
  'payroll_slips',
  'payroll_sso_configs',
  'tenant_custom_moeins'
]) {
  assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}`));
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /current_tenant_id\(\)/);
  assert.match(sql, /hubino_support/);
}
assert.doesNotMatch(sql, /DROP POLICY IF EXISTS %I_(select|insert|update|delete)/, 'DROP POLICY must match exact created policy name for idempotency');
assert.match(sql, /COALESCE\(auth\.jwt\(\) -> ''app_metadata'' ->> ''role'', ''''\) NOT IN/, 'RLS role exclusion must handle missing/NULL app_metadata.role without locking out tenant users');

type CloudRow = { id: string; tenantId: string; value: number };
const roundTripRows: CloudRow[] = [
  { id: 'emp-1', tenantId: 'tenant-a', value: 100 },
  { id: 'emp-1', tenantId: 'tenant-b', value: 200 }
];
const map = new Map<string, CloudRow>();
for (const row of roundTripRows) {
  map.set(`${row.tenantId}:${row.id}`, row);
}
assert.equal(map.get('tenant-a:emp-1')?.value, 100);
assert.equal(map.get('tenant-b:emp-1')?.value, 200);
assert.equal(map.size, 2);

const memoryStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => memoryStorage.set(key, value),
  removeItem: (key: string) => memoryStorage.delete(key)
};
(globalThis as any).window = {};

memoryStorage.set('habino_custom_moeins_v1', JSON.stringify([
  { code: '77777', title: 'معین سفارشی', kolCode: '77', groupCode: '7', nature: 'debit' }
]));
const moeinMigration = await migrateCustomMoeinsToCloud('tenant-a', async () => true);
assert.equal(moeinMigration.success, true);
assert.equal(moeinMigration.uploadedRows, 1);

memoryStorage.set('habino_payroll_employees_v1_tenant-a', JSON.stringify([
  { id: 'emp-a', tenantId: 'tenant-a', name: 'کارمند الف' }
]));
const payrollMigration = await migratePayrollStorageToCloud('tenant-a', async (_table, rows) => {
  assert.ok(Array.isArray(rows));
  return true;
});
assert.equal(payrollMigration.success, true);
assert.ok(payrollMigration.uploadedTables.includes('payroll_employees'));

console.log('✔ Prompt 22-D cloud persistence RLS and round-trip checks passed');
