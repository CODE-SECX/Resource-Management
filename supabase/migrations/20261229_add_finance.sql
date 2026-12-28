-- "Finance": structured finance & economics notes, cause-and-effect links between them,
-- predictions ("calls") that get scored later, and indicators with readings over time.
-- Like My English, it is self-contained: nothing outside the Finance pages reads these tables.

-- Every foreign key includes user_id, so a row can only ever point at its owner's own rows.

-- *sections* holds the sanitized rich text of each template field; body_text is its plain copy for search.
CREATE TABLE IF NOT EXISTS finance_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('concept', 'event', 'idea')),
  title TEXT NOT NULL CHECK (title = btrim(title) AND title <> '' AND length(title) <= 200),
  summary TEXT NOT NULL DEFAULT '' CHECK (length(summary) <= 500),
  topic TEXT NOT NULL DEFAULT '' CHECK (length(topic) <= 100),
  source TEXT NOT NULL DEFAULT '' CHECK (length(source) <= 500),
  happened_on DATE,
  sections JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(sections) = 'object'),
  body_text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind = 'event' OR happened_on IS NULL),
  UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_finance_notes_user ON finance_notes (user_id, updated_at DESC);

-- "When from_id goes up (or happens), to_id rises / falls / is affected."
CREATE TABLE IF NOT EXISTS finance_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  from_id UUID NOT NULL,
  to_id UUID NOT NULL,
  effect TEXT NOT NULL CHECK (effect IN ('raises', 'lowers', 'affects')),
  CHECK (from_id <> to_id),
  UNIQUE (from_id, to_id),
  FOREIGN KEY (from_id, user_id) REFERENCES finance_notes (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (to_id, user_id) REFERENCES finance_notes (id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_finance_links_to ON finance_links (to_id);

CREATE TABLE IF NOT EXISTS finance_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  statement TEXT NOT NULL CHECK (statement = btrim(statement) AND statement <> '' AND length(statement) <= 500),
  reasoning TEXT NOT NULL DEFAULT '',
  confidence SMALLINT NOT NULL CHECK (confidence BETWEEN 50 AND 99),
  due_date DATE NOT NULL,
  note_id UUID,
  outcome TEXT CHECK (outcome IN ('right', 'wrong', 'void')),
  lesson TEXT NOT NULL DEFAULT '',
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (note_id, user_id) REFERENCES finance_notes (id, user_id) ON DELETE SET NULL (note_id)
);
CREATE INDEX IF NOT EXISTS idx_finance_calls_user ON finance_calls (user_id, due_date);
CREATE INDEX IF NOT EXISTS idx_finance_calls_note ON finance_calls (note_id);

CREATE TABLE IF NOT EXISTS finance_indicators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = btrim(name) AND name <> '' AND length(name) <= 100),
  unit TEXT NOT NULL DEFAULT '' CHECK (length(unit) <= 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_indicators_name ON finance_indicators (user_id, lower(name));

CREATE TABLE IF NOT EXISTS finance_readings (
  indicator_id UUID NOT NULL,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  as_of DATE NOT NULL,
  value DOUBLE PRECISION NOT NULL CHECK (value > '-Infinity' AND value < 'Infinity'),
  PRIMARY KEY (indicator_id, as_of),
  FOREIGN KEY (indicator_id, user_id) REFERENCES finance_indicators (id, user_id) ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION finance_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_notes_updated_at ON finance_notes;
CREATE TRIGGER trg_finance_notes_updated_at
  BEFORE UPDATE ON finance_notes
  FOR EACH ROW EXECUTE FUNCTION finance_set_updated_at();

-- A scored call can't be rewritten with hindsight. Reopening it (outcome = NULL) is allowed.
CREATE OR REPLACE FUNCTION finance_guard_call()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.outcome IS NOT NULL AND NEW.outcome IS NOT NULL
     AND (NEW.statement, NEW.confidence, NEW.due_date, NEW.reasoning)
         IS DISTINCT FROM (OLD.statement, OLD.confidence, OLD.due_date, OLD.reasoning) THEN
    RAISE EXCEPTION 'A resolved call cannot be edited';
  END IF;
  IF NEW.outcome IS NULL THEN
    NEW.resolved_at = NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.outcome IS NULL THEN
    NEW.resolved_at = now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_finance_calls_guard ON finance_calls;
CREATE TRIGGER trg_finance_calls_guard
  BEFORE INSERT OR UPDATE ON finance_calls
  FOR EACH ROW EXECUTE FUNCTION finance_guard_call();

-- ============================================================================
-- Row-level security: owner only
-- ============================================================================

ALTER TABLE finance_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own finance notes" ON finance_notes;
CREATE POLICY "Users manage their own finance notes" ON finance_notes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own finance links" ON finance_links;
CREATE POLICY "Users manage their own finance links" ON finance_links
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own finance calls" ON finance_calls;
CREATE POLICY "Users manage their own finance calls" ON finance_calls
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own finance indicators" ON finance_indicators;
CREATE POLICY "Users manage their own finance indicators" ON finance_indicators
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage their own finance readings" ON finance_readings;
CREATE POLICY "Users manage their own finance readings" ON finance_readings
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
