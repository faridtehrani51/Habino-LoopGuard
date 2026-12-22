import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const masterPath = path.join(root, 'supabase_master_production_migration.sql');
const migrationsDir = path.join(root, 'supabase', 'migrations');
const master = fs.readFileSync(masterPath, 'utf8');
const migrations = fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort();

const errors: string[] = [];
const warnings: string[] = [];

// 1. Filename uniqueness & chronological ordering check
const filenames = new Set(migrations);
if (filenames.size !== migrations.length) {
  errors.push('Duplicate migration filenames detected.');
}
const datePrefixes = migrations.map(name => (name.match(/^(\d{8})_/) || [])[1] || '');
for (let i = 1; i < datePrefixes.length; i++) {
  if (datePrefixes[i] && datePrefixes[i - 1] && datePrefixes[i] < datePrefixes[i - 1]) {
    errors.push(`Migration out of chronological order: ${migrations[i - 1]} -> ${migrations[i]}`);
  }
}

// 2. RLS & tenant_id index coverage across master + all migrations
const allSql = [master, ...migrations.map(name => fs.readFileSync(path.join(migrationsDir, name), 'utf8'))].join('\n');

const agentTable = /CREATE TABLE IF NOT EXISTS public\.agent_roadmap_ingestion_reports/i.test(master);
const auditMigrationPath = path.join(migrationsDir, '20261219_audit_indexes_and_security_hardening.sql');
const auditMigrationSql = fs.existsSync(auditMigrationPath) ? fs.readFileSync(auditMigrationPath, 'utf8') : '';
if (!agentTable) errors.push('agent_roadmap_ingestion_reports missing from master migration.');
if (!auditMigrationSql.includes('CREATE INDEX IF NOT EXISTS idx_agent_roadmap_ingestion_reports_tenant')) {
  errors.push('20261219 audit migration missing idx_agent_roadmap_ingestion_reports_tenant index.');
}
const auditV2Path = path.join(migrationsDir, '20261224_audit_log_v2.sql');
const auditV2Sql = fs.existsSync(auditV2Path) ? fs.readFileSync(auditV2Path, 'utf8') : '';
for (const column of ['ip', 'user_agent', 'request_id', 'ticket_id', 'changes', 'summary_fa']) {
  if (!new RegExp(`ADD COLUMN IF NOT EXISTS ${column}\\b`, 'i').test(auditV2Sql)) {
    errors.push(`20261224 Audit Log v2 migration missing ${column} column.`);
  }
}
if (!/ALTER TABLE public\.agent_roadmap_ingestion_reports ENABLE ROW LEVEL SECURITY/i.test(allSql)) {
  errors.push('agent_roadmap_ingestion_reports missing ENABLE ROW LEVEL SECURITY.');
}

// Scan every CREATE TABLE [public.]<name> (...) block for tenant_id
const createTableRegex = /CREATE TABLE(?: IF NOT EXISTS)?\s+(?:public\.)?([a-z0-9_]+)\s*\(([\s\S]*?)\);/gi;
const checkedTenantTables = new Set<string>();
let match: RegExpExecArray | null;
while ((match = createTableRegex.exec(allSql)) !== null) {
  const tableName = match[1];
  const body = match[2];
  if (!/\btenant_id\b/i.test(body)) continue;
  checkedTenantTables.add(tableName);

  const hasRls = new RegExp(`ALTER TABLE(?: IF EXISTS)?\\s+(?:public\\.)?${tableName}\\s+ENABLE ROW LEVEL SECURITY`, 'i').test(allSql);
  if (!hasRls) {
    errors.push(`Tenant table public.${tableName} is missing ENABLE ROW LEVEL SECURITY.`);
  }

  const hasTenantIndex =
    new RegExp(`CREATE\\s+(?:UNIQUE\\s+)?INDEX[\\s\\S]{0,160}\\bON\\s+(?:public\\.)?${tableName}\\s*\\([^)]*\\btenant_id\\b`, 'i').test(allSql) ||
    new RegExp(`PRIMARY KEY\\s*\\([^)]*\\btenant_id\\b`, 'i').test(body);
  if (!hasTenantIndex) {
    warnings.push(`Tenant table public.${tableName} has no explicit index starting with/including tenant_id.`);
  }
}

// 3. Schema drift check: core tables & columns referenced by server.ts / supabaseSyncEngine.ts
const expectedTables = [
  'tenants',
  'tenant_users',
  'company_settings',
  'clients',
  'invoices',
  'accounting_entries',
  'transactions',
  'checks',
  'inventory_items',
  'loan_contracts',
  'document_notes',
  'invoice_note_threads',
  'invoice_note_messages',
  'crm_threads',
  'crm_thread_participants',
  'crm_messages',
  'crm_channels',
  'crm_message_attachments',
  'crm_external_file_blobs',
  'tenant_audit_logs',
  'warehouse_inventory_operations'
];
for (const tbl of expectedTables) {
  if (!new RegExp(`CREATE TABLE(?: IF NOT EXISTS)?\\s+(?:public\\.)?${tbl}\\b`, 'i').test(allSql)) {
    errors.push(`Schema drift: expected table public.${tbl} not found in SQL migrations.`);
  }
}

const serverSource = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
const syncSource = fs.readFileSync(path.join(root, 'src', 'lib', 'supabaseSyncEngine.ts'), 'utf8');
const expectedRpcs = ['current_tenant_id', 'rpc_register_invoice_atomic'];
for (const rpc of expectedRpcs) {
  if (!new RegExp(`FUNCTION\\s+(?:public\\.)?${rpc}\\b`, 'i').test(allSql)) {
    errors.push(`Schema drift: expected RPC/function public.${rpc} not found in SQL migrations.`);
  }
}
if (serverSource.includes('tenant_users') && !allSql.includes('job_title')) {
  errors.push('Schema drift: tenant_users.job_title profile column missing from migrations.');
}
if (syncSource.includes('due_date') && !/\bdue_date\b/i.test(allSql)) {
  errors.push('Schema drift: invoices.due_date missing from migrations.');
}

// 4. Optional live Postgres empty-DB replay when DATABASE_URL / SUPABASE_DB_URL is provided
const dbUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '';
if (dbUrl) {
  try {
    execFileSync('psql', ['--version'], { stdio: 'ignore' });
    console.log('Running live PostgreSQL migration replay against configured database URL...');
    execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', masterPath], { stdio: 'inherit' });
    for (const file of migrations) {
      const fullPath = path.join(migrationsDir, file);
      execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', fullPath], { stdio: 'inherit' });
    }
    console.log(`✔ Live PostgreSQL replay succeeded (${migrations.length} migrations).`);
  } catch (err) {
    errors.push(`Live PostgreSQL migration replay failed or psql is unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }
} else {
  console.log('ℹ Live PostgreSQL replay skipped (DATABASE_URL / SUPABASE_DB_URL not set); static RLS/index/drift audit executed.');
}

if (warnings.length > 0) {
  console.warn(`⚠ Migration index warnings (${warnings.length}):\n` + warnings.map(w => `  - ${w}`).join('\n'));
}

if (errors.length > 0) {
  console.error('❌ Schema drift / migration audit failed:\n' + errors.join('\n'));
  process.exit(1);
}

console.log(`✅ Schema drift & migration audit passed (${migrations.length} migrations, ${checkedTenantTables.size} tenant tables verified for RLS).`);
