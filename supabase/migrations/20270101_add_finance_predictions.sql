-- Predictions: calls that can't be rewritten once saved, price predictions scored from fetched
-- data, and add-only update notes. A prediction is a finance_calls row:
--   manual (asset_id IS NULL): the user scores it
--   priced (asset_id set):     only the Edge Functions create and score it
-- outcome 'right' = hit, 'wrong' = missed, 'void' = unverifiable.

ALTER TABLE finance_calls
  ADD COLUMN IF NOT EXISTS made_by TEXT NOT NULL DEFAULT 'me' CHECK (made_by IN ('me', 'ai')),
  ADD COLUMN IF NOT EXISTS asset_id UUID,
  ADD COLUMN IF NOT EXISTS basis TEXT,                 -- which price: market, source, unit, currency
  ADD COLUMN IF NOT EXISTS start_price DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS start_date DATE,
  ADD COLUMN IF NOT EXISTS target_price DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS percent DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS direction TEXT CHECK (direction IN ('above', 'below')),
  ADD COLUMN IF NOT EXISTS closest_price DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS closest_date DATE,
  ADD COLUMN IF NOT EXISTS progress DOUBLE PRECISION,  -- % of the way from start to target
  ADD COLUMN IF NOT EXISTS result_price DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS result_date DATE,
  ADD COLUMN IF NOT EXISTS check_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ; -- when the user dismissed the result

ALTER TABLE finance_calls DROP CONSTRAINT IF EXISTS finance_calls_confidence_check;
ALTER TABLE finance_calls ADD CONSTRAINT finance_calls_confidence_check CHECK (confidence BETWEEN 1 AND 99);

ALTER TABLE finance_calls DROP CONSTRAINT IF EXISTS finance_calls_priced_check;
ALTER TABLE finance_calls ADD CONSTRAINT finance_calls_priced_check CHECK (
  asset_id IS NULL OR (basis IS NOT NULL AND start_price IS NOT NULL AND start_date IS NOT NULL
                       AND target_price IS NOT NULL AND direction IS NOT NULL));

ALTER TABLE finance_calls DROP CONSTRAINT IF EXISTS finance_calls_asset_fk;
ALTER TABLE finance_calls ADD CONSTRAINT finance_calls_asset_fk
  FOREIGN KEY (asset_id, user_id) REFERENCES finance_assets (id, user_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_calls_owner ON finance_calls (id, user_id);

-- What was predicted never changes, whoever asks. A signed-in user may score a manual prediction,
-- write its lesson and move it to another note; prices and results belong to the server.
CREATE OR REPLACE FUNCTION finance_guard_call()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  from_browser BOOLEAN := current_user IN ('authenticated', 'anon');
  may_change TEXT[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF from_browser THEN
      IF NEW.made_by <> 'me' OR NEW.outcome IS NOT NULL
         OR coalesce(NEW.asset_id::text, NEW.basis, NEW.direction) IS NOT NULL
         OR coalesce(NEW.start_price, NEW.target_price, NEW.percent, NEW.closest_price, NEW.progress, NEW.result_price) IS NOT NULL
         OR coalesce(NEW.start_date, NEW.closest_date, NEW.result_date) IS NOT NULL THEN
        RAISE EXCEPTION 'Price predictions are saved by the server';
      END IF;
      NEW.created_at := now();
      NEW.acknowledged_at := NULL;
    END IF;
  ELSE
    may_change := CASE WHEN OLD.asset_id IS NULL
      THEN ARRAY['outcome', 'lesson', 'note_id', 'resolved_at']
      ELSE ARRAY['note_id'] END;
    IF NOT from_browser THEN
      may_change := may_change || ARRAY['outcome', 'resolved_at', 'closest_price', 'closest_date', 'progress',
        'result_price', 'result_date', 'check_note', 'last_checked_at', 'acknowledged_at'];
    END IF;
    IF (to_jsonb(NEW) - may_change) IS DISTINCT FROM (to_jsonb(OLD) - may_change) THEN
      RAISE EXCEPTION 'A prediction can''t be edited after saving. Add an update note instead.';
    END IF;
  END IF;

  IF NEW.outcome IS NULL THEN
    NEW.resolved_at := NULL;
  ELSIF TG_OP = 'INSERT' THEN
    NEW.resolved_at := now();
  ELSIF NEW.outcome IS DISTINCT FROM OLD.outcome THEN
    NEW.resolved_at := now();
  ELSE
    NEW.resolved_at := OLD.resolved_at;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS finance_call_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  call_id UUID NOT NULL,
  body TEXT NOT NULL CHECK (body = btrim(body) AND body <> '' AND length(body) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (call_id, user_id) REFERENCES finance_calls (id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_finance_call_updates_user ON finance_call_updates (user_id, created_at);

-- An update is dated when it is written.
CREATE OR REPLACE FUNCTION finance_stamp_update()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_finance_call_updates_stamp ON finance_call_updates;
CREATE TRIGGER trg_finance_call_updates_stamp
  BEFORE INSERT ON finance_call_updates
  FOR EACH ROW EXECUTE FUNCTION finance_stamp_update();

-- Add-only: there are no update or delete policies.
ALTER TABLE finance_call_updates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read their own prediction updates" ON finance_call_updates;
CREATE POLICY "Users read their own prediction updates" ON finance_call_updates FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users add their own prediction updates" ON finance_call_updates;
CREATE POLICY "Users add their own prediction updates" ON finance_call_updates FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Dismisses a result from "Ready for you".
CREATE OR REPLACE FUNCTION finance_ack_prediction(p_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE finance_calls SET acknowledged_at = now()
    WHERE id = p_id AND user_id = auth.uid() AND asset_id IS NOT NULL AND outcome IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prediction not found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION finance_ack_prediction(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION finance_ack_prediction(UUID) TO authenticated;
