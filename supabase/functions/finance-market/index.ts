// Signed-in actions that need market data: search for assets, create a reminder or a price
// prediction, check now, and write the review of a closed prediction.
// Secrets (all optional, each enables a source): METALS_DEV_API_KEY, TAVILY_API_KEY, COINGECKO_API_KEY.
// GEMINI_API_KEY is needed only for predictions made by the AI and for reviews.

import { corsHeaders, errorResponse, json, serviceClient, userClient } from '../_shared/http.ts';
import { GEMINI_API_KEY, HttpError } from '../_shared/gemini.ts';
import { istDate } from '../_shared/financeAi.ts';
import { financeOnly, ownedBy, type FinanceDb, type OwnerDb } from '../_shared/financeDb.ts';
import { checkLimit, logUsage, rows } from '../_shared/financeData.ts';
import { aiEstimate, priceHistory } from '../_shared/financePredict.ts';
import { writeReview } from '../_shared/financeReview.ts';
import type { Call, CallUpdate } from '../_shared/financeCore.ts';
import { day, runChecks, storePrices } from '../_shared/financeCheck.ts';
import { describeAsset, fetchPrices, MarketError, searchAssets } from '../_shared/financeMarket.ts';
import { addDays, inr, STALE_DAYS, targetFromPercent } from '../_shared/financeTriggers.ts';

const MAX_REMINDERS = 100;
const MAX_OPEN_PREDICTIONS = 100;
const MAX_PREDICTION_DAYS = 730;

type Body = Record<string, unknown>;
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const bad = (message: string): never => { throw new HttpError(400, message); };

async function one<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T | undefined> {
  const { data, error } = await query;
  if (error) throw error;
  return (data as T[])[0];
}

/** Finds or creates the asset and fetches its price now, going back `days` where the source can. */
async function quote(db: OwnerDb, body: Body, days = STALE_DAYS) {
  const info = await describeAsset(text(body.kind, 20), text(body.symbol, 80));
  const points = await fetchPrices(info.kind, info.symbol, addDays(istDate(), -days), new Map());
  const latest = points.at(-1);
  if (!latest || latest.date < addDays(istDate(), -STALE_DAYS)) bad(`${info.source} has no recent price for this, so it can’t be tracked`);

  const find = () => one<{ id: string }>(db.from('finance_assets').select('id').eq('kind', info.kind).eq('symbol', info.symbol));
  let asset = await find();
  if (!asset) {
    const { error } = await db.from('finance_assets').insert({ ...info });
    if (error && (error as { code?: string }).code !== '23505') throw error;
    asset = await find();
  }
  await storePrices(db, { id: asset!.id, source: info.source }, points);
  return { ...info, id: asset!.id, points, latest: latest! };
}

/** The target from either a % change or a price, checked against the starting price. */
function aim(baseline: number, body: Body, type: 'price' | 'percent') {
  let target: number, percent: number | null = null;
  if (type === 'percent') {
    percent = Number(body.percent);
    if (!Number.isFinite(percent) || percent === 0 || percent <= -100 || percent > 1000) bad('Enter a change such as 10 or -5 (percent)');
    target = targetFromPercent(baseline, percent!);
  } else {
    target = Number(body.target_price);
    if (!Number.isFinite(target) || target <= 0) bad('Enter a target price');
    if (target === baseline) bad(`The price is already ${inr(baseline)}`);
  }
  return { target, percent, direction: target > baseline ? 'above' as const : 'below' as const };
}

async function priceTrigger(db: OwnerDb, body: Body, type: 'price' | 'percent') {
  const asset = await quote(db, body);
  const { target, percent, direction } = aim(asset.latest.price, body, type);
  return {
    asset_id: asset.id, baseline_price: asset.latest.price, baseline_date: asset.latest.date, target_price: target, percent, direction,
  };
}

const longDate = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Saves a price prediction. The statement, price basis and starting price are all written here. */
async function predict(db: OwnerDb, userDb: FinanceDb, body: Body) {
  const madeBy = body.made_by === 'ai' ? 'ai' : 'me';
  const today = istDate();
  const due = text(body.due_date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || day(new Date(due)) !== due || due <= today) bad('Pick a deadline after today');
  if (due > addDays(today, MAX_PREDICTION_DAYS)) bad('Pick a deadline within two years');
  let confidence = Number(body.confidence);
  let reasoning = text(body.reasoning, 2000);
  if (madeBy === 'me' && !(Number.isInteger(confidence) && confidence >= 1 && confidence <= 99)) bad('Confidence must be from 1 to 99%');

  const open = await rows<{ asset_id: string | null }>(db.from('finance_calls').select('asset_id').is('outcome', null).limit(1000));
  if (open.filter((c) => c.asset_id).length >= MAX_OPEN_PREDICTIONS) bad(`You can have ${MAX_OPEN_PREDICTIONS} open price predictions`);

  const noteId = text(body.note_id, 40) || null;
  if (noteId && !(await one(db.from('finance_notes').select('id').eq('id', noteId)))) bad('That note no longer exists');

  if (madeBy === 'ai') {
    if (!GEMINI_API_KEY) throw new HttpError(503, 'AI is not configured: set the GEMINI_API_KEY secret', 'ai_not_configured');
    await checkLimit(userDb, today);
  }

  // A year of history, for the AI's estimate.
  const asset = await quote(db, body, madeBy === 'ai' ? 400 : STALE_DAYS);
  const start = asset.latest;
  const type = body.target_type === 'price' ? 'price' : 'percent';
  const { target, percent, direction } = aim(start.price, body, type);
  const change = Number((percent ?? ((target - start.price) / start.price) * 100).toFixed(2));
  const move = type === 'percent'
    ? `${direction === 'above' ? 'rise' : 'fall'} ${Math.abs(change)}% (to ${inr(target)} or ${direction === 'above' ? 'higher' : 'lower'})`
    : `${direction === 'above' ? 'rise to' : 'fall to'} ${inr(target)}`;
  const statement = `${asset.name} will ${move} by ${longDate(due)}`.slice(0, 500);

  if (madeBy === 'ai') {
    let input = 0, output = 0;
    try {
      const claim = `${statement}. Starting price ${inr(start.price)} ${asset.unit} on ${start.date}.`;
      const estimate = await aiEstimate(userDb, claim, today, priceHistory(asset.points, today), (i, o) => { input += i; output += o; });
      if (!estimate) throw new HttpError(422, 'The AI could not give reasoning from your data alone, so nothing was saved. Try again.');
      ({ confidence, reasoning } = estimate);
    } finally {
      await logUsage(userDb, input, output);
    }
  }

  const { data, error } = await db.from('finance_calls').insert({
    statement, reasoning, confidence, due_date: due, note_id: noteId, made_by: madeBy,
    asset_id: asset.id, basis: `${asset.name} · ${asset.source} · ${asset.unit} · INR`,
    start_price: start.price, start_date: start.date, target_price: target, percent: change, direction,
  }).select('id').single();
  if (error) throw error;
  return { ok: true, id: (data as { id: string }).id };
}

async function create(db: OwnerDb, body: Body) {
  const title = text(body.title, 200);
  if (!title) bad('Give it a title');
  const type = text(body.trigger_type, 10);
  const { data: existing, error: countError } = await db.from('finance_reminders').select('id').neq('status', 'done');
  if (countError) throw countError;
  if ((existing as unknown[]).length >= MAX_REMINDERS) bad(`You can have ${MAX_REMINDERS} active reminders. Finish or delete some first.`);

  let trigger: Body = {};
  if (type === 'date') {
    const date = text(body.trigger_date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || day(new Date(date)) !== date || date < istDate()) bad('Pick today or a later date');
    trigger = { trigger_date: date };
  } else if (type === 'event') {
    const event = text(body.event_text, 300);
    if (event.length < 10) bad('Describe the event in a few words');
    trigger = { event_text: event };
  } else if (type === 'price' || type === 'percent') {
    trigger = await priceTrigger(db, body, type);
  } else if (type !== 'none') {
    bad('Unknown trigger');
  }
  const { data, error } = await db.from('finance_reminders').insert({ title, note: text(body.note, 2000), trigger_type: type, ...trigger }).select('id').single();
  if (error) throw error;
  return { ok: true, id: (data as { id: string }).id };
}

/** Explains one closed prediction and saves the review. The outcome itself is never changed. */
async function review(db: OwnerDb, userDb: FinanceDb, body: Body) {
  if (!GEMINI_API_KEY) throw new HttpError(503, 'AI is not configured: set the GEMINI_API_KEY secret', 'ai_not_configured');
  const id = text(body.call_id, 40);
  const found = await one<Call>(db.from('finance_calls').select('*').eq('id', id));
  if (!found || (found.outcome !== 'right' && found.outcome !== 'wrong')) bad('Only a prediction that was hit or missed can be reviewed');
  const call = { ...found!, due_date: day(found!.due_date)!, start_date: day(found!.start_date), closest_date: day(found!.closest_date), result_date: day(found!.result_date) };
  const today = istDate();
  await checkLimit(userDb, today);
  const updates = await rows<CallUpdate>(db.from('finance_call_updates').select('*').eq('call_id', id).order('created_at').limit(20));
  const asset = call.asset_id ? await one<{ name: string }>(db.from('finance_assets').select('name').eq('id', call.asset_id)) : undefined;
  let input = 0, output = 0;
  try {
    const written = await writeReview(call, updates, asset?.name, today, (i, o) => { input += i; output += o; });
    const { error } = await db.from('finance_reviews').upsert([{ ...written, created_at: new Date().toISOString() }], { onConflict: 'call_id' });
    if (error) throw error;
    return { ok: true };
  } finally {
    await logUsage(userDb, input, output);
  }
}

async function checkNow(db: OwnerDb) {
  const last = await one<{ ran_at: string }>(db.from('finance_job_runs').select('ran_at').eq('manual', true).order('ran_at', { ascending: false }).limit(1));
  if (last && Date.now() - new Date(last.ran_at).getTime() < 60_000) throw new HttpError(429, 'Checked a moment ago. Try again in a minute.');
  let events = 0;
  return runChecks(db, { cache: new Map(), mayCheckEvent: () => ++events <= 5 }, true);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const { db: caller, userId } = await userClient(req);
    const db = ownedBy(serviceClient(), userId);
    const body: Body = await req.json().catch(() => ({}));
    switch (body.action) {
      case 'search':
        return json({ results: await searchAssets(text(body.kind, 20), text(body.query, 100)) });
      case 'create':
        return json(await create(db, body));
      case 'predict':
        return json(await predict(db, financeOnly(caller), body));
      case 'review':
        return json(await review(db, financeOnly(caller), body));
      case 'check':
        return json(await checkNow(db));
      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (err) {
    return errorResponse(err instanceof MarketError ? new HttpError(502, err.message) : err);
  }
});
