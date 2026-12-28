-- "My English": vocabulary and English lessons, with their own categories, subcategories and
-- references. Nothing here is linked to the main taxonomy, and nothing outside the My English
-- pages reads these tables, so the content never shows up in search, dashboards or AI features.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
-- pg_trgm may already be installed in either schema.
SET search_path = public, extensions;

-- ============================================================================
-- Tables
-- ============================================================================
-- Every foreign key includes user_id, so a row can only ever point at its owner's own rows.
-- The keys that entries use have no ON DELETE action: deleting something in use fails.

CREATE TABLE IF NOT EXISTS english_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_english_categories_name ON english_categories (user_id, lower(name));

CREATE TABLE IF NOT EXISTS english_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, category_id, user_id),
  FOREIGN KEY (category_id, user_id) REFERENCES english_categories (id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_english_subcategories_name ON english_subcategories (category_id, lower(name));

CREATE TABLE IF NOT EXISTS english_references (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_english_references_name ON english_references (user_id, lower(name));

-- One table for both tabs: kind 'vocabulary' (title = the word) and 'lesson' (no meaning).
-- *_html is the sanitized rich text; *_text is its plain-text copy, used for search.
CREATE TABLE IF NOT EXISTS english_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('vocabulary', 'lesson')),
  title TEXT NOT NULL CHECK (title = btrim(title) AND title <> '' AND length(title) <= 200),
  meaning_html TEXT NOT NULL DEFAULT '',
  meaning_text TEXT NOT NULL DEFAULT '',
  context_html TEXT NOT NULL DEFAULT '',
  context_text TEXT NOT NULL DEFAULT '',
  reference_id UUID,
  category_id UUID,
  subcategory_id UUID,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english'::regconfig, title), 'A') ||
    setweight(to_tsvector('english'::regconfig, meaning_text), 'B') ||
    setweight(to_tsvector('english'::regconfig, context_text), 'C')
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind = 'vocabulary' OR (meaning_html = '' AND meaning_text = '')),
  CHECK (subcategory_id IS NULL OR category_id IS NOT NULL),
  FOREIGN KEY (reference_id, user_id) REFERENCES english_references (id, user_id),
  FOREIGN KEY (category_id, user_id) REFERENCES english_categories (id, user_id),
  FOREIGN KEY (subcategory_id, category_id, user_id) REFERENCES english_subcategories (id, category_id, user_id)
);

-- No trigram / full-text GIN indexes: under row-level security Postgres can't use them for these
-- operators (they aren't leakproof). Searches narrow to the owner's rows first, then match.
CREATE INDEX IF NOT EXISTS idx_english_entries_title ON english_entries (user_id, kind, lower(title));
CREATE INDEX IF NOT EXISTS idx_english_entries_created ON english_entries (user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_english_entries_updated ON english_entries (user_id, kind, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_english_entries_reference ON english_entries (reference_id);
CREATE INDEX IF NOT EXISTS idx_english_entries_category ON english_entries (category_id);
CREATE INDEX IF NOT EXISTS idx_english_entries_subcategory ON english_entries (subcategory_id);

CREATE OR REPLACE FUNCTION english_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_english_entries_updated_at ON english_entries;
CREATE TRIGGER trg_english_entries_updated_at
  BEFORE UPDATE ON english_entries
  FOR EACH ROW EXECUTE FUNCTION english_set_updated_at();

-- ============================================================================
-- Row-level security: owner only
-- ============================================================================

ALTER TABLE english_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE english_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE english_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE english_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own english categories" ON english_categories;
CREATE POLICY "Users manage their own english categories" ON english_categories
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own english subcategories" ON english_subcategories;
CREATE POLICY "Users manage their own english subcategories" ON english_subcategories
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own english references" ON english_references;
CREATE POLICY "Users manage their own english references" ON english_references
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own english entries" ON english_entries;
CREATE POLICY "Users manage their own english entries" ON english_entries
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- Functions (all SECURITY INVOKER, so the policies above apply)
-- ============================================================================

-- Entries matching the search and filters (everything except the A-Z letter), with a relevance
-- score: exact title 100, title prefix 80, title contains 60, misspelled title 40-50, other fields < 40.
CREATE OR REPLACE FUNCTION english_matches(
  p_kind TEXT,
  p_query TEXT DEFAULT '',
  p_category UUID DEFAULT NULL,
  p_subcategory UUID DEFAULT NULL,
  p_reference UUID DEFAULT NULL
)
RETURNS TABLE (id UUID, score REAL)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  WITH input AS (
    SELECT t.q,
           '%' || replace(replace(replace(t.q, '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pat,
           websearch_to_tsquery('english'::regconfig, t.q) AS tsq
    FROM (SELECT lower(btrim(coalesce(p_query, ''))) AS q) t
  )
  SELECT e.id,
    (CASE
      WHEN i.q = '' THEN 0
      WHEN lower(e.title) = i.q THEN 100
      WHEN lower(e.title) LIKE substr(i.pat, 2) THEN 80
      WHEN lower(e.title) LIKE i.pat THEN 60
      WHEN length(i.q) >= 3 AND word_similarity(i.q, e.title) >= 0.4 THEN 40 + 10 * word_similarity(i.q, e.title)
      ELSE 10 * ts_rank(e.search_vector, i.tsq)
    END)::REAL
  FROM english_entries e
  CROSS JOIN input i
  LEFT JOIN english_references r ON r.id = e.reference_id
  WHERE e.kind = p_kind
    AND (p_category IS NULL OR e.category_id = p_category)
    AND (p_subcategory IS NULL OR e.subcategory_id = p_subcategory)
    AND (p_reference IS NULL OR e.reference_id = p_reference)
    AND (
      i.q = ''
      OR e.title ILIKE i.pat
      OR e.meaning_text ILIKE i.pat
      OR e.context_text ILIKE i.pat
      OR r.name ILIKE i.pat
      OR e.search_vector @@ i.tsq
      -- Typo tolerance. Longer text needs a closer match than the title, to limit noise.
      OR (length(i.q) >= 3 AND word_similarity(i.q, e.title) >= 0.4)
      OR (length(i.q) >= 4 AND (
        word_similarity(i.q, e.meaning_text) >= 0.5
        OR word_similarity(i.q, e.context_text) >= 0.5
        OR word_similarity(i.q, coalesce(r.name, '')) >= 0.5
      ))
    )
$$;

-- One page of results plus the total count. p_letter is '', 'a'..'z' or '#' (not starting a-z).
CREATE OR REPLACE FUNCTION english_search(
  p_kind TEXT,
  p_query TEXT DEFAULT '',
  p_category UUID DEFAULT NULL,
  p_subcategory UUID DEFAULT NULL,
  p_reference UUID DEFAULT NULL,
  p_letter TEXT DEFAULT '',
  p_sort TEXT DEFAULT 'relevance',
  p_limit INT DEFAULT 30,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id UUID, kind TEXT, title TEXT, meaning_html TEXT, meaning_text TEXT, context_html TEXT, context_text TEXT,
  reference_id UUID, category_id UUID, subcategory_id UUID, created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ,
  total BIGINT
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  SELECT e.id, e.kind, e.title, e.meaning_html, e.meaning_text, e.context_html, e.context_text,
         e.reference_id, e.category_id, e.subcategory_id, e.created_at, e.updated_at,
         count(*) OVER ()
  FROM english_matches(p_kind, p_query, p_category, p_subcategory, p_reference) m
  JOIN english_entries e ON e.id = m.id
  WHERE coalesce(p_letter, '') = ''
     OR (p_letter = '#' AND lower(left(e.title, 1)) !~ '^[a-z]$')
     OR lower(left(e.title, 1)) = p_letter
  ORDER BY
    CASE WHEN p_sort = 'relevance' THEN m.score END DESC,
    CASE WHEN p_sort = 'newest' THEN e.created_at END DESC,
    CASE WHEN p_sort = 'updated' THEN e.updated_at END DESC,
    lower(e.title), e.id
  LIMIT least(greatest(p_limit, 1), 1000) OFFSET greatest(p_offset, 0)
$$;

-- Which A-Z letters ('#' for the rest) have results under the current search and filters.
CREATE OR REPLACE FUNCTION english_letters(
  p_kind TEXT,
  p_query TEXT DEFAULT '',
  p_category UUID DEFAULT NULL,
  p_subcategory UUID DEFAULT NULL,
  p_reference UUID DEFAULT NULL
)
RETURNS TABLE (letter TEXT)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  SELECT DISTINCT CASE WHEN lower(left(e.title, 1)) ~ '^[a-z]$' THEN lower(left(e.title, 1)) ELSE '#' END
  FROM english_matches(p_kind, p_query, p_category, p_subcategory, p_reference) m
  JOIN english_entries e ON e.id = m.id
$$;

-- The id of an existing entry with this word / title (ignoring case), if any.
CREATE OR REPLACE FUNCTION english_find_duplicate(p_kind TEXT, p_title TEXT, p_exclude UUID DEFAULT NULL)
RETURNS UUID
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT id FROM english_entries
  WHERE kind = p_kind AND lower(title) = lower(btrim(p_title)) AND id IS DISTINCT FROM p_exclude
  ORDER BY created_at
  LIMIT 1
$$;

-- The id of the reference with this name (ignoring case), creating it if needed. NULL if blank.
CREATE OR REPLACE FUNCTION english_reference_id(p_name TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_name TEXT := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_id UUID;
BEGIN
  IF v_name = '' THEN
    RETURN NULL;
  END IF;
  INSERT INTO english_references (name) VALUES (v_name)
    ON CONFLICT (user_id, (lower(name))) DO NOTHING;
  SELECT id INTO v_id FROM english_references
    WHERE user_id = auth.uid() AND lower(name) = lower(v_name);
  RETURN v_id;
END;
$$;

RESET search_path;
