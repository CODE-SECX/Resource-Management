// The daily job: checks every user's waiting reminders and open price predictions, with the app closed.
// Called by pg_cron (supabase/setup/finance_cron.sql). Deploy with --no-verify-jwt: it is protected
// by the FINANCE_CRON_SECRET secret instead of a user's sign-in.

import { json, serviceClient } from '../_shared/http.ts';
import { ownedBy } from '../_shared/financeDb.ts';
import { runChecks } from '../_shared/financeCheck.ts';

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void } | undefined;

const MAX_EVENT_CHECKS = 30;
const TIME_BUDGET_MS = 110_000; // the platform stops the function at 150s

async function sameSecret(a: string, b: string) {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
}

async function run() {
  const admin = serviceClient();
  const { data, error } = await admin.from('finance_reminders').select('user_id').eq('status', 'waiting').neq('trigger_type', 'none').limit(1000);
  if (error) throw error;
  // Open price predictions need checking too. Skipped if their migration hasn't been applied.
  const open = await admin.from('finance_calls').select('user_id, asset_id').is('outcome', null).limit(1000);
  if (open.error) console.warn('Predictions not listed', open.error);
  const predicting = ((open.data ?? []) as { user_id: string; asset_id: string | null }[]).filter((c) => c.asset_id);
  const users = [...new Set([...(data as { user_id: string }[]), ...predicting].map((r) => r.user_id))];
  const started = Date.now();
  const cache = new Map<string, Promise<unknown>>();
  let events = 0;
  const mayCheckEvent = () => Date.now() - started < TIME_BUDGET_MS && ++events <= MAX_EVENT_CHECKS;
  for (const userId of users) {
    try {
      await runChecks(ownedBy(admin, userId), { cache, mayCheckEvent });
    } catch (e) {
      console.error('Finance daily check failed for a user', e);
    }
  }
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('FINANCE_CRON_SECRET') ?? '';
  if (secret.length < 20) return json({ error: 'FINANCE_CRON_SECRET is not set' }, 503);
  if (!(await sameSecret(req.headers.get('x-cron-secret') ?? '', secret))) return json({ error: 'Not allowed' }, 401);

  // Answer straight away: the database's HTTP call doesn't wait for long.
  const work = run().catch((e) => console.error('Finance daily job failed', e));
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
  else await work;
  return json({ started: true }, 202);
});
