import fs from 'fs';
import path from 'path';

const root = process.cwd();
const migration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20261207_support_ticket_workspace.sql'),
  'utf8'
);
const service = fs.readFileSync(path.join(root, 'src', 'lib', 'supportMessagingService.ts'), 'utf8');
const workspace = fs.readFileSync(path.join(root, 'src', 'components', 'SupportMessagingCenter.tsx'), 'utf8');
const adminPanel = fs.readFileSync(path.join(root, 'src', 'components', 'HabinoAdminPanel.tsx'), 'utf8');
const securitySuite = fs.readFileSync(path.join(root, 'scripts', 'run-security-and-rls-tests.ts'), 'utf8');

const checks: Array<{ name: string; passed: boolean }> = [];
const check = (name: string, passed: boolean) => checks.push({ name, passed });
const getFunction = (name: string) => {
  const start = migration.indexOf(`FUNCTION public.${name}(`);
  if (start < 0) return '';
  const end = migration.indexOf('$function$;', start);
  return end < 0 ? '' : migration.slice(start, end + '$function$;'.length);
};

check(
  'ticket triage fields and constrained values are migrated',
  [
    'category TEXT NOT NULL DEFAULT',
    'priority TEXT NOT NULL DEFAULT',
    'assigned_to UUID REFERENCES auth.users',
    'assigned_to_name TEXT',
    'escalated_to_manager BOOLEAN NOT NULL DEFAULT FALSE',
    'escalation_reason TEXT',
    'escalated_at TIMESTAMPTZ',
    'archived_by UUID REFERENCES auth.users',
    "('general', 'technical', 'accounting', 'license', 'bug_report')",
    "('normal', 'high', 'urgent')"
  ].every(fragment => migration.includes(fragment))
);

check(
  'archive and reopen RPCs enforce support roles and record durable events',
  ['rpc_archive_support_conversation', 'rpc_reopen_support_conversation'].every(name => {
    const body = getFunction(name);
    return body.includes('SECURITY DEFINER') &&
      body.includes("current_platform_admin_tier(), '') NOT IN ('founder', 'support')") &&
      body.includes('RETURNING conversation.* INTO') &&
      body.includes('IF NOT FOUND THEN') &&
      body.includes('support_ticket_events');
  }) &&
    migration.includes('GRANT EXECUTE ON FUNCTION public.rpc_archive_support_conversation(UUID) TO authenticated') &&
    migration.includes('GRANT EXECUTE ON FUNCTION public.rpc_reopen_support_conversation(UUID) TO authenticated')
);

check(
  'triage writes and event history are atomic and validate support assignees',
  getFunction('rpc_update_support_ticket_triage').includes('FOR UPDATE') &&
    getFunction('rpc_update_support_ticket_triage').includes('auth.users AS user_row') &&
    getFunction('rpc_update_support_ticket_triage').includes("user_row.raw_app_meta_data ->> 'role' = 'hubino_support'") &&
    getFunction('rpc_update_support_ticket_triage').includes("'category_changed'") &&
    getFunction('rpc_update_support_ticket_triage').includes("'assigned'") &&
      getFunction('rpc_update_support_ticket_triage').includes("'escalated'") &&
      getFunction('rpc_request_support_handoff').includes("'support_requested'")
);

check(
  'inbox RPC filters on the server and returns a bounded page with total count',
  getFunction('rpc_list_support_inbox')
    .includes('p_view TEXT DEFAULT') &&
    getFunction('rpc_list_support_inbox').includes('p_search TEXT DEFAULT') &&
    getFunction('rpc_list_support_inbox').includes('p_category TEXT DEFAULT') &&
    getFunction('rpc_list_support_inbox').includes('p_limit INTEGER DEFAULT') &&
    getFunction('rpc_list_support_inbox').includes('p_offset INTEGER DEFAULT') &&
    getFunction('rpc_list_support_inbox').includes('COUNT(*) OVER () AS total_count') &&
    getFunction('rpc_list_support_inbox').includes('LIMIT v_limit OFFSET v_offset') &&
    migration.includes('DROP FUNCTION IF EXISTS public.rpc_list_support_inbox()')
);

check(
  'service checks the authenticated session before every support RPC and archives only through RPC',
  service.includes('client.auth.getSession()') &&
    service.includes('const client = await ensureSupportSession()') &&
    service.includes("client.rpc('rpc_archive_support_conversation'") &&
    service.includes("client.rpc('rpc_reopen_support_conversation'") &&
    service.includes("client.rpc('rpc_update_support_ticket_triage'") &&
    service.includes("client.rpc('rpc_list_support_ticket_events'") &&
    service.includes("client.rpc('rpc_list_support_agents'") &&
    !service.includes(".from('support_conversations')\n    .update(")
);

check(
  'support directory is integrated while privileged actions remain tier-gated',
  workspace.includes('بازگشت به لیست تیکت‌ها') &&
    workspace.includes('نیاز به پاسخ فوری') &&
    workspace.includes('ارجاع‌شده به من') &&
    workspace.includes('گزارش‌شده به مدیر') &&
    workspace.includes('بایگانی‌شده') &&
    workspace.includes('صفحه بعد') &&
    workspace.includes('ticketEventPresentation') &&
    workspace.includes('اولویت تیکت') &&
    workspace.includes('پرونده ۳۶۰ درجه مستأجر') &&
    workspace.includes('data-support-tab="directory"') &&
    workspace.includes('id="support-integrated-tenant-directory"') &&
    workspace.includes('{onEditTenant && (') &&
    workspace.includes('{onOpenTenantLicense && (') &&
    adminPanel.includes('onEditTenant={canManageOperators ?') &&
    adminPanel.includes('onOpenTenantLicense={canViewBilling ?') &&
    workspace.includes("mode: 'tenant' | 'support'") &&
    workspace.includes('{isSupport ? (')
);

check(
  'release security checks include support ticket access and tenant UI isolation',
  securitySuite.includes('supportWorkspaceSql') &&
    securitySuite.includes('SEC-SUPPORT-07') &&
    securitySuite.includes('SEC-SUPPORT-10') &&
    securitySuite.includes('SEC-CLEAN-TENANT-UI-01')
);

const failures = checks.filter(result => !result.passed);
for (const result of checks) {
  console.log(`${result.passed ? 'PASS' : 'FAIL'} | ${result.name}`);
}

if (failures.length > 0) {
  process.exitCode = 1;
} else {
  console.log(`\nSupport workspace regression checks passed: ${checks.length}`);
}
