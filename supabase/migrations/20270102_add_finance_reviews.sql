-- Reviews of closed predictions: likely reasons (with their sources), what was right or wrong in the
-- reasoning, and what to check next time. Hit rates and price figures are not stored here; the app
-- works them out from finance_calls. Written only by the Edge Functions, so users can just read them.

CREATE TABLE IF NOT EXISTS finance_reviews (
  call_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL CHECK (outcome IN ('right', 'wrong')), -- what it was reviewed as
  reasons JSONB NOT NULL DEFAULT '[]',   -- [{text, title, url, published}]
  right_points TEXT NOT NULL DEFAULT '',
  wrong_points TEXT NOT NULL DEFAULT '',
  next_time JSONB NOT NULL DEFAULT '[]', -- [text]
  mistakes JSONB NOT NULL DEFAULT '[]',  -- [tag]
  search_note TEXT NOT NULL DEFAULT '',  -- why there are no sources, if there are none
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (call_id, user_id) REFERENCES finance_calls (id, user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_finance_reviews_user ON finance_reviews (user_id);

ALTER TABLE finance_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read their own prediction reviews" ON finance_reviews;
CREATE POLICY "Users read their own prediction reviews" ON finance_reviews FOR SELECT USING (auth.uid() = user_id);
