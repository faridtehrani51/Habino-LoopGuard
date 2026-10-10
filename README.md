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

## Supabase remote sync, support, and license services

Before using authenticated remote accounting sync, shared support notes, or license issuance/redemption:

1. Apply `supabase/migrations/20260929_security_and_rls_hardening.sql`, `supabase/migrations/20261010_platform_support_and_license.sql`, then `supabase/migrations/20261011_accounting_entries_sync_rls.sql` in the Supabase SQL Editor. The ledger migration replaces all `accounting_entries` policies with authenticated tenant-scoped RLS and adds missing sync columns.
2. Provision each user in Supabase Auth with the same email used by the app. Set trusted, server-managed `app_metadata.role` and `app_metadata.tenant_id` claims. Platform accounts use `super_admin` or `hubino_support`; never authorize users with client-editable `user_metadata`.
3. Configure the application with the Supabase project URL and anon key. In production, when Supabase is configured, login requires a valid Supabase email/password session and matching role/tenant claims. Local-only accounts cannot sync remotely. Do not grant raw table access to `anon` to work around missing auth.
4. For tenant license redemption, the trusted `app_metadata.tenant_id` claim must match the active tenant. The current tenant context is read by `public.current_tenant_id()`.

The license migration stores only hashes of generated keys. The clear-text key is returned once by the issuance RPC and must be delivered securely. Browser-stored role state is not an authorization boundary. License redemption is verified and recorded by Supabase, but the app currently caches tenant subscription state in the browser. Do not treat client-side plan gates as authoritative for protected server data or actions; enforce entitlements in backend policies/RPCs before production use.
