-- Code page: its own categories (separate from the main taxonomy) and public links to single files.
-- Safe to run more than once. Needs 20261226_add_snippets.sql first.

-- ============================================================================
-- Categories that belong to the Code page only
-- ============================================================================
CREATE TABLE IF NOT EXISTS snippet_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 100),
  color TEXT NOT NULL DEFAULT '#6366f1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_snippet_categories_name ON snippet_categories (user_id, lower(name));

CREATE TABLE IF NOT EXISTS snippet_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, category_id, user_id),
  FOREIGN KEY (category_id, user_id) REFERENCES snippet_categories (id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_snippet_subcategories_name ON snippet_subcategories (category_id, lower(name));

ALTER TABLE snippet_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE snippet_subcategories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage their own snippet categories" ON snippet_categories;
CREATE POLICY "Users manage their own snippet categories" ON snippet_categories
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own snippet subcategories" ON snippet_subcategories;
CREATE POLICY "Users manage their own snippet subcategories" ON snippet_subcategories
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- Move existing files over: copy only the main categories that files actually use
-- ============================================================================
DO $$
BEGIN
  -- Runs once: the old foreign key to the main taxonomy is the sign that it hasn't yet.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'snippets'::regclass AND contype = 'f' AND confrelid = 'categories'::regclass
  ) THEN
    RETURN;
  END IF;

  ALTER TABLE snippets DROP CONSTRAINT IF EXISTS snippets_category_id_fkey;
  ALTER TABLE snippets DROP CONSTRAINT IF EXISTS snippets_subcategory_id_fkey;
  -- Moving a file to its new folder is not an edit, so keep its "updated" time.
  ALTER TABLE snippets DISABLE TRIGGER trg_snippets_updated_at;

  -- A file filed only under a sub-category also gets that sub-category's category.
  UPDATE snippets s SET category_id = sc.category_id
  FROM subcategories sc
  WHERE s.category_id IS NULL AND sc.id = s.subcategory_id AND sc.user_id = s.user_id;

  INSERT INTO snippet_categories (id, user_id, name, color)
  SELECT DISTINCT ON (c.user_id, lower(left(btrim(c.name), 100)))
    c.id, c.user_id, left(btrim(c.name), 100), COALESCE(c.color, '#6366f1')
  FROM categories c
  WHERE btrim(c.name) <> '' AND EXISTS (SELECT 1 FROM snippets s WHERE s.category_id = c.id AND s.user_id = c.user_id)
  ORDER BY c.user_id, lower(left(btrim(c.name), 100)), c.id
  ON CONFLICT DO NOTHING;

  -- Same-named main categories become one folder.
  UPDATE snippets s SET category_id = (
    SELECT n.id FROM categories c
    JOIN snippet_categories n ON n.user_id = c.user_id AND lower(n.name) = lower(left(btrim(c.name), 100))
    WHERE c.id = s.category_id AND c.user_id = s.user_id
  )
  WHERE s.category_id IS NOT NULL;

  INSERT INTO snippet_subcategories (id, user_id, category_id, name)
  SELECT DISTINCT ON (s.category_id, lower(left(btrim(sc.name), 100)))
    sc.id, sc.user_id, s.category_id, left(btrim(sc.name), 100)
  FROM snippets s
  JOIN subcategories sc ON sc.id = s.subcategory_id AND sc.user_id = s.user_id
  WHERE s.category_id IS NOT NULL AND btrim(sc.name) <> ''
  ORDER BY s.category_id, lower(left(btrim(sc.name), 100)), sc.id
  ON CONFLICT DO NOTHING;

  UPDATE snippets s SET subcategory_id = (
    SELECT n.id FROM subcategories sc
    JOIN snippet_subcategories n ON n.user_id = sc.user_id AND lower(n.name) = lower(left(btrim(sc.name), 100))
    WHERE sc.id = s.subcategory_id AND sc.user_id = s.user_id AND n.category_id = s.category_id
  )
  WHERE s.subcategory_id IS NOT NULL;

  ALTER TABLE snippets ENABLE TRIGGER trg_snippets_updated_at;
END;
$$;

-- Keys include user_id, so a file can only sit in its owner's own folders.
-- Deleting a folder keeps its files and leaves them uncategorized.
ALTER TABLE snippets DROP CONSTRAINT IF EXISTS snippets_own_category_fkey;
ALTER TABLE snippets ADD CONSTRAINT snippets_own_category_fkey
  FOREIGN KEY (category_id, user_id) REFERENCES snippet_categories (id, user_id) ON DELETE SET NULL (category_id);
ALTER TABLE snippets DROP CONSTRAINT IF EXISTS snippets_own_subcategory_fkey;
ALTER TABLE snippets ADD CONSTRAINT snippets_own_subcategory_fkey
  FOREIGN KEY (subcategory_id, category_id, user_id) REFERENCES snippet_subcategories (id, category_id, user_id)
  ON DELETE SET NULL (subcategory_id);

-- A sub-category means nothing without its category.
CREATE OR REPLACE FUNCTION snippets_tidy_folders()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.category_id IS NULL THEN
    NEW.subcategory_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_snippets_tidy_folders ON snippets;
CREATE TRIGGER trg_snippets_tidy_folders
  BEFORE INSERT OR UPDATE ON snippets
  FOR EACH ROW EXECUTE FUNCTION snippets_tidy_folders();

DROP POLICY IF EXISTS "Users manage their own snippets" ON snippets;
CREATE POLICY "Users manage their own snippets" ON snippets
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- Public links
-- ============================================================================
-- Only the owner can see this table. Visitors go through get_shared_snippet(), which needs the exact
-- token, so links can't be listed and the snippets table stays closed to the public.
CREATE TABLE IF NOT EXISTS snippet_shares (
  snippet_id UUID PRIMARY KEY REFERENCES snippets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE snippet_shares ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage their own snippet shares" ON snippet_shares;
CREATE POLICY "Users manage their own snippet shares" ON snippet_shares
  FOR ALL USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM snippets s WHERE s.id = snippet_shares.snippet_id AND s.user_id = auth.uid())
  );

CREATE OR REPLACE FUNCTION get_shared_snippet(p_token TEXT)
RETURNS TABLE (file_name TEXT, description TEXT, code TEXT, language TEXT, updated_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.file_name, s.description, s.code, s.language, s.updated_at
  FROM snippet_shares sh
  JOIN snippets s ON s.id = sh.snippet_id AND s.user_id = sh.user_id
  WHERE sh.token = p_token;
$$;
REVOKE ALL ON FUNCTION get_shared_snippet(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_shared_snippet(TEXT) TO anon, authenticated;
