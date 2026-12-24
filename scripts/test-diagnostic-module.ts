import assert from 'node:assert/strict';
import {
  evaluateOfflineCheck,
  evaluateSynapseCheck,
  evaluateTenantIsolationCheck
} from '../src/components/DiagnosticModule';

assert.equal(
  evaluateTenantIsolationCheck('tenant-a', [{ tenantId: 'tenant-a' }, { tenant_id: 'tenant-a' }], false),
  'passed'
);
assert.equal(
  evaluateTenantIsolationCheck('tenant-a', [{ tenantId: 'tenant-b' }], false),
  'error'
);
assert.equal(
  evaluateTenantIsolationCheck('tenant-a', [], true),
  'not_applicable'
);
assert.equal(evaluateSynapseCheck(false), 'warning');
assert.equal(evaluateSynapseCheck(true), 'passed');

const offlineStatus = await evaluateOfflineCheck(false);
assert.equal(offlineStatus, 'warning');

console.log('✔ Prompt 22-B diagnostic honesty checks passed');
