-- Commands: a personal list of copyable snippets (Commands page).
CREATE TABLE IF NOT EXISTS commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  command TEXT NOT NULL CHECK (btrim(command) <> ''),
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_commands_user_created ON commands (user_id, created_at DESC);

ALTER TABLE commands ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own commands" ON commands;
CREATE POLICY "Users manage their own commands" ON commands
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
