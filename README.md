<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/36272dcb-eaf1-40e2-abbf-11b392519f79

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

The development server uses `vite-plugin-mkcert` to serve the app over HTTPS at
`https://localhost:3000`. On first run, mkcert may need to install its local
certificate authority; approve the operating-system prompt if shown. HTTPS is
required for browser features such as camera access. The Express API runs on
port `3001` by default and is proxied through Vite. Set `API_PORT` to change
the API port.

### OmniRoute AI provider

The server-side AI gateway prefers `OMNIROUTE_API_KEY`, with optional
`OMNIROUTE_BASE_URL` and `OMNIROUTE_MODEL` settings. Keep provider keys in the
server `.env` only; do not use `VITE_` variables for secrets. The previous
`OMNIRUTE_*` spelling is also accepted for existing local configurations.
Restart the server after changing provider settings. When neither OmniRoute
nor OpenAI is available, the gateway continues to fall back to Gemini and the
local Synapse engine.

For a PWA that stays available after the Windows host's network IP changes,
open and install it on that same host using `https://localhost:3000` rather than
the printed network IP. If you install on another device on the LAN, reserve a
fixed DHCP address for the Windows host in the router and use that address;
the other device must also trust the mkcert root certificate. Install the
development certificate only on devices you control.

### Tenant account recovery

Set `APP_PUBLIC_URL` in the server environment to the canonical HTTPS origin
where users access the deployed app (for example, `https://accounts.example.com`).
Add the origin's redirect URLs (for example, `https://accounts.example.com/**`)
to Supabase Authentication's **URL Configuration** allowlist. Invitation and
password recovery links use this configured public origin instead of the
browser's current host, which may be a local or private-network address.
Production recovery is blocked when the app is opened on a local/private IP and
`APP_PUBLIC_URL` is missing. Restart the server after changing the setting.

### Tenant member invitation email

Invitation emails are sent by Supabase Auth. The sender address and SMTP
credentials are **project-wide provider settings**, not tenant settings, and
must not be entered into the app or a browser-visible environment variable.
Configure a verified sender and custom SMTP provider in the Supabase dashboard
under **Project → Authentication → SMTP Settings**. Also verify the sender
domain with that provider (SPF/DKIM), enable email signups, and allow the
application redirect URL under **Authentication → URL Configuration**.

Supabase's default email service is restricted to project team addresses and
has low sending limits; it is for testing only. An error such as “Email address
not authorized” means custom SMTP has not been configured for general
recipients. `APP_PUBLIC_URL` only determines where invite links return; it does
not configure the sender or SMTP delivery.

## Document diagnostics

The invoice trace panel records document registration, updates, deletion guards,
cloud fetches, and synchronization outcomes. The local audit log stores the most
recent 300 events in the current browser. Events contain only a random correlation
ID, tenant ID, event type, status, and a sanitized reason code; invoice numbers,
customer data, and monetary values are not included.

To enable cloud diagnostics, apply
`supabase/migrations/20261024_document_diagnostic_events.sql` after the existing
tenant/RLS migrations. Cloud writes require an authenticated Supabase session and
are restricted by `current_tenant_id()`. Tenants can download a sanitized support
report from Diagnostics; support-role Supabase sessions can view a tenant's cloud
events. Cloud records are readable for 30 days.

## System audit trail

Apply `supabase/migrations/20261025_system_audit_events.sql` after the tenant/RLS
schema, business-table migrations, and (if enabled)
`20261024_document_diagnostic_events.sql`. It creates an
append-only audit table: platform roles can read across tenants, tenant users
can read only their own tenant, and application roles cannot update or delete
audit rows. Database triggers are attached to existing public tables with `id`
and `tenant_id` columns (plus the `tenants` registry) and record inserts,
changes, and deletions without row contents or financial values. New tenant
tables created later need the trigger attached as part of their migration.

Application events are accepted only after the server verifies a Supabase access
token and derives the actor and role from that verified identity. Configure
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, and the server-only
`SUPABASE_SERVICE_ROLE_KEY` (the URL and anon key may use their `VITE_`
equivalents). Never expose the service-role key to the browser. The audit
endpoint intentionally does not trust actor or role fields from the browser.
The console's **System Audit** tab is limited to the latest 200 events
from the previous 30 days for the selected tenant. It distinguishes database
row changes from application-reported events, which are identity-bound but are
not independent proof that a business operation occurred. Local-only sessions
cannot produce identity-verified cloud audit events.

The audit schema deliberately excludes invoice contents, amounts, credentials,
tokens, raw exception text, and IP addresses. The 30-day console window is a
query limit, not an automatic deletion policy; define and apply a retention
schedule for the underlying audit table before production rollout. These
migrations are not applied to a live Supabase project automatically.
The agent runtime-error ingestion endpoint also requires an authenticated
platform role and accepts only a component name and controlled error code; it
does not retain client stack traces or arbitrary metadata.

## Accounting reset containment

`supabase/migrations/20261026_accounting_security_containment.sql` revokes
anonymous deletion and `TRUNCATE` on the listed accounting tables, restricts
the tenant factory-reset RPC to `service_role`, and records table-level
`TRUNCATE` attempts when the system audit table exists. The server reset route
also requires a verified Supabase `super_admin` session or the server-only
admin secret, and it stops without sequential-delete fallback if the atomic
RPC fails. The client now preserves local records and queued writes unless the
cloud reset is confirmed (or Supabase is not configured). Successful resets
are attributed in the system audit table. Global resets remain disabled until
an atomic multi-tenant RPC is implemented. Apply it after
`20261019_atomic_tenant_factory_reset_rpc.sql` and
`20261025_system_audit_events.sql`.

Apply this migration only after reviewing it against the live Supabase schema
and taking a restorable backup. It has not been applied to any live database.
Anonymous clients that previously relied on direct row deletion will need an
authenticated deletion path; do not restore anonymous `DELETE` grants to
recover that behavior. This is containment, not the accounting schema v2
replacement: the current client still has legacy table mappings and anonymous
sync paths, so the replacement must be designed and tested as an additive,
versioned migration before any old schema is retired.

## Client credit-limit persistence

Apply `supabase/migrations/20261104_client_credit_metadata_fallback.sql` after
the client credit-limit migration. It ensures `public.clients.metadata` is
available as a durable fallback when the Supabase schema cache temporarily
does not expose the dedicated credit-limit columns. Client synchronization
writes and hydration preserve these fallback values. Migrations are not applied
to a live Supabase project automatically. Apply
`supabase/migrations/20261105_client_sync_timestamps.sql` as well; the client
outbox uses `updated_at` to avoid replaying stale queued changes over newer
cloud data after a restart.

## Tenant license persistence

Apply `supabase/migrations/20261106_persist_tenant_license_subscription.sql`
after the tenant and license migrations. License activation now persists the
verified plan and expiry in the tenant's metadata in the same database
transaction, so the profile endpoint can restore it after a user signs out and
back in. The migration is not applied to a live Supabase project automatically.
