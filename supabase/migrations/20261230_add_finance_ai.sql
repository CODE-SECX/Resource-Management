-- Finance assistant: one row per question, for the daily limit and to see what the AI costs.
-- There are deliberately no UPDATE or DELETE policies, so the count can't be reset.
CREATE TABLE IF NOT EXISTS finance_ai_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  input_tokens INT NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INT NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_finance_ai_usage_user ON finance_ai_usage (user_id, created_at DESC);

ALTER TABLE finance_ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own finance AI usage" ON finance_ai_usage;
CREATE POLICY "Users read their own finance AI usage" ON finance_ai_usage
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users log their own finance AI usage" ON finance_ai_usage;
CREATE POLICY "Users log their own finance AI usage" ON finance_ai_usage
  FOR INSERT WITH CHECK (auth.uid() = user_id);
