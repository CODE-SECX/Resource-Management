// When a reminder fires. Pure functions: no network, database or AI.

export interface TriggerInput {
  trigger_type: 'none' | 'date' | 'price' | 'percent' | 'event';
  trigger_date: string | null;
  baseline_price: number | null;
  baseline_date: string | null;
  target_price: number | null;
  percent: number | null;
  direction: 'above' | 'below' | null;
}
export interface Point { date: string; price: number; source: string }

/** How old the newest price may be (days) before a check says it has no recent data. */
export const STALE_DAYS = 10;

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
export const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 4 })}`;

/** The price a % change from the baseline means. Rounded, so 100 +10% is 110 and not 110.00000000000001. */
export const targetFromPercent = (baseline: number, percent: number) => Number((baseline * (1 + percent / 100)).toFixed(6));

/**
 * `reason` is set when the reminder fires. `note` says why it couldn't be judged: missing data never
 * fires a reminder. Price triggers fire on the first price since the baseline that reaches the target.
 */
export function evaluate(r: TriggerInput, prices: Point[], today: string): { reason?: string; note?: string } {
  if (r.trigger_type === 'date') {
    return r.trigger_date && r.trigger_date <= today ? { reason: `The date you set, ${r.trigger_date}, has arrived.` } : {};
  }
  if (r.trigger_type !== 'price' && r.trigger_type !== 'percent') return {};
  const { baseline_price: base, baseline_date: since, target_price: target, direction } = r;
  if (base === null || since === null || target === null || direction === null) return { note: 'This reminder is incomplete.' };

  const after = prices.filter((p) => p.date >= since && p.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const hit = after.find((p) => (direction === 'above' ? p.price >= target : p.price <= target));
  if (hit) {
    const change = ((hit.price - base) / base) * 100;
    return {
      reason: `Price was ${inr(hit.price)} on ${hit.date} (${hit.source}), ${direction === 'above' ? 'at or above' : 'at or below'} your ${inr(target)} target. ` +
        `That is ${change >= 0 ? '+' : ''}${change.toFixed(2)}% from ${inr(base)} on ${since}.`,
    };
  }
  const last = after.at(-1);
  if (!last || daysBetween(last.date, today) > STALE_DAYS) {
    return { note: last ? `No price newer than ${last.date}.` : `No price data since ${since}.` };
  }
  return {};
}
