// The accuracy report's arithmetic. Pure functions: every count, rate and price figure in the report
// comes from here, never from the AI.
import { istDate } from './financeAi.ts';
import { isMine, type Call } from './financeCore.ts';
import { daysBetween } from './financeTriggers.ts';

export type ReportKind = 'mutual_fund' | 'currency' | 'crypto' | 'metal';
export interface ReportAsset { id: string; kind: ReportKind; symbol: string; name: string }
export interface Review {
  call_id: string;
  outcome: 'right' | 'wrong';
  reasons: { text: string; title: string; url: string; published: string | null }[];
  right_points: string;
  wrong_points: string;
  next_time: string[];
  mistakes: string[];
  search_note: string;
  created_at: string;
}

/** Fewer closed predictions than this is too few to read much into a rate. */
export const SMALL_SAMPLE = 5;

export interface Group { label: string; hit: number; missed: number; unverifiable: number; n: number; hitRate: number | null; avgConfidence: number | null }

export function tally(label: string, calls: Call[]): Group {
  const scored = calls.filter((c) => c.outcome === 'right' || c.outcome === 'wrong');
  const hit = scored.filter((c) => c.outcome === 'right').length;
  return {
    label,
    hit,
    missed: scored.length - hit,
    unverifiable: calls.filter((c) => c.outcome === 'void').length,
    n: scored.length,
    hitRate: scored.length ? (hit / scored.length) * 100 : null,
    avgConfidence: scored.length ? scored.reduce((sum, c) => sum + c.confidence, 0) / scored.length : null,
  };
}

const KIND_LABELS: Record<ReportKind, string> = { mutual_fund: 'Mutual funds', currency: 'Currencies', crypto: 'Crypto', metal: 'Gold and silver' };
const OTHER = 'Other (scored by hand)';
const FRAMES: [string, number][] = [['Up to 1 month', 31], ['1 to 3 months', 92], ['3 to 12 months', 366], ['Over a year', Infinity]];
const BANDS: [string, number][] = [['Under 50%', 49], ['50–69%', 69], ['70–89%', 89], ['90% and over', 99]];

/** Days from the day it was made (India time) to the deadline. */
export const horizon = (c: Call) => daysBetween(istDate(c.created_at), c.due_date);

/** Hit rates for one maker's closed predictions, by asset type, time frame and stated confidence. */
export function breakdown(calls: Call[], assets: ReportAsset[]) {
  const closed = calls.filter((c) => c.outcome);
  const group = (labels: string[], of: (c: Call) => string) =>
    labels.map((label) => tally(label, closed.filter((c) => of(c) === label))).filter((g) => g.n + g.unverifiable > 0);
  const kindOf = (c: Call) => {
    const asset = assets.find((a) => a.id === c.asset_id);
    return asset ? KIND_LABELS[asset.kind] : OTHER;
  };
  return {
    overall: tally('All closed', closed),
    byKind: group([...Object.values(KIND_LABELS), OTHER], kindOf),
    byFrame: group(FRAMES.map(([l]) => l), (c) => FRAMES.find(([, max]) => horizon(c) <= max)![0]),
    byConfidence: group(BANDS.map(([l]) => l), (c) => BANDS.find(([, max]) => c.confidence <= max)![0]),
  };
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 4 })}`;
const percent = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;

/** "What was expected" and "what happened", written from the stored figures. */
export function story(c: Call, date: (d: string) => string = (d) => d): { expected: string; happened: string } {
  const by = `by ${date(c.due_date)}`;
  const expected = c.asset_id
    ? `${inr(c.target_price!)} or ${c.direction === 'above' ? 'higher' : 'lower'} ${by}, from ${inr(c.start_price!)} on ${date(c.start_date!)} (${percent(c.percent!)}), at ${c.confidence}% confidence.`
    : `“${c.statement}” ${by}, at ${c.confidence}% confidence.`;
  if (!c.asset_id) {
    const happened = { right: 'Marked as a hit.', wrong: 'Marked as missed.', void: 'Marked as unverifiable.' }[c.outcome!];
    return { expected, happened: c.lesson ? `${happened} Note when scored: ${c.lesson}` : happened };
  }
  const change = (price: number) => percent(((price - c.start_price!) / c.start_price!) * 100);
  if (c.outcome === 'right') {
    return { expected, happened: `The price reached ${inr(c.result_price!)} on ${date(c.result_date!)} (${change(c.result_price!)}).` };
  }
  const closest = c.closest_price == null ? ''
    : ` The closest was ${inr(c.closest_price)} on ${date(c.closest_date!)}, ${c.progress! <= 0 ? 'which never moved towards the target' : `${Math.round(c.progress!)}% of the way`}.`;
  if (c.outcome === 'void') return { expected, happened: `It could not be checked. ${c.check_note ?? ''}${closest}`.trim() };
  const end = c.result_price == null ? 'The deadline passed.' : `The last price before the deadline was ${inr(c.result_price)} on ${date(c.result_date!)} (${change(c.result_price)}).`;
  return { expected, happened: end + closest };
}

/**
 * Kinds of mistake. The first group is read straight off the record; the second is the AI's
 * judgement of the reasoning, and is labelled so.
 */
export const MISTAKES: Record<string, { label: string; check: string; byAi?: boolean }> = {
  overconfident: { label: 'Very sure, and wrong', check: 'Before going above 70%, write down what would make this fail.' },
  underconfident: { label: 'Very unsure, and it happened', check: 'Check whether you are discounting your own evidence.' },
  wrong_direction: { label: 'The price never moved towards the target', check: 'State the strongest case for the price going the other way.' },
  too_ambitious: { label: 'Got less than halfway to the target', check: 'Compare the change you expect with how much this usually moves in that time.' },
  not_enough_time: { label: 'Got halfway or more, but ran out of time', check: 'Ask whether the deadline gives the move enough time.' },
  no_reasoning: { label: 'No reasoning written down', check: 'Write why, so there is something to check later.' },
  missed_factor: { label: 'Left out an important factor', check: 'List what else could move this before the deadline.', byAi: true },
  weak_evidence: { label: 'Reasoning not backed by evidence', check: 'Name the data that supports each reason.', byAi: true },
  single_reason: { label: 'Relied on a single reason', check: 'Find a second, independent reason.', byAi: true },
  assumed_trend: { label: 'Assumed a recent trend would continue', check: 'Ask what would end the current trend.', byAi: true },
};

export function recordMistakes(c: Call): string[] {
  const tags: string[] = [];
  if (c.outcome === 'right' && c.confidence <= 30) tags.push('underconfident');
  if (c.outcome !== 'wrong') return tags;
  if (c.confidence >= 70) tags.push('overconfident');
  if (c.asset_id && c.progress != null) tags.push(c.progress <= 0 ? 'wrong_direction' : c.progress < 50 ? 'too_ambitious' : 'not_enough_time');
  if (isMine(c) && !c.reasoning.trim()) tags.push('no_reasoning');
  return tags;
}

/** A review counts only while the prediction still has the outcome it was written for. */
export const reviewOf = (c: Call, reviews: Review[]) => reviews.find((r) => r.call_id === c.id && r.outcome === c.outcome);

export function mistakesOf(c: Call, reviews: Review[]): string[] {
  const judged = (reviewOf(c, reviews)?.mistakes ?? []).filter((m) => MISTAKES[m]?.byAi);
  return [...new Set([...recordMistakes(c), ...judged])];
}

/** Mistakes seen more than once, most frequent first. */
export function repeatedMistakes(calls: Call[], reviews: Review[]) {
  const counts = new Map<string, number>();
  for (const c of calls) for (const m of mistakesOf(c, reviews)) counts.set(m, (counts.get(m) ?? 0) + 1);
  return [...counts].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).map(([tag, count]) => ({ tag, count, ...MISTAKES[tag] }));
}

/** The fixed check for each repeated mistake, then the latest reviews' own points. */
export function checklist(calls: Call[], reviews: Review[]): string[] {
  const recent = [...calls].sort((a, b) => (b.resolved_at ?? '').localeCompare(a.resolved_at ?? ''))
    .flatMap((c) => reviewOf(c, reviews)?.next_time ?? []);
  return [...new Set([...repeatedMistakes(calls, reviews).map((m) => m.check), ...recent])].slice(0, 10);
}

export interface Lesson { call: Call; points: string[] }
export interface Draft { kind?: ReportKind; symbol?: string; statement?: string }

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []);

/** Lessons from closed predictions like the one being written: same asset, same type, or similar wording. */
export function similarLessons(draft: Draft, calls: Call[], assets: ReportAsset[], reviews: Review[], limit = 3): Lesson[] {
  const wanted = words(draft.statement ?? '');
  return calls
    .filter((c) => c.outcome === 'right' || c.outcome === 'wrong')
    .map((c) => {
      const asset = assets.find((a) => a.id === c.asset_id);
      const score = draft.kind
        ? asset?.kind === draft.kind ? (asset.symbol === draft.symbol ? 3 : 1) : 0
        : !asset && [...words(c.statement)].filter((w) => wanted.has(w)).length >= 2 ? 1 : 0;
      const review = reviewOf(c, reviews);
      const points = [...new Set([c.lesson, ...(review?.next_time ?? []), ...mistakesOf(c, reviews).map((m) => MISTAKES[m].check)])]
        .filter(Boolean).slice(0, 3);
      return { call: c, points, score };
    })
    .filter((x) => x.score > 0 && x.points.length)
    // Closest match first, then misses (more to learn), then the newest.
    .sort((a, b) => b.score - a.score || Number(a.call.outcome === 'right') - Number(b.call.outcome === 'right')
      || (b.call.resolved_at ?? '').localeCompare(a.call.resolved_at ?? ''))
    .slice(0, limit)
    .map(({ call, points }) => ({ call, points }));
}
