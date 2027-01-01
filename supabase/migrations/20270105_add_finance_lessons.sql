-- "Fundamentals": things learned about finance, written up like a Learning item, with PDFs and images.
-- Apply after 20270104_add_finance_files.sql.

CREATE TABLE IF NOT EXISTS finance_lessons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (title = btrim(title) AND title <> '' AND length(title) <= 200),
  topic TEXT NOT NULL DEFAULT '' CHECK (length(topic) <= 100),
  level TEXT NOT NULL DEFAULT 'Beginner' CHECK (level IN ('Beginner', 'Intermediate', 'Advanced')),
  url TEXT NOT NULL DEFAULT '' CHECK (length(url) <= 2000),
  content TEXT NOT NULL DEFAULT '', -- sanitized rich text
  body_text TEXT NOT NULL DEFAULT '', -- its plain copy, for search
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_finance_lessons_user ON finance_lessons (user_id, updated_at DESC);

DROP TRIGGER IF EXISTS trg_finance_lessons_updated_at ON finance_lessons;
CREATE TRIGGER trg_finance_lessons_updated_at BEFORE UPDATE ON finance_lessons
  FOR EACH ROW EXECUTE FUNCTION finance_set_updated_at();

ALTER TABLE finance_lessons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage their own finance lessons" ON finance_lessons;
CREATE POLICY "Users manage their own finance lessons" ON finance_lessons
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- A file now belongs to a note or to a lesson, never both. As with notes, no cascade.
ALTER TABLE finance_files ADD COLUMN IF NOT EXISTS lesson_id UUID;
ALTER TABLE finance_files ALTER COLUMN note_id DROP NOT NULL;
ALTER TABLE finance_files DROP CONSTRAINT IF EXISTS finance_files_lesson_fk;
ALTER TABLE finance_files ADD CONSTRAINT finance_files_lesson_fk
  FOREIGN KEY (lesson_id, user_id) REFERENCES finance_lessons (id, user_id);
ALTER TABLE finance_files DROP CONSTRAINT IF EXISTS finance_files_one_owner;
ALTER TABLE finance_files ADD CONSTRAINT finance_files_one_owner CHECK (num_nonnulls(note_id, lesson_id) = 1);
CREATE INDEX IF NOT EXISTS idx_finance_files_lesson ON finance_files (lesson_id);
