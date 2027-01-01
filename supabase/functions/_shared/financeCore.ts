// Finance types and pure logic (no database access, so it can be tested directly).

export type NoteKind = 'concept' | 'event' | 'idea';
export type Effect = 'raises' | 'lowers' | 'affects';
export type Outcome = 'right' | 'wrong' | 'void';

export interface Note {
  id: string;
  kind: NoteKind;
  title: string;
  summary: string;
  topic: string;
  source: string;
  happened_on: string | null;
  sections: Record<string, string>;
  body_text: string;
  created_at: string;
  updated_at: string;
}

export interface Link { id: string; from_id: string; to_id: string; effect: Effect }

export interface Call {
  id: string;
  statement: string;
  reasoning: string;
  confidence: number;
  due_date: string;
  note_id: string | null;
  outcome: Outcome | null;
  lesson: string;
  resolved_at: string | null;
  created_at: string;
  made_by?: 'me' | 'ai';
  // Set only on price predictions, which the server creates and scores from fetched prices.
  asset_id?: string | null;
  basis?: string | null;
  start_price?: number | null;
  start_date?: string | null;
  target_price?: number | null;
  percent?: number | null;
  direction?: 'above' | 'below' | null;
  closest_price?: number | null;
  closest_date?: string | null;
  progress?: number | null;
  result_price?: number | null;
  result_date?: string | null;
  check_note?: string;
  last_checked_at?: string | null;
  acknowledged_at?: string | null;
}

/** A dated note added to a prediction. The prediction itself never changes. */
export interface CallUpdate { id: string; call_id: string; body: string; created_at: string }

export interface Reading { as_of: string; value: number }
export interface Indicator { id: string; name: string; unit: string; readings: Reading[] }

/** Limits on the files attached to a note or a lesson. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILES = 10;
/** What can be attached, by file extension. No SVG: it can carry scripts. */
export const FILE_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
};
export const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
export const fileType = (name: string): string | undefined => (name.includes('.') ? FILE_TYPES[extensionOf(name)] : undefined);

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced'] as const;
export type Level = (typeof LEVELS)[number];

/** A "Fundamentals" entry. */
export interface Lesson {
  id: string;
  title: string;
  topic: string;
  level: Level;
  url: string;
  content: string;
  body_text: string;
  created_at: string;
  updated_at: string;
}

/** The structure each kind of note is written in. */
export const TEMPLATES: Record<NoteKind, { label: string; hint: string; sections: { key: string; label: string; prompt: string }[] }> = {
  concept: {
    label: 'Concept',
    hint: 'Something that works a certain way: inflation, duration, moat',
    sections: [
      { key: 'how', label: 'How it works', prompt: 'The mechanism, step by step' },
      { key: 'example', label: 'Real-world example', prompt: 'A case with actual numbers' },
      { key: 'matters', label: 'Why it matters', prompt: 'What changes for you, markets or the economy' },
      { key: 'trap', label: 'Common mistake', prompt: 'What people usually get wrong' },
    ],
  },
  event: {
    label: 'Event',
    hint: 'Something that happened: a crisis, a policy change, a crash',
    sections: [
      { key: 'what', label: 'What happened', prompt: 'The facts, briefly' },
      { key: 'why', label: 'Why it happened', prompt: 'Causes and incentives' },
      { key: 'winners', label: 'Winners and losers', prompt: 'Who gained, who paid' },
      { key: 'lesson', label: 'What to remember', prompt: 'What would help you spot it next time' },
    ],
  },
  idea: {
    label: 'Idea',
    hint: 'A view or argument you want to test',
    sections: [
      { key: 'idea', label: 'The idea', prompt: 'State it clearly' },
      { key: 'for', label: 'Evidence for', prompt: 'What supports it' },
      { key: 'against', label: 'The case against', prompt: 'The strongest reason it could be wrong' },
      { key: 'use', label: 'How I would use it', prompt: 'A decision it would change' },
    ],
  },
};

export const KINDS = Object.keys(TEMPLATES) as NoteKind[];
export const TOPICS = ['Macro', 'Monetary policy', 'Fiscal policy', 'Markets', 'Investing', 'Banking', 'Trade', 'Personal finance', 'Behaviour'];

/** Local calendar date as YYYY-MM-DD. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Formats YYYY-MM-DD without the time-zone shift `new Date(string)` would cause. */
export function formatDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const formatValue = (value: number, unit: string) =>
  `${value.toLocaleString(undefined, { maximumFractionDigits: 4 })}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;

/** A prediction waiting for the user to score it. Price predictions score themselves. */
export const isDue = (call: Call, on = today()) => !call.outcome && !call.asset_id && call.due_date <= on;

export const isMine = (call: Call) => call.made_by !== 'ai';

export const STATUS_LABELS: Record<Outcome, string> = { right: 'Hit', wrong: 'Missed', void: 'Unverifiable' };

/** A price prediction that has closed and hasn't been dismissed yet. */
export const isNewResult = (call: Call) => !!call.asset_id && !!call.outcome && !call.acknowledged_at;

export interface Scorecard {
  scored: number;
  right: number;
  /** Percentages 0-100; null until something has been scored. */
  hitRate: number | null;
  avgConfidence: number | null;
  /** Mean squared error of the stated probability: 0 is perfect, 0.25 is a coin flip said as 50%. */
  brier: number | null;
  buckets: { label: string; count: number; said: number; actual: number }[];
}

export function scorecard(calls: Call[]): Scorecard {
  const scored = calls.filter((c) => c.outcome === 'right' || c.outcome === 'wrong');
  const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  const hits = (list: Call[]) => mean(list.map((c) => (c.outcome === 'right' ? 100 : 0)));
  const confidence = (list: Call[]) => mean(list.map((c) => c.confidence));
  return {
    scored: scored.length,
    right: scored.filter((c) => c.outcome === 'right').length,
    hitRate: hits(scored),
    avgConfidence: confidence(scored),
    brier: mean(scored.map((c) => (c.confidence / 100 - (c.outcome === 'right' ? 1 : 0)) ** 2)),
    buckets: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90].flatMap((low) => {
      const list = scored.filter((c) => c.confidence >= low && c.confidence < low + 10);
      return list.length ? [{ label: `${low}–${low + 9}%`, count: list.length, said: confidence(list)!, actual: hits(list)! }] : [];
    }),
  };
}

/** One sentence on how well stated confidence matches results. */
export function verdict({ scored, hitRate, avgConfidence }: Scorecard, who: 'you' | 'AI' = 'you'): string {
  if (scored < 5 || hitRate === null || avgConfidence === null) {
    const more = 5 - scored;
    return `Score ${more} more ${more === 1 ? 'prediction' : 'predictions'} to see how well calibrated ${who === 'you' ? 'you are' : 'the AI is'}.`;
  }
  const gap = Math.round(avgConfidence - hitRate);
  const [subject, verb] = who === 'you' ? ['you are', 'you expect'] : ['the AI is', 'it expects'];
  if (gap > 7) return `Overconfident: ${subject} right ${gap} points less often than ${verb}.`;
  if (gap < -7) return `Underconfident: ${subject} right ${-gap} points more often than ${verb}.`;
  return `Well calibrated: ${who === 'you' ? 'your' : 'the AI’s'} confidence matches how often ${subject} right.`;
}

export interface Ripple {
  noteId: string;
  /** How this link reads on its own. */
  effect: Effect;
  /** Direction of this note when the starting cause goes up, following the whole chain. */
  net: Effect;
  children: Ripple[];
}

const combine = (a: Effect, b: Effect): Effect => (a === 'affects' || b === 'affects' ? 'affects' : a === b ? 'raises' : 'lowers');

/**
 * The chain of consequences ('effects') or causes ('causes') of a note, up to `depth` links.
 * A note never repeats within its own branch, so loops end.
 */
export function ripple(links: Link[], start: string, direction: 'effects' | 'causes', depth = 4): Ripple[] {
  const [near, far] = direction === 'effects' ? (['from_id', 'to_id'] as const) : (['to_id', 'from_id'] as const);
  const walk = (id: string, seen: Set<string>, net: Effect, left: number): Ripple[] =>
    left === 0
      ? []
      : links
          .filter((l) => l[near] === id && !seen.has(l[far]))
          .map((l) => {
            const total = combine(net, l.effect);
            return { noteId: l[far], effect: l.effect, net: total, children: walk(l[far], new Set(seen).add(l[far]), total, left - 1) };
          });
  return walk(start, new Set([start]), 'raises', depth);
}

export function filterNotes(notes: Note[], f: { q: string; kind: string; topic: string }): Note[] {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return notes.filter((n) => {
    if ((f.kind && n.kind !== f.kind) || (f.topic && n.topic !== f.topic)) return false;
    const text = `${n.title} ${n.summary} ${n.topic} ${n.source} ${n.body_text}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
