-- Snippets: a personal library of multi-line code kept for later reference (Code page).
-- The code is stored and shown as plain text only. Nothing in the app or the database ever runs it.
CREATE TABLE IF NOT EXISTS snippets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL CHECK (btrim(file_name) <> '' AND length(file_name) <= 200),
  description TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL CHECK (btrim(code) <> '' AND length(code) <= 500000),
  language TEXT NOT NULL DEFAULT 'plaintext',
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  subcategory_id UUID REFERENCES subcategories(id) ON DELETE SET NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_snippets_user_created ON snippets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_snippets_category ON snippets (category_id);
CREATE INDEX IF NOT EXISTS idx_snippets_subcategory ON snippets (subcategory_id);
CREATE INDEX IF NOT EXISTS idx_snippets_tags ON snippets USING GIN (tags);

-- set_updated_at() is created by the normalized taxonomy migration; redefined here so this file stands alone.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_snippets_updated_at ON snippets;
CREATE TRIGGER trg_snippets_updated_at
  BEFORE UPDATE ON snippets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE snippets ENABLE ROW LEVEL SECURITY;

-- Owner only, and a snippet can only point at the owner's own categories and subcategories.
DROP POLICY IF EXISTS "Users manage their own snippets" ON snippets;
CREATE POLICY "Users manage their own snippets" ON snippets
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (category_id IS NULL OR EXISTS (
      SELECT 1 FROM categories c WHERE c.id = snippets.category_id AND c.user_id = auth.uid()
    ))
    AND (subcategory_id IS NULL OR EXISTS (
      SELECT 1 FROM subcategories s WHERE s.id = snippets.subcategory_id AND s.user_id = auth.uid()
    ))
  );
