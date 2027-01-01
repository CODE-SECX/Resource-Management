-- PDFs attached to Finance notes. The files live in a private Cloudflare R2 bucket; this table says
-- which note and user each one belongs to. Only the finance-files Edge Function writes it, so users can
-- just read their rows: they can never point a row at another user's file.

-- The note reference has no cascade on purpose: a note that still has files cannot be deleted, so the
-- app removes the files from R2 first and none are left behind.
CREATE TABLE IF NOT EXISTS finance_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  note_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (name <> '' AND length(name) <= 200),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  storage_key TEXT NOT NULL UNIQUE,
  uploaded BOOLEAN NOT NULL DEFAULT FALSE, -- true once the server has seen a PDF at storage_key
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (note_id, user_id) REFERENCES finance_notes (id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_finance_files_note ON finance_files (note_id);
CREATE INDEX IF NOT EXISTS idx_finance_files_user ON finance_files (user_id);

ALTER TABLE finance_files ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read their own finance files" ON finance_files;
CREATE POLICY "Users read their own finance files" ON finance_files FOR SELECT USING (auth.uid() = user_id);
