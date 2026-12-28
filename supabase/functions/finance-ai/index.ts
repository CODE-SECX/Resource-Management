// Finance assistant: answers questions from the caller's Finance data and nothing else.
//
// Secrets: GEMINI_API_KEY (required), GEMINI_MODEL, FINANCE_AI_DAILY_LIMIT (default 100).
//
// Isolation is enforced here, not just in the prompt: after sign-in is checked, the only database
// handle is `financeOnly`, which refuses any table not named finance_*. All queries use the caller's
// JWT, so RLS also limits them to the caller's rows.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { GEMINI_API_KEY, HttpError, generateJson } from '../_shared/gemini.ts';
import { corsHeaders, errorResponse, json, userClient } from '../_shared/http.ts';
import { ANSWER_SCHEMA, SYSTEM_PROMPT, buildRecords, istDate, unsupportedFigures, type FinanceData, type ReminderData, type Source } from '../_shared/financeAi.ts';
import { financeOnly, type FinanceDb } from '../_shared/financeDb.ts';
import { day } from '../_shared/financeCheck.ts';
import type { Call, Indicator, Link, Note, Reading } from '../_shared/financeCore.ts';

const MAX_QUESTION_CHARS = 1_000;

const REPLIES = {
  no_data: 'There is nothing in your Finance section yet. Add a note, a call or an indicator, then ask again.',
  not_in_data: 'Your Finance data doesn’t cover that, so I won’t guess. Add a note or log an indicator about it and ask again.',
  out_of_scope: 'I can only help with what is in your Finance section.',
  unverified: 'I couldn’t answer without using figures that aren’t in your records, so I’ve held the answer back. Open the records below, or ask more specifically.',
};

async function rows<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
}

async function loadData(db: FinanceDb): Promise<FinanceData> {
  const [notes, links, calls, indicators, readings] = await Promise.all([
    rows<Note>(db.from('finance_notes').select('*').order('updated_at', { ascending: false }).limit(1000)),
    rows<Link>(db.from('finance_links').select('id, from_id, to_id, effect').limit(1000)),
    rows<Call>(db.from('finance_calls').select('*').order('created_at', { ascending: false }).limit(1000)),
    rows<Omit<Indicator, 'readings'>>(db.from('finance_indicators').select('id, name, unit').order('name').limit(100)),
    rows<Reading & { indicator_id: string }>(db.from('finance_readings').select('indicator_id, as_of, value').order('as_of', { ascending: false }).limit(1000)),
  ]);
  // Dates arrive as strings from the API; keep them that way if a driver hands over Date objects.
  const text = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
  const fix = <T extends object>(list: T[]) => list.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, text(v)])) as T);
  const dated = fix(readings).map((r) => ({ ...r, as_of: r.as_of.slice(0, 10) }));
  return {
    links,
    notes: fix(notes).map((n) => ({ ...n, happened_on: n.happened_on?.slice(0, 10) ?? null })),
    calls: fix(calls).map((c) => ({ ...c, due_date: c.due_date.slice(0, 10) })),
    indicators: indicators.map((i) => ({ ...i, readings: dated.filter((r) => r.indicator_id === i.id) })),
  };
}

/** Reminders with the last price fetched for each. Skipped if their migration hasn't been applied. */
async function loadReminders(db: FinanceDb): Promise<ReminderData[]> {
  try {
    const [reminders, assets, prices] = await Promise.all([
      rows<Record<string, unknown>>(db.from('finance_reminders').select('*').order('created_at', { ascending: false }).limit(200)),
      rows<{ id: string; name: string; unit: string }>(db.from('finance_assets').select('id, name, unit').limit(200)),
      rows<{ asset_id: string; price_date: unknown; price: number; source: string }>(
        db.from('finance_prices').select('asset_id, price_date, price, source').order('price_date', { ascending: false }).limit(1000)),
    ]);
    return reminders.map((r) => {
      const asset = assets.find((a) => a.id === r.asset_id);
      const price = prices.find((p) => p.asset_id === r.asset_id);
      const trigger = r.trigger_type === 'date' ? `on ${day(r.trigger_date)}`
        : r.trigger_type === 'event' ? `when: ${r.event_text}`
        : r.trigger_type === 'none' ? 'no trigger'
        : `${asset?.name} ${r.direction === 'above' ? 'rises to' : 'falls to'} INR ${r.target_price}`;
      return {
        id: String(r.id), title: String(r.title), note: String(r.note ?? ''), status: String(r.status), trigger, reason: String(r.reason ?? ''),
        latest: asset && price ? { price: price.price, date: day(price.price_date)!, source: price.source, asset: asset.name, unit: asset.unit } : undefined,
      };
    });
  } catch (error) {
    console.warn('Reminders not loaded', error);
    return [];
  }
}

async function checkLimit(db: FinanceDb, today: string) {
  const limit = Number(Deno.env.get('FINANCE_AI_DAILY_LIMIT')) || 100;
  const recent = await rows<{ created_at: string }>(
    db.from('finance_ai_usage').select('created_at').order('created_at', { ascending: false }).limit(limit),
  );
  if (recent.filter((r) => istDate(r.created_at) === today).length >= limit) {
    throw new HttpError(429, `You have reached today’s limit of ${limit} questions`);
  }
}

type ModelReply = { status?: string; answer?: string; used?: string[] };

async function ask(db: FinanceDb, body: { question?: unknown; history?: unknown }) {
  const question = String(body.question ?? '').trim().slice(0, MAX_QUESTION_CHARS);
  if (!question) throw new HttpError(400, 'question is required');
  const history = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => ({
    role: h?.role === 'model' ? 'model' as const : 'user' as const,
    text: String(h?.text ?? '').slice(0, 2000),
  }));

  const today = istDate();
  await checkLimit(db, today);
  const data = { ...await loadData(db), reminders: await loadReminders(db) };
  // Earlier questions count towards relevance, so follow-ups like "why?" still find their notes.
  const about = [...history.filter((h) => h.role === 'user').map((h) => h.text), question].join(' ');
  const { records, omittedNotes } = buildRecords(data, about, today);
  const reply = (status: string, answer: string, sources: Source[] = []) => ({ status, answer, sources, omittedNotes });
  if (!records.length) return reply('no_data', REPLIES.no_data);

  const aliases = records.map((r) => r.alias);
  const known = [...records.map((r) => r.text), question, today];
  let input = 0, output = 0, feedback = '';
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const out = await generateJson<ModelReply>({
        system: SYSTEM_PROMPT,
        schema: ANSWER_SCHEMA,
        history,
        prompt: `Today is ${today}.\n\nRecords:\n${records.map((r) => r.text).join('\n')}\n\n` +
          `${omittedNotes ? `(${omittedNotes} less relevant notes are not shown.)\n\n` : ''}Question: ${question}${feedback}`,
        onUsage: (i, o) => { input += i; output += o; },
      });
      if (out.status === 'out_of_scope') return reply('out_of_scope', REPLIES.out_of_scope);

      const used = [...new Set(out.used ?? [])];
      const sources = records.filter((r) => used.includes(r.alias)).map(({ type, id, title }) => ({ type, id, title }));
      const answer = out.answer?.trim();
      // An answer that cites no record isn't grounded in the data.
      if (out.status !== 'answered' || !sources.length || !answer) return reply('not_in_data', REPLIES.not_in_data);

      const bad = unsupportedFigures(answer, known, aliases);
      if (!bad.length) return reply('answered', answer, sources);
      console.warn('Finance answer had unsupported figures', bad);
      if (attempt === 1) return reply('unverified', REPLIES.unverified, sources);
      feedback = `\n\nYour previous answer used figures that are not in the records: ${bad.join(', ')}. Answer again using only figures copied from the records.`;
    }
    throw new HttpError(502, 'No answer was generated');
  } finally {
    if (input || output) {
      const { error } = await db.from('finance_ai_usage').insert({ input_tokens: input, output_tokens: output });
      if (error) console.error('Could not log finance AI usage', error);
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    if (!GEMINI_API_KEY) throw new HttpError(503, 'AI is not configured: set the GEMINI_API_KEY secret', 'ai_not_configured');
    const db = financeOnly((await userClient(req)).db as SupabaseClient);
    return json(await ask(db, await req.json().catch(() => ({}))));
  } catch (err) {
    return errorResponse(err);
  }
});
