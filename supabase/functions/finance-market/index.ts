// Signed-in actions for "pick up later": search for assets, create a reminder, and check now.
// Secrets (all optional, each enables a source): METALS_DEV_API_KEY, TAVILY_API_KEY, COINGECKO_API_KEY.

import { corsHeaders, errorResponse, json, serviceClient, userClient } from '../_shared/http.ts';
import { HttpError } from '../_shared/gemini.ts';
import { istDate } from '../_shared/financeAi.ts';
import { ownedBy, type OwnerDb } from '../_shared/financeDb.ts';
import { day, runChecks, storePrices } from '../_shared/financeCheck.ts';
import { describeAsset, fetchPrices, MarketError, searchAssets } from '../_shared/financeMarket.ts';
import { addDays, inr, STALE_DAYS, targetFromPercent } from '../_shared/financeTriggers.ts';

const MAX_REMINDERS = 100;

type Body = Record<string, unknown>;
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const bad = (message: string): never => { throw new HttpError(400, message); };

async function one<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T | undefined> {
  const { data, error } = await query;
  if (error) throw error;
  return (data as T[])[0];
}

/** Finds or creates the asset, fetches its price now, and works out the baseline and target. */
async function priceTrigger(db: OwnerDb, body: Body, type: 'price' | 'percent') {
  const info = await describeAsset(text(body.kind, 20), text(body.symbol, 80));
  const today = istDate();
  const points = await fetchPrices(info.kind, info.symbol, addDays(today, -STALE_DAYS), new Map());
  const latest = points.at(-1);
  if (!latest) bad(`${info.source} has no recent price for this, so it can’t be tracked`);

  const find = () => one<{ id: string }>(db.from('finance_assets').select('id').eq('kind', info.kind).eq('symbol', info.symbol));
  let asset = await find();
  if (!asset) {
    const { error } = await db.from('finance_assets').insert({ ...info });
    if (error && (error as { code?: string }).code !== '23505') throw error;
    asset = await find();
  }
  await storePrices(db, { id: asset!.id, source: info.source }, points);

  const baseline = latest!.price;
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
  return {
    asset_id: asset!.id, baseline_price: baseline, baseline_date: latest!.date, target_price: target, percent,
    direction: target > baseline ? 'above' : 'below',
  };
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
  const { error } = await db.from('finance_reminders').insert({ title, note: text(body.note, 2000), trigger_type: type, ...trigger });
  if (error) throw error;
  return { ok: true };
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
    const { userId } = await userClient(req);
    const db = ownedBy(serviceClient(), userId);
    const body: Body = await req.json().catch(() => ({}));
    switch (body.action) {
      case 'search':
        return json({ results: await searchAssets(text(body.kind, 20), text(body.query, 100)) });
      case 'create':
        return json(await create(db, body));
      case 'check':
        return json(await checkNow(db));
      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (err) {
    return errorResponse(err instanceof MarketError ? new HttpError(502, err.message) : err);
  }
});
