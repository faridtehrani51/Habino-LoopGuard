import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const migration = read('supabase/migrations/20261226_tenant_crm_and_invoice_notes.sql');
const referralMigration = read('supabase/migrations/20261227_crm_referral_user_access.sql');
const defaultCrmAccessMigration = read('supabase/migrations/20261228_crm_default_member_access.sql');
const unreadNotificationsMigration = read('supabase/migrations/20261229_crm_unread_notifications.sql');
const crmWorkflowMigration = read('supabase/migrations/20261230_crm_thread_workflow.sql');
const crmAllTenantAccessMigration = read('supabase/migrations/20261231_crm_all_tenant_access.sql');
const crmMembershipMigration = read('supabase/migrations/20270101_crm_private_channels_and_membership.sql');
const preview = read('src/components/InvoicePreview.tsx');
const notes = read('src/components/DocumentNotesPanel.tsx');
const crm = read('src/components/TenantCrm.tsx');
const crmMemberPicker = read('src/components/CrmMemberPicker.tsx');
const settings = read('src/components/Settings.tsx');
const invoices = read('src/components/Invoices.tsx');
const app = read('src/App.tsx');
const appHub = read('src/components/AppHub.tsx');
const auth = read('src/lib/authEngine.ts');
const permissions = read('src/components/UserManagementView.tsx');
const dashboard = read('src/components/Dashboard.tsx');
const notificationBell = read('src/components/common/NotificationBellPopover.tsx');

for (const table of [
  'crm_threads',
  'crm_thread_participants',
  'crm_messages',
  'crm_channels',
  'crm_message_attachments',
  'crm_external_file_blobs',
  'tenant_audit_logs'
]) {
  assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}`));
  assert.match(migration, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`));
  assert.match(migration, new RegExp(`ALTER TABLE public\\.${table} FORCE ROW LEVEL SECURITY`));
}

assert.match(migration, /crm_is_active_member[\s\S]*tu\.tenant_id::text = p_tenant_id[\s\S]*tu\.status = 'active'/);
assert.match(migration, /CREATE POLICY crm_threads_select[\s\S]*crm_can_access_thread\(tenant_id, id\)/);
assert.match(migration, /CREATE POLICY crm_messages_insert[\s\S]*author_id::text = auth\.uid\(\)::text/);
assert.match(migration, /CREATE POLICY tenant_audit_logs_owner_select[\s\S]*crm_is_tenant_owner\(tenant_id\)/);
assert.match(migration, /CREATE POLICY crm_message_attachments_access/);
assert.match(migration, /REVOKE ALL ON public\.crm_message_attachments FROM authenticated/);
assert.match(migration, /crm_list_safe_attachments[\s\S]*crm_can_view_source_document[\s\S]*'restricted', true/);
assert.match(migration, /crm_log_document_access_request/);
assert.match(migration, /crm_can_access_storage_object[\s\S]*crm_can_access_thread/);
assert.match(migration, /crm_can_upload_storage_object[\s\S]*crm_can_write\(v_tenant_id\)/);
assert.ok(migration.includes("p_tenant_id || '/' || p_sha256"));
assert.match(migration, /INSERT INTO public\.crm_threads[\s\S]*FROM public\.invoice_note_threads/);
assert.match(migration, /INSERT INTO public\.crm_messages[\s\S]*FROM public\.invoice_note_messages/);
assert.match(migration, /legacy_invoice_note/);
assert.doesNotMatch(migration, /DROP TABLE\s+(?:IF EXISTS\s+)?public\.invoice_note_(?:threads|messages)/i);
assert.match(migration, /CREATE POLICY document_notes_tenant_update[\s\S]*author_id::text = auth\.uid\(\)::text/);
assert.match(migration, /DROP POLICY IF EXISTS document_notes_tenant_select[\s\S]*crm_is_active_member\(tenant_id\)/);
assert.match(migration, /CREATE TRIGGER document_notes_validate_identity/);
assert.match(migration, /created_by uuid NOT NULL DEFAULT auth\.uid\(\)/);
assert.match(migration, /author_id uuid NOT NULL DEFAULT auth\.uid\(\)/);
for (const [trigger, table] of [
  ['crm_channels_touch_updated_at', 'crm_channels'],
  ['crm_threads_touch_updated_at', 'crm_threads'],
  ['crm_threads_identity_guard', 'crm_threads'],
  ['crm_threads_creator_participant', 'crm_threads'],
  ['crm_threads_audit', 'crm_threads'],
  ['crm_channels_audit', 'crm_channels'],
  ['crm_participants_audit', 'crm_thread_participants'],
  ['crm_messages_audit', 'crm_messages'],
  ['crm_attachments_audit', 'crm_message_attachments']
]) {
  assert.match(
    migration,
    new RegExp(`DROP TRIGGER IF EXISTS ${trigger} ON public\\.${table};[\\s\\S]{0,100}CREATE TRIGGER ${trigger}`)
  );
}
assert.doesNotMatch(migration, /document_notes[\s\S]{0,100}has_tenant_access/);
assert.match(referralMigration, /CREATE OR REPLACE FUNCTION public\.crm_list_referral_users/);
assert.match(referralMigration, /WHERE tu\.id::text = p_user_id::text/);
assert.match(referralMigration, /tu\.status = 'active'[\s\S]*crm_user_has_crm_access\(p_tenant_id, tu\.id::uuid\)/);
assert.match(referralMigration, /crm_user_can_view_source_document\(p_tenant_id, p_doc_type, tu\.id::uuid\)/);
assert.match(referralMigration, /COALESCE\(NULLIF\(btrim\(tu\.full_name\), ''\), tu\.email\)::text,[\s\S]*tu\.email::text,[\s\S]*tu\.role::text,[\s\S]*tu\.status::text/);
assert.match(referralMigration, /CREATE POLICY crm_thread_participants_insert[\s\S]*crm_can_add_participant\(tenant_id, thread_id, user_id\)/);
assert.match(referralMigration, /CREATE OR REPLACE FUNCTION public\.crm_can_access_thread[\s\S]*crm_user_has_crm_access\(p_tenant_id, auth\.uid\(\)\)/);
assert.match(referralMigration, /crm:access/);
assert.match(defaultCrmAccessMigration, /permissions_customized IS FALSE[\s\S]*role IN \([\s\S]*'tenant_accountant'[\s\S]*'tenant_cashier'[\s\S]*'tenant_inventory'[\s\S]*'tenant_auditor'/);
assert.match(defaultCrmAccessMigration, /permissions = permissions \|\| '\["crm:access"\]'::jsonb/);
assert.doesNotMatch(defaultCrmAccessMigration, /permissions_customized IS TRUE/);
assert.match(unreadNotificationsMigration, /ADD COLUMN IF NOT EXISTS last_read_at timestamptz/);
assert.match(unreadNotificationsMigration, /crm_list_unread_notifications[\s\S]*participant\.user_id::text = auth\.uid\(\)::text[\s\S]*thread\.tenant_id = p_tenant_id/);
assert.match(unreadNotificationsMigration, /crm_message\.author_id::text <> auth\.uid\(\)::text/);
assert.match(unreadNotificationsMigration, /thread\.thread_type = 'channel' OR participant\.user_id IS NOT NULL/);
assert.match(unreadNotificationsMigration, /participant\.created_at, thread\.created_at/);
assert.match(unreadNotificationsMigration, /crm_can_access_thread\(p_tenant_id, thread\.id\)/);
assert.match(unreadNotificationsMigration, /crm_mark_thread_read[\s\S]*crm_can_access_thread\(p_tenant_id, p_thread_id\)[\s\S]*IF v_thread_type = 'channel'[\s\S]*ON CONFLICT \(tenant_id, thread_id, user_id\)/);
assert.match(unreadNotificationsMigration, /SET last_read_at = now\(\)/);
assert.match(unreadNotificationsMigration, /REVOKE ALL ON FUNCTION public\.crm_list_unread_notifications\(text, integer\) FROM PUBLIC, anon/);
assert.match(unreadNotificationsMigration, /TO authenticated, service_role/);
assert.match(crmWorkflowMigration, /CREATE TABLE IF NOT EXISTS public\.crm_thread_events/);
assert.match(crmWorkflowMigration, /ALTER TABLE public\.crm_thread_events FORCE ROW LEVEL SECURITY/);
assert.match(crmWorkflowMigration, /CREATE POLICY crm_thread_events_select[\s\S]*crm_can_access_thread\(tenant_id, thread_id\)/);
assert.match(crmWorkflowMigration, /CREATE OR REPLACE FUNCTION public\.crm_forward_message[\s\S]*'thread_forwarded'/);
assert.match(crmWorkflowMigration, /CREATE OR REPLACE FUNCTION public\.crm_log_thread_report[\s\S]*'thread_report_logged'/);
assert.match(crmWorkflowMigration, /crm_audit_thread_event[\s\S]*INSERT INTO public\.tenant_audit_logs[\s\S]*NEW\.event_type/);
assert.match(crmWorkflowMigration, /crm_list_thread_summaries[\s\S]*crm_can_access_thread\(p_tenant_id, thread\.id\)/);
assert.match(crmAllTenantAccessMigration, /crm_user_has_crm_access[\s\S]*tu\.status = 'active'/);
assert.match(crmAllTenantAccessMigration, /crm_is_active_member\(p_tenant_id\)/);
assert.doesNotMatch(crmAllTenantAccessMigration, /crm_user_has_crm_access[\s\S]*crm:access/);
assert.match(crmAllTenantAccessMigration, /crm_can_write[\s\S]*tu\.role <> 'tenant_auditor'/);

assert.match(preview, /documentType="invoice"[\s\S]*documentId=\{invoice\.id\}[\s\S]*tenantId=\{invoice\.tenantId \|\| activeTenantId\}/);
assert.match(preview, /habino:open-crm/);
assert.match(preview, /onOpenCrm=\{canAccessModule\('crm'\)\.allowed \?/);
assert.match(preview, /invoiceRef: invoice\.id/);
assert.match(preview, /documentRef: invoice\.id/);
assert.match(notes, /ارجاع به CRM/);
assert.match(notes, /\.from\('document_notes'\)\s*\.update\(values\)/);
assert.match(notes, /editingId/);
assert.doesNotMatch(notes, /شماره فاکتور \*|تاریخ فاکتور \*|مبلغ فاکتور \*/);
assert.match(notes, /author_id === currentUser\?\.id/);

assert.match(crm, /type CrmThreadType = 'direct' \| 'channel' \| 'conference'/);
assert.match(crm, /archived_at: restoring \? null : new Date\(\)\.toISOString\(\)/);
assert.match(crm, /setThreadFilter/);
assert.match(crm, /restoring \? null : new Date\(\)\.toISOString\(\)/);
assert.match(crm, /CrmMemberPicker[\s\S]{0,250}selectedIds=\{recipientIds\}[\s\S]{0,100}onChange=\{setRecipientIds\}/);
assert.match(crm, /import \{ CrmMemberPicker, type CrmPickerUser \} from '\.\/CrmMemberPicker'/);
assert.match(crm, /conference/);
assert.match(crm, /crm_add_attachment/);
assert.match(crm, /crypto\.subtle\.digest\('SHA-256'/);
assert.match(crm, /crm_list_safe_attachments/);
assert.match(crm, /crm_list_thread_summaries/);
assert.match(crm, /data-testid="crm-thread-list"/);
assert.match(crm, /data-testid="crm-thread-detail"/);
assert.match(crm, /بازگشت به فهرست پرونده‌ها/);
assert.match(crm, /crm_forward_message/);
assert.match(crm, /crm_log_thread_report/);
assert.match(crm, /thread_forwarded/);
assert.match(crm, /thread_report_logged/);
assert.match(crm, /doc_snapshot_json\?\.restricted === true/);
assert.match(crm, /crm_log_document_access_request/);
assert.doesNotMatch(crm, /(?:created_by|author_id|assigned_by):\s*currentUser\.id/);
assert.match(crm, /\.rpc\('crm_list_referral_users'/);
assert.match(crm, /window\.setInterval\(\(\) => void refreshReferralUsers\(\), 30_000\)/);
assert.match(crmMemberPicker, /roleLabels\[user\.role\] \|\| user\.role/);
assert.match(crmMemberPicker, /user\.status === 'active'/);
assert.match(crm, /roleLabels=\{roleLabels\}/);
assert.match(crm, /\.rpc\('crm_create_thread_atomic',\s*\{/);
assert.match(crm, /p_recipient_ids: threadType === 'channel' \? \[\] : recipientIds/);
assert.match(
  crmMembershipMigration,
  /CREATE OR REPLACE FUNCTION public\.crm_create_thread_atomic[\s\S]*INSERT INTO public\.crm_threads[\s\S]*auth\.uid\(\)[\s\S]*INSERT INTO public\.crm_thread_participants[\s\S]*INSERT INTO public\.crm_messages/
);
assert.match(crm, /crm-attachments/);
assert.match(crm, /crm_log_audit_export/);
assert.match(crm, /exportLogs\('csv'\)/);
assert.match(crm, /exportLogs\('json'\)/);
assert.match(crm, /currentUser\?\.role !== 'tenant_owner'/);
assert.match(crm, /initialThreadId && threads\.some\(thread => thread\.id === initialThreadId\)/);
assert.match(crm, /crm_mark_thread_read/);
assert.match(crm, /onThreadRead\?\.\(\)/);
assert.match(crm, /showThreadComposer && <form onSubmit=\{createThread\}/);
assert.match(crm, /showChannelComposer && <form onSubmit=\{createChannel\}/);
assert.match(crm, /aria-label="جست‌وجوی پرونده‌ها"/);
const threadListView = crm.slice(crm.indexOf('data-testid="crm-thread-list"'), crm.indexOf('{forwardMessage && selectedThread'));
assert.doesNotMatch(threadListView, /timelineItems|message\.body|crm-reply|uploadExternalFile/);

assert.doesNotMatch(invoices, /InvoiceNotesInbox|اینباکس یادداشت فاکتور/);
assert.doesNotMatch(settings, /InvoiceNotesInbox|invoice_notes/);
assert.match(settings, /TenantCrmAuditLogs/);
assert.match(app, /id: 'crm', label: 'CRM و گفت‌وگوی داخلی'/);
assert.match(app, /isCrmRoute/);
assert.match(appHub, /id: 'crm'[\s\S]*badge: 'افزونه فعال · رایگان'/);
assert.match(crm, /getCrmThreadIdFromPath/);
assert.match(app, /activeTab === 'crm'[\s\S]*<TenantCrm/);
assert.match(app, /crm_list_unread_notifications/);
assert.match(app, /crmNotificationState\.scope === crmScope/);
assert.match(app, /setCrmInitialThreadId\(notification\.threadId\)/);
assert.match(app, /initialThreadId=\{crmInitialThreadId\}/);
assert.match(dashboard, /onNavigate\('crm'\)[\s\S]*id="quick-crm-btn"/);
assert.doesNotMatch(app, /invoice_notes|اینباکس یادداشت فاکتور/);
assert.match(auth, /crm: \['crm:access'\]/);
assert.match(auth, /if \(moduleId === 'crm' && !isPlatformUser\)[\s\S]*return \{ allowed: true \}/);
assert.match(permissions, /crm:access/);
assert.match(permissions, /فعال برای همه کاربران/);
assert.match(permissions, /disabled=\{permission\.id === 'crm:access'\}/);
assert.match(notificationBell, /crmUnreadCount \+ \(seenToday \? 0 : otherNotificationCount\)/);
assert.match(notificationBell, /onNavigate\(notification\)/);

console.log('✅ Invoice preview notes, tenant CRM/RLS, safe attachments and owner audit regressions passed.');
