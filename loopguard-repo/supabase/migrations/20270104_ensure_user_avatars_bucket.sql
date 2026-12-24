BEGIN;

ALTER TABLE public.tenant_users
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS national_code TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'user-avatars',
  'user-avatars',
  false,
  204800,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "tenant avatars owner read" ON storage.objects;
CREATE POLICY "tenant avatars owner read"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'user-avatars'
  AND (storage.foldername(name))[1] = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
  AND (storage.foldername(name))[2] = auth.uid()::text
);

DROP POLICY IF EXISTS "tenant avatars owner insert" ON storage.objects;
CREATE POLICY "tenant avatars owner insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'user-avatars'
  AND (storage.foldername(name))[1] = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
  AND (storage.foldername(name))[2] = auth.uid()::text
);

DROP POLICY IF EXISTS "tenant avatars owner update" ON storage.objects;
CREATE POLICY "tenant avatars owner update"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'user-avatars'
  AND (storage.foldername(name))[1] = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
  AND (storage.foldername(name))[2] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'user-avatars'
  AND (storage.foldername(name))[1] = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
  AND (storage.foldername(name))[2] = auth.uid()::text
);

DROP POLICY IF EXISTS "tenant avatars owner delete" ON storage.objects;
CREATE POLICY "tenant avatars owner delete"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'user-avatars'
  AND (storage.foldername(name))[1] = COALESCE(auth.jwt() -> 'app_metadata' ->> 'tenant_id', '')
  AND (storage.foldername(name))[2] = auth.uid()::text
);

NOTIFY pgrst, 'reload schema';

COMMIT;
