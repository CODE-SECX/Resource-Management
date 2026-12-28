-- "Pick up later": reminders triggered by a date, a price, a % change or an event.
-- Users can read and delete their rows but cannot write them: assets, prices and trigger results
-- are written only by the Edge Functions (service role), from fetched data.

CREATE TABLE IF NOT EXISTS finance_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('mutual_fund', 'currency', 'crypto', 'metal')),
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, symbol),
  UNIQUE (id, user_id)
);

CREATE TABLE IF NOT EXISTS finance_prices (
  asset_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  price_date DATE NOT NULL,
  price DOUBLE PRECISION NOT NULL CHECK (price > 0 AND price < 'Infinity'),
  source TEXT NOT NULL,
  source_time TIMESTAMPTZ,            -- when the source says the price was taken, if it says
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (asset_id, price_date),
  FOREIGN KEY (asset_id, user_id) REFERENCES finance_assets (id, user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS finance_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (title <> '' AND length(title) <= 200),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('none', 'date', 'price', 'percent', 'event')),
  trigger_date DATE,
  asset_id UUID,
  baseline_price DOUBLE PRECISION,
  baseline_date DATE,
  target_price DOUBLE PRECISION,
  percent DOUBLE PRECISION,
  direction TEXT CHECK (direction IN ('above', 'below')),
  event_text TEXT CHECK (length(event_text) <= 300),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'confirm', 'ready', 'done')),
  reason TEXT NOT NULL DEFAULT '',
  reason_url TEXT,
  reason_title TEXT,
  reason_at TIMESTAMPTZ,              -- when the reason was found
  snoozed_until DATE,
  rejected_urls JSONB NOT NULL DEFAULT '[]',
  check_note TEXT NOT NULL DEFAULT '', -- why the last check could not decide, if it couldn't
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (asset_id, user_id) REFERENCES finance_assets (id, user_id) ON DELETE CASCADE,
  CHECK (trigger_type <> 'date' OR trigger_date IS NOT NULL),
  CHECK (trigger_type <> 'event' OR event_text IS NOT NULL),
  CHECK (trigger_type NOT IN ('price', 'percent')
         OR (asset_id IS NOT NULL AND baseline_price IS NOT NULL AND baseline_date IS NOT NULL
             AND target_price IS NOT NULL AND direction IS NOT NULL)),
  CHECK (trigger_type <> 'percent' OR percent IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_finance_reminders_user ON finance_reminders (user_id, status);

-- One row per check, so the app can show that the daily job is really running.
CREATE TABLE IF NOT EXISTS finance_job_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  manual BOOLEAN NOT NULL DEFAULT FALSE,
  checked INT NOT NULL DEFAULT 0,
  triggered INT NOT NULL DEFAULT 0,
  errors TEXT NOT NULL DEFAULT '',
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_finance_job_runs_user ON finance_job_runs (user_id, ran_at DESC);

ALTER TABLE finance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_job_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own finance assets" ON finance_assets;
CREATE POLICY "Users read their own finance assets" ON finance_assets FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users read their own finance prices" ON finance_prices;
CREATE POLICY "Users read their own finance prices" ON finance_prices FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users read their own finance reminders" ON finance_reminders;
CREATE POLICY "Users read their own finance reminders" ON finance_reminders FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users delete their own finance reminders" ON finance_reminders;
CREATE POLICY "Users delete their own finance reminders" ON finance_reminders FOR DELETE USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users read their own finance job runs" ON finance_job_runs;
CREATE POLICY "Users read their own finance job runs" ON finance_job_runs FOR SELECT USING (auth.uid() = user_id);

-- The only changes a user can make to a reminder.
CREATE OR REPLACE FUNCTION finance_reminder_action(p_id UUID, p_action TEXT, p_until DATE DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r finance_reminders%ROWTYPE;
BEGIN
  SELECT * INTO r FROM finance_reminders WHERE id = p_id AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reminder not found'; END IF;

  IF p_action = 'done' THEN
    UPDATE finance_reminders SET status = 'done', snoozed_until = NULL WHERE id = p_id;
  ELSIF p_action = 'snooze' AND r.status = 'ready' THEN
    IF p_until IS NULL OR p_until <= (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
      RAISE EXCEPTION 'Snooze to a later date';
    END IF;
    UPDATE finance_reminders SET snoozed_until = p_until WHERE id = p_id;
  ELSIF p_action = 'confirm' AND r.status = 'confirm' THEN
    UPDATE finance_reminders SET status = 'ready' WHERE id = p_id;
  ELSIF p_action = 'reject' AND r.status = 'confirm' THEN
    -- Keep watching, but don't offer that page again.
    UPDATE finance_reminders
      SET status = 'waiting', rejected_urls = rejected_urls || to_jsonb(coalesce(r.reason_url, '')),
          reason = '', reason_url = NULL, reason_title = NULL, reason_at = NULL
      WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'That action is not available for this reminder';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION finance_reminder_action(UUID, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION finance_reminder_action(UUID, TEXT, DATE) TO authenticated;
