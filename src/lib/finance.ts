// Data access for Finance. RLS limits every query to the signed-in user.
import { supabase } from './supabase';
import { purgeFiles } from './financeFiles';
import type { Call, CallUpdate, Indicator, Lesson, Link, Note, Outcome, Reading } from './financeCore';
import type { ReportAsset, Review } from './financeReport';

type Response<T> = PromiseLike<{ data: T | null; error: unknown }>;

async function run<T>(query: Response<T>): Promise<T> {
  const { data, error } = await query;
  if (error) throw error;
  return data as T;
}

/** Supabase returns at most 1000 rows at a time, so read in pages. */
async function all<T>(page: (from: number, to: number) => Response<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const next = await run(page(rows.length, rows.length + 999));
    rows.push(...next);
    if (next.length < 1000) return rows;
  }
}

export const getNotes = () =>
  all<Note>((a, b) => supabase.from('finance_notes').select('*').order('updated_at', { ascending: false }).order('id').range(a, b));
export const getLinks = () => all<Link>((a, b) => supabase.from('finance_links').select('id, from_id, to_id, effect').order('id').range(a, b));
export const getCalls = () => all<Call>((a, b) => supabase.from('finance_calls').select('*').order('due_date').order('id').range(a, b));

export async function getIndicators(): Promise<Indicator[]> {
  const [indicators, readings] = await Promise.all([
    all<Omit<Indicator, 'readings'>>((a, b) => supabase.from('finance_indicators').select('id, name, unit').order('name').range(a, b)),
    all<Reading & { indicator_id: string }>((a, b) =>
      supabase.from('finance_readings').select('indicator_id, as_of, value').order('as_of').order('indicator_id').range(a, b)
    ),
  ]);
  return indicators.map((i) => ({ ...i, readings: readings.filter((r) => r.indicator_id === i.id) }));
}

export type NoteInput = Omit<Note, 'id' | 'created_at' | 'updated_at'>;

export function saveNote(id: string | null, input: NoteInput): Promise<Note> {
  const table = supabase.from('finance_notes');
  return run<Note>((id ? table.update(input).eq('id', id) : table.insert(input)).select('*').single());
}

export async function deleteNote(id: string) {
  await purgeFiles({ noteId: id });
  return run(supabase.from('finance_notes').delete().eq('id', id));
}
export const getLessons = () =>
  all<Lesson>((a, b) => supabase.from('finance_lessons').select('*').order('updated_at', { ascending: false }).order('id').range(a, b));
export const getLesson = (id: string) => run<Lesson | null>(supabase.from('finance_lessons').select('*').eq('id', id).maybeSingle());

export type LessonInput = Omit<Lesson, 'id' | 'created_at' | 'updated_at'>;

export function saveLesson(id: string | null, input: LessonInput): Promise<Lesson> {
  const table = supabase.from('finance_lessons');
  return run<Lesson>((id ? table.update(input).eq('id', id) : table.insert(input)).select('*').single());
}

export async function deleteLesson(id: string) {
  await purgeFiles({ lessonId: id });
  return run(supabase.from('finance_lessons').delete().eq('id', id));
}

export const addLink = (link: Omit<Link, 'id'>) => run(supabase.from('finance_links').insert(link));
export const deleteLink = (id: string) => run(supabase.from('finance_links').delete().eq('id', id));

export type CallInput = Pick<Call, 'statement' | 'reasoning' | 'confidence' | 'due_date' | 'note_id'>;

/** A prediction you score yourself. Price predictions are saved by the server (createPrediction). */
export const addCall = (input: CallInput) => run(supabase.from('finance_calls').insert(input));
const insertedId = (table: string, row: Record<string, unknown>) =>
  run<{ id: string }>(supabase.from(table).insert(row).select('id').single()).then((r) => r.id);
export const createCall = (input: CallInput) => insertedId('finance_calls', input);
export const createIndicator = (name: string, unit: string) => insertedId('finance_indicators', { name, unit });
export const createLink = (link: Omit<Link, 'id'>) => insertedId('finance_links', link);
export const addCallUpdate = (call_id: string, body: string) => run(supabase.from('finance_call_updates').insert({ call_id, body }));

/** Empty if the predictions migration hasn't been applied, so the rest of Finance still loads. */
export async function getCallUpdates(): Promise<CallUpdate[]> {
  const { data, error } = await supabase.from('finance_call_updates').select('id, call_id, body, created_at').order('created_at').limit(1000);
  if (error) console.warn('Prediction updates not loaded', error);
  return (data ?? []) as CallUpdate[];
}

export const resolveCall = (id: string, outcome: Outcome | null, lesson: string) =>
  run(supabase.from('finance_calls').update({ outcome, lesson }).eq('id', id));
export async function ackPrediction(id: string) {
  const { error } = await supabase.rpc('finance_ack_prediction', { p_id: id });
  if (error) throw error;
}
/** What the report and the lessons are built from. `reviews` is null until their migration is applied. */
export async function getReportData() {
  const [calls, assets, reviews, updates] = await Promise.all([
    getCalls(),
    supabase.from('finance_assets').select('id, kind, symbol, name').limit(1000),
    supabase.from('finance_reviews').select('*').limit(1000),
    getCallUpdates(),
  ]);
  if (reviews.error) console.warn('Reviews not loaded', reviews.error);
  if (assets.error) console.warn('Assets not loaded', assets.error);
  return {
    calls,
    updates,
    assets: (assets.data ?? []) as ReportAsset[],
    reviews: reviews.error ? null : (reviews.data as Review[]),
  };
}
export type ReportData = Awaited<ReturnType<typeof getReportData>>;

export const deleteCall = (id: string) => run(supabase.from('finance_calls').delete().eq('id', id));

export const addIndicator = (name: string, unit: string) => run(supabase.from('finance_indicators').insert({ name, unit }));
export const deleteIndicator = (id: string) => run(supabase.from('finance_indicators').delete().eq('id', id));
/** A second reading on the same date replaces the first. */
export const saveReading = (indicator_id: string, reading: Reading) =>
  run(supabase.from('finance_readings').upsert({ indicator_id, ...reading }, { onConflict: 'indicator_id,as_of' }));
export const deleteReading = (indicatorId: string, asOf: string) =>
  run(supabase.from('finance_readings').delete().eq('indicator_id', indicatorId).eq('as_of', asOf));

export const isDuplicate = (error: unknown) => (error as { code?: string })?.code === '23505';
