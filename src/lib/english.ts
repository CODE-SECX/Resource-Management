// Data access for My English. RLS limits every query to the signed-in user.
import { supabase } from './supabase';
import { filterArgs, type Kind, type ListParams } from './englishParams';

export interface Entry {
  id: string;
  kind: Kind;
  title: string;
  meaning_html: string;
  meaning_text: string;
  context_html: string;
  context_text: string;
  reference_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  created_at: string;
  updated_at: string;
}

export type EntryInput = Omit<Entry, 'id' | 'created_at' | 'updated_at' | 'reference_id'> & { reference: string };

export interface Named { id: string; name: string }
export interface EnglishSubcategory extends Named { category_id: string }
export interface Taxonomy { categories: Named[]; subcategories: EnglishSubcategory[]; references: Named[] }

export type TaxonomyTable = 'english_categories' | 'english_subcategories' | 'english_references';

const COLUMNS =
  'id, kind, title, meaning_html, meaning_text, context_html, context_text, reference_id, category_id, subcategory_id, created_at, updated_at';

export async function getTaxonomy(): Promise<Taxonomy> {
  const [c, s, r] = await Promise.all([
    supabase.from('english_categories').select('id, name').order('name'),
    supabase.from('english_subcategories').select('id, name, category_id').order('name'),
    supabase.from('english_references').select('id, name').order('name'),
  ]);
  const error = c.error || s.error || r.error;
  if (error) throw error;
  return { categories: c.data ?? [], subcategories: s.data ?? [], references: r.data ?? [] };
}

export async function searchEntries(p: ListParams, limit: number, offset: number): Promise<{ entries: Entry[]; total: number }> {
  const { data, error } = await supabase.rpc('english_search', {
    ...filterArgs(p), p_letter: p.letter, p_sort: p.sort, p_limit: limit, p_offset: offset,
  });
  if (error) throw error;
  const rows = (data ?? []) as (Entry & { total: number })[];
  return { entries: rows, total: Number(rows[0]?.total ?? 0) };
}

/** Every matching entry, for printing. */
export async function searchAllEntries(p: ListParams): Promise<Entry[]> {
  const all: Entry[] = [];
  for (;;) {
    const { entries, total } = await searchEntries(p, 1000, all.length);
    all.push(...entries);
    if (!entries.length || all.length >= total) return all;
  }
}

export async function getLetters(p: ListParams): Promise<Set<string>> {
  const { data, error } = await supabase.rpc('english_letters', filterArgs(p));
  if (error) throw error;
  return new Set(((data ?? []) as { letter: string }[]).map((r) => r.letter));
}

export async function getCounts(): Promise<{ words: number; lessons: number }> {
  const count = async (kind: Kind) => {
    const { count: n, error } = await supabase.from('english_entries').select('id', { count: 'exact', head: true }).eq('kind', kind);
    if (error) throw error;
    return n ?? 0;
  };
  const [words, lessons] = await Promise.all([count('vocabulary'), count('lesson')]);
  return { words, lessons };
}

export async function getEntry(id: string): Promise<Entry | null> {
  const { data, error } = await supabase.from('english_entries').select(COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function findDuplicate(kind: Kind, title: string, excludeId?: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('english_find_duplicate', { p_kind: kind, p_title: title, p_exclude: excludeId ?? null });
  if (error) throw error;
  return data ?? null;
}

/** Creates the entry, or updates it when `id` is given. A new reference name is saved on the way. */
export async function saveEntry(id: string | null, { reference, ...input }: EntryInput): Promise<Entry> {
  const ref = await supabase.rpc('english_reference_id', { p_name: reference });
  if (ref.error) throw ref.error;
  const row = { ...input, reference_id: ref.data ?? null };
  const query = id ? supabase.from('english_entries').update(row).eq('id', id) : supabase.from('english_entries').insert(row);
  const { data, error } = await query.select(COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function deleteEntry(id: string): Promise<void> {
  const { error } = await supabase.from('english_entries').delete().eq('id', id);
  if (error) throw error;
}

export async function addTerm(table: TaxonomyTable, row: { name: string; category_id?: string }) {
  const { error } = await supabase.from(table).insert(row);
  if (error) throw error;
}

export async function renameTerm(table: TaxonomyTable, id: string, name: string) {
  const { error } = await supabase.from(table).update({ name }).eq('id', id);
  if (error) throw error;
}

export async function deleteTerm(table: TaxonomyTable, id: string) {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) throw error;
}

/** Postgres error codes turned into something readable. */
export function termErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { code?: string })?.code;
  if (code === '23503') return 'It is in use. Move or delete those entries first.';
  if (code === '23505') return 'That name already exists.';
  return fallback;
}
