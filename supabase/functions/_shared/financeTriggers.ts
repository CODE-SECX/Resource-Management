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

/**
 * The longest stretch without a price that still allows saying a prediction was missed. Funds and
 * currencies skip weekends and holidays; crypto and metals only give the price on the day we ask.
 */
export const MAX_GAP_DAYS = { mutual_fund: 10, currency: 10, crypto: 4, metal: 4 } as const;

export interface PredictionInput {
  start_price: number;
  start_date: string;
  target_price: number;
  direction: 'above' | 'below';
  due_date: string;
  /** The day it was saved. Earlier prices never count, even if the source published them late. */
  made_on: string;
}

export interface Judgement {
  /** Absent while the prediction stays open. right = hit, wrong = missed, void = unverifiable. */
  outcome?: 'right' | 'wrong' | 'void';
  closest?: { price: number; date: string };
  /** How far it got, as a % of the way from the starting price to the target. */
  progress?: number;
  /** The price that hit the target, or the last one before a missed deadline. */
  result?: { price: number; date: string };
  note: string;
}

/**
 * Hit: any daily price from the day it was made to the deadline reaches the target.
 * Missed: the deadline passed and the prices cover the period without a long gap.
 * Unverifiable: the deadline passed, nothing reached the target, but data is missing.
 */
export function judgePrediction(p: PredictionInput, prices: Point[], today: string, maxGap: number, fetchFailed = false): Judgement {
  const up = p.direction === 'above';
  const all = [...prices].filter((x) => x.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const window = all.filter((x) => x.date > p.start_date && x.date >= p.made_on && x.date <= p.due_date);
  const hit = window.find((x) => (up ? x.price >= p.target_price : x.price <= p.target_price));
  const best = hit ?? window.reduce<Point | undefined>((a, b) => (!a || (up ? b.price > a.price : b.price < a.price) ? b : a), undefined);
  const reached = best && {
    closest: { price: best.price, date: best.date },
    progress: Number((((best.price - p.start_price) / (p.target_price - p.start_price)) * 100).toFixed(2)),
  };
  if (hit) return { ...reached, outcome: 'right', result: { price: hit.price, date: hit.date }, note: '' };

  const last = window.at(-1);
  if (today <= p.due_date) {
    const newest = last?.date ?? p.start_date;
    return { ...reached, note: daysBetween(newest, today) > STALE_DAYS ? `No price newer than ${newest}.` : '' };
  }
  // The price for the deadline day may be published a little late.
  const covered = all.some((x) => x.date >= p.due_date);
  if (!covered && daysBetween(p.due_date, today) < 5) return { ...reached, note: 'Waiting for the last prices up to the deadline.' };
  // A failed fetch may have left a hole that the next run fills in.
  if (fetchFailed && daysBetween(p.due_date, today) <= 14) return { ...reached, note: 'Prices could not be fetched. It will be tried again.' };

  const seen = [p.start_date, ...window.map((x) => x.date), p.due_date];
  for (let i = 1; i < seen.length; i++) {
    if (daysBetween(seen[i - 1], seen[i]) > maxGap) {
      return { ...reached, outcome: 'void', note: `No reliable price data between ${seen[i - 1]} and ${seen[i]}.` };
    }
  }
  return { ...reached, outcome: 'wrong', result: last && { price: last.price, date: last.date }, note: '' };
}
