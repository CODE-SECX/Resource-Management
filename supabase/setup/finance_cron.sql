-- Schedules the daily Finance check at 23:30 IST (18:00 UTC). Run once in the SQL Editor, after
-- deploying finance-daily. Replace the two values below first. Don't commit your secret.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT vault.create_secret('https://YOUR-PROJECT-REF.supabase.co', 'finance_project_url');
SELECT vault.create_secret('PASTE-THE-SAME-VALUE-AS-FINANCE_CRON_SECRET', 'finance_cron_secret');

SELECT cron.schedule('finance-daily', '0 18 * * *', $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'finance_project_url') || '/functions/v1/finance-daily',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'finance_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000);
$$);

-- To run it right now:   SELECT command FROM cron.job WHERE jobname = 'finance-daily';  then run that command.
-- To stop it:            SELECT cron.unschedule('finance-daily');
