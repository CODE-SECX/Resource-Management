// Reads the Finance data the AI may see. It only ever takes a `financeOnly` handle.
import { HttpError } from './gemini.ts';
import { istDate, type FinanceData, type ReminderData } from './financeAi.ts';
import type { FinanceDb } from './financeDb.ts';
import { day } from './financeCheck.ts';
import type { Call, Indicator, Link, Note, Reading } from './financeCore.ts';
import type { Review } from './financeReport.ts';

export async function rows<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
}

export async function loadData(db: FinanceDb): Promise<FinanceData> {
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
  // Skipped if the reviews migration hasn't been applied.
  const reviews = await rows<Review>(db.from('finance_reviews').select('*').limit(500)).catch((error) => {
    console.warn('Reviews not loaded', error);
    return [] as Review[];
  });
  return {
    reviews,
    links,
    notes: fix(notes).map((n) => ({ ...n, happened_on: n.happened_on?.slice(0, 10) ?? null })),
    calls: fix(calls).map((c) => ({ ...c, due_date: c.due_date.slice(0, 10) })),
    indicators: indicators.map((i) => ({ ...i, readings: dated.filter((r) => r.indicator_id === i.id) })),
  };
}

/** Reminders with the last price fetched for each. Skipped if their migration hasn't been applied. */
export async function loadReminders(db: FinanceDb): Promise<ReminderData[]> {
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

/** Throws once the user has used today's allowance of AI requests (India time). */
export async function checkLimit(db: FinanceDb, today: string) {
  const limit = Number(Deno.env.get('FINANCE_AI_DAILY_LIMIT')) || 100;
  const recent = await rows<{ created_at: string }>(
    db.from('finance_ai_usage').select('created_at').order('created_at', { ascending: false }).limit(limit),
  );
  if (recent.filter((r) => istDate(r.created_at) === today).length >= limit) {
    throw new HttpError(429, `You have reached today’s limit of ${limit} AI requests`);
  }
}

export async function logUsage(db: FinanceDb, input: number, output: number) {
  if (!input && !output) return;
  const { error } = await db.from('finance_ai_usage').insert({ input_tokens: input, output_tokens: output });
  if (error) console.error('Could not log finance AI usage', error);
}
