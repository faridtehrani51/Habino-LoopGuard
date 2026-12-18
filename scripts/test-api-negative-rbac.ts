import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const root = process.cwd();
const serverSource = fs.readFileSync(path.join(root, 'server.ts'), 'utf8');
const distServer = path.join(root, 'dist', 'server.cjs');

const errors: string[] = [];

// 1. Static source verification of protected Express routes & guards
const sensitiveRoutes = [
  '/api/auth/tenant-users',
  '/api/auth/tenant-role-permissions',
  '/api/supabase/data/',
  '/api/tenant/factory-reset',
  '/api/admin/licenses/issue',
  '/api/system-audit/events',
  '/api/gemini/voice-synapse'
];
for (const route of sensitiveRoutes) {
  if (!serverSource.includes(route)) {
    errors.push(`Sensitive route missing in server.ts: ${route}`);
  }
}
for (const guard of [
  'verifySupabaseBridgeTenantAccess',
  'requireTenantOwnerForMembers',
  'requireAuthenticatedAiUser'
]) {
  if (!serverSource.includes(guard)) {
    errors.push(`Security guard helper missing in server.ts: ${guard}`);
  }
}

const getFreePort = async (): Promise<number> =>
  new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 4198;
      srv.close(() => resolve(port));
    });
  });

const startLoopbackServer = async (port: number): Promise<ChildProcess> => {
  const child = spawn('node', [distServer], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      SUPABASE_URL: '',
      VITE_SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      VITE_SUPABASE_ANON_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: ''
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for negative-RBAC test server')), 15_000);
    child.stdout?.on('data', chunk => {
      if (chunk.toString('utf8').includes('listening on')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`Negative-RBAC test server exited early with code ${code}`));
    });
  });

  return child;
};

async function assertDenied(
  baseUrl: string,
  method: string,
  urlPath: string,
  label: string,
  headers: Record<string, string> = {},
  body?: unknown,
  allowedStatuses: number[] = [401, 403]
) {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!allowedStatuses.includes(response.status)) {
    errors.push(`[${label}] ${method} ${urlPath} expected HTTP ${allowedStatuses.join('/')}, got ${response.status}`);
  }
}

async function main() {
  let spawnedServer: ChildProcess | null = null;
  let baseUrl = process.env.TEST_API_BASE_URL?.replace(/\/$/, '') || '';
  const tenantA = process.env.TEST_TENANT_A_ID || '11111111-1111-4111-8111-111111111111';
  const tenantB = process.env.TEST_TENANT_B_ID || '22222222-2222-4222-8222-222222222222';

  try {
    if (!baseUrl && fs.existsSync(distServer)) {
      const port = await getFreePort();
      spawnedServer = await startLoopbackServer(port);
      baseUrl = `http://127.0.0.1:${port}`;
      console.log(`[RBAC Negative] Spawned real Express server on ${baseUrl}`);
    }

    if (baseUrl) {
      const unconfiguredFailClosed = Boolean(spawnedServer);
      const authClientDependentStatuses = unconfiguredFailClosed ? [401, 403, 503] : [401, 403];

      // Unauthenticated negative HTTP checks against real Express routes
      const unauthChecks: Array<[string, string, unknown?, number[]?]> = [
        ['GET', `/api/auth/tenant-users?tenantId=${tenantA}`],
        ['DELETE', `/api/auth/tenant-users/user-target?tenantId=${tenantA}`],
        ['PATCH', `/api/auth/tenant-role-permissions`, { tenantId: tenantA, rolePermissionTemplates: { tenant_cashier: ['accounting:manage_payroll'] } }],
        ['POST', `/api/supabase/data/push`, { tenantId: tenantA, table: 'invoices', rows: [] }],
        ['POST', `/api/tenant/factory-reset`, { tenantId: tenantA }],
        ['POST', `/api/admin/licenses/issue`, { tenantId: tenantA, tier: 'enterprise' }],
        ['GET', `/api/system-audit/events?tenantId=${tenantA}`],
        ['POST', `/api/system-audit/events`, { tenantId: tenantA, action: 'test' }],
        ['POST', `/api/gemini/voice-synapse`, { message: 'سلام' }, authClientDependentStatuses]
      ];
      for (const [method, urlPath, body, allowed] of unauthChecks) {
        await assertDenied(baseUrl, method, urlPath, 'unauth', {}, body, allowed);
      }

      // Forged/invalid Bearer token + spoofed header role must still be rejected (fail-closed)
      await assertDenied(
        baseUrl,
        'POST',
        '/api/supabase/data/push',
        'forged-jwt',
        {
          Authorization: 'Bearer invalid.forged.token',
          'x-user-role': 'super_admin',
          'x-tenant-id': tenantA
        },
        { tenantId: tenantA, table: 'clients', rows: [{ id: 'c1', tenant_id: tenantB }] },
        authClientDependentStatuses
      );
      await assertDenied(
        baseUrl,
        'DELETE',
        `/api/auth/tenant-users/user-target?tenantId=${tenantA}`,
        'spoofed-header-owner',
        {
          'x-user-role': 'tenant_owner',
          'x-tenant-id': tenantA
        }
      );
      console.log(`✔ Live Express HTTP negative-RBAC checks passed (${unauthChecks.length + 2} denied probes)`);

      // Optional credentialed staging JWT role/cross-tenant negative checks
      const credentialedRuns: Array<[string, string | undefined, string, string, unknown?]> = [
        ['cashier->payroll-perms', process.env.TEST_JWT_CASHIER, 'PATCH', '/api/auth/tenant-role-permissions', { tenantId: tenantA, rolePermissionTemplates: { tenant_cashier: ['accounting:manage_payroll'] } }],
        ['inventory->tenant-users', process.env.TEST_JWT_INVENTORY, 'GET', `/api/auth/tenant-users?tenantId=${tenantA}`],
        ['auditor->delete-member', process.env.TEST_JWT_AUDITOR, 'DELETE', `/api/auth/tenant-users/user-target?tenantId=${tenantA}`],
        ['support-no-consent->audit', process.env.TEST_JWT_SUPPORT, 'GET', `/api/system-audit/events?tenantId=${tenantA}`],
        ['tenantB->tenantA-users', process.env.TEST_JWT_TENANT_B, 'GET', `/api/auth/tenant-users?tenantId=${tenantA}`],
        ['tenantB->tenantA-push', process.env.TEST_JWT_TENANT_B, 'POST', '/api/supabase/data/push', { tenantId: tenantA, table: 'invoices', rows: [] }]
      ];
      let liveCredCount = 0;
      for (const [label, jwt, method, urlPath, body] of credentialedRuns) {
        if (!jwt) continue;
        liveCredCount += 1;
        await assertDenied(baseUrl, method, urlPath, label, { Authorization: `Bearer ${jwt}` }, body);
      }
      if (liveCredCount > 0) {
        console.log(`✔ Credentialed JWT negative-RBAC / cross-tenant B→A checks passed (${liveCredCount} probes)`);
      } else {
        console.log('ℹ Credentialed staging JWT suite skipped (TEST_JWT_* env vars not supplied).');
      }
    } else {
      console.log('ℹ No TEST_API_BASE_URL or dist/server.cjs found; ran static route/guard audit only.');
    }

    if (errors.length) {
      console.error('❌ API negative RBAC gate failed:\n' + errors.join('\n'));
      process.exit(1);
    }
    console.log('✅ API negative RBAC static/loopback/live gate passed.');
  } finally {
    if (spawnedServer) {
      spawnedServer.kill('SIGTERM');
    }
  }
}

main().catch(err => {
  console.error('❌ API negative RBAC suite error:', err);
  process.exit(1);
});
