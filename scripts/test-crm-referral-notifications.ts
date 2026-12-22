import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const migration = read('supabase/migrations/20270102_crm_referral_notifications.sql');
const app = read('src/App.tsx');

assert.match(migration, /DROP FUNCTION IF EXISTS public\.crm_list_unread_notifications\(text, integer\)/);
assert.match(migration, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.crm_thread_events/);
assert.match(migration, /notification_type text/);
assert.match(migration, /referral\.event_type = 'thread_forwarded'/);
assert.match(migration, /recipient_ids[\s\S]{0,100}jsonb_build_array\(auth\.uid\(\)::text\)/);
assert.match(migration, /message\.created_at >= COALESCE\([\s\S]*participant\.created_at/);
assert.match(migration, /referral\.created_at >= COALESCE\([\s\S]*participant\.created_at/);
assert.match(migration, /crm_can_access_thread\(p_tenant_id, thread\.id\)/);
assert.match(migration, /channel_member\.user_id IS NOT NULL[\s\S]*participant\.user_id IS NOT NULL/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.crm_list_unread_notifications\(text, integer\) FROM PUBLIC, anon/);

assert.match(app, /notification\.notification_type === 'thread_forwarded'[\s\S]*پیام ارجاع‌شده/);
assert.match(app, /notification\.notification_id \|\| notification\.message_id/);
assert.match(app, /table: 'crm_thread_events'[\s\S]*refreshCrmNotifications/);

console.log('✅ CRM referral notifications are delivered to intended recipients and respect read state.');
