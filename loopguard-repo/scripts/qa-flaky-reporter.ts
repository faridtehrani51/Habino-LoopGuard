import fs from 'node:fs';
import path from 'node:path';

interface FlakyEntry {
  testId: string;
  tier?: 'P0' | 'P1' | 'P2';
  reason: string;
  owner?: string;
  addedAt: string;
  expiresAt: string;
}

interface FlakyQuarantineFile {
  quarantined: FlakyEntry[];
  expiresAt: string | null;
  policy: string;
}

const P0_NON_QUARANTINABLE_RE = /(security|rls|rbac|secret|accounting|formula|core-accounting|equity|tenant-isolation|schema-drift|audit:system|factory-reset)/i;

function main() {
  const root = process.cwd();
  const quarantinePath = path.join(root, 'scripts', 'qa-flaky-quarantine.json');
  const reportDir = path.join(root, 'artifacts', 'qa-reports');
  fs.mkdirSync(reportDir, { recursive: true });

  if (!fs.existsSync(quarantinePath)) {
    throw new Error('scripts/qa-flaky-quarantine.json is missing.');
  }

  const raw = JSON.parse(fs.readFileSync(quarantinePath, 'utf8')) as FlakyQuarantineFile;
  if (!Array.isArray(raw.quarantined)) {
    throw new Error('scripts/qa-flaky-quarantine.json: quarantined must be an array.');
  }

  const now = Date.now();
  const errors: string[] = [];
  const active: FlakyEntry[] = [];
  const expired: FlakyEntry[] = [];

  for (const entry of raw.quarantined) {
    if (!entry.testId || !entry.reason || !entry.expiresAt) {
      errors.push(`Invalid quarantine entry (missing testId/reason/expiresAt): ${JSON.stringify(entry)}`);
      continue;
    }
    if (entry.tier === 'P0' || P0_NON_QUARANTINABLE_RE.test(entry.testId)) {
      errors.push(`Policy violation: P0 security/accounting test "${entry.testId}" must NEVER be quarantined.`);
      continue;
    }
    const expiryMs = Date.parse(entry.expiresAt);
    if (!Number.isFinite(expiryMs)) {
      errors.push(`Invalid expiresAt date for "${entry.testId}": ${entry.expiresAt}`);
      continue;
    }
    if (expiryMs < now) expired.push(entry);
    else active.push(entry);
  }

  if (expired.length > 0) {
    errors.push(`Expired flaky quarantine entries must be resolved or removed: ${expired.map(e => e.testId).join(', ')}`);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    policy: raw.policy,
    status: errors.length === 0 ? 'pass' : 'fail',
    totalQuarantined: raw.quarantined.length,
    activeQuarantinedCount: active.length,
    expiredQuarantinedCount: expired.length,
    activeQuarantined: active,
    expiredQuarantined: expired,
    errors,
    liveInfrastructureGates: {
      hasDatabaseUrl: Boolean(process.env.DATABASE_URL || process.env.SUPABASE_DB_URL),
      hasTestApiBaseUrl: Boolean(process.env.TEST_API_BASE_URL),
      hasRoleJwts: Boolean(
        process.env.TEST_JWT_CASHIER ||
        process.env.TEST_JWT_INVENTORY ||
        process.env.TEST_JWT_AUDITOR ||
        process.env.TEST_JWT_TENANT_B
      )
    }
  };

  fs.writeFileSync(path.join(reportDir, 'latest.json'), JSON.stringify(report, null, 2), 'utf8');

  if (errors.length > 0) {
    console.error('❌ QA Flaky Quarantine Gate Failed:\n' + errors.join('\n'));
    process.exit(1);
  }

  console.log(
    `✅ QA Flaky Quarantine & Pipeline Report passed (active=${active.length}, expired=${expired.length}, report=artifacts/qa-reports/latest.json).`
  );
}

main();
