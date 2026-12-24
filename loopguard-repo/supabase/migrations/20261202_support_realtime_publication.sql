BEGIN;

-- Ensure filtered Realtime updates on support_conversations carry tenant_id reliably.
ALTER TABLE public.support_conversations REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM pg_publication
        WHERE pubname = 'supabase_realtime'
    ) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'support_conversations'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.support_conversations;
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'support_messages'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages;
        END IF;
    END IF;
END;
$$;

COMMIT;
