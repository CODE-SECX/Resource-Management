// Finance assistant: answers questions from the caller's Finance data and nothing else, and drafts
// new entries from text the user gives. It never saves an entry: the app does, once the user confirms.
//
// Secrets: GEMINI_API_KEY (required), GEMINI_MODEL, FINANCE_AI_DAILY_LIMIT (default 100).
//
// Isolation is enforced here, not just in the prompt: after sign-in is checked, the only database
// handle is `financeOnly`, which refuses any table not named finance_*. All queries use the caller's
// JWT, so RLS also limits them to the caller's rows.

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { GEMINI_API_KEY, HttpError, generateJson } from '../_shared/gemini.ts';
import { corsHeaders, errorResponse, json, userClient } from '../_shared/http.ts';
import { ANSWER_SCHEMA, SYSTEM_PROMPT, buildRecords, istDate, unsupportedFigures, type Source } from '../_shared/financeAi.ts';
import { financeOnly, type FinanceDb } from '../_shared/financeDb.ts';
import { checkLimit, loadData, loadReminders, logUsage } from '../_shared/financeData.ts';
import { cleanDraft, DRAFT_PROMPT, DRAFT_SCHEMA, draftRecords, MAX_INPUT_CHARS } from '../_shared/financeDraft.ts';

const MAX_QUESTION_CHARS = 1_000;

const REPLIES = {
  no_data: 'There is nothing in your Finance section yet. Add a note, a prediction or an indicator, then ask again.',
  not_in_data: 'Your Finance data doesn’t cover that, so I won’t guess. Add a note or log an indicator about it and ask again.',
  out_of_scope: 'I can only help with what is in your Finance section.',
  unverified: 'I couldn’t answer without using figures that aren’t in your records, so I’ve held the answer back. Open the records below, or ask more specifically.',
};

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
    await logUsage(db, input, output);
  }
}

async function draft(db: FinanceDb, body: { text?: unknown }) {
  const input = String(body.text ?? '').trim();
  if (input.length < 10) throw new HttpError(400, 'Write a sentence or two first');
  if (input.length > MAX_INPUT_CHARS) throw new HttpError(400, `Keep it under ${MAX_INPUT_CHARS} characters`);
  const today = istDate();
  await checkLimit(db, today);
  const data = await loadData(db);
  const context = { input, today, notes: data.notes, links: data.links, indicators: data.indicators };
  const { text: existing, aliases } = draftRecords(context);
  let inputTokens = 0, outputTokens = 0;
  try {
    const out = await generateJson<Record<string, unknown>>({
      system: DRAFT_PROMPT,
      schema: DRAFT_SCHEMA,
      prompt: `Today is ${today}.\n\nExisting entries:\n${existing || 'none'}\n\nThe user's text:\n${JSON.stringify(input)}`,
      onUsage: (i, o) => { inputTokens += i; outputTokens += o; },
    });
    return cleanDraft(out, context, aliases);
  } finally {
    await logUsage(db, inputTokens, outputTokens);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    if (!GEMINI_API_KEY) throw new HttpError(503, 'AI is not configured: set the GEMINI_API_KEY secret', 'ai_not_configured');
    const db = financeOnly((await userClient(req)).db as SupabaseClient);
    const body = await req.json().catch(() => ({}));
    return json(await (body.action === 'draft' ? draft(db, body) : ask(db, body)));
  } catch (err) {
    return errorResponse(err);
  }
});
