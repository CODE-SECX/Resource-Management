import { supabase } from './supabase';

// A saved piece of code. It is only ever stored and displayed as text, never executed.
export interface Snippet {
  id: string;
  file_name: string;
  description: string;
  code: string;
  language: string;
  category_id: string | null;
  subcategory_id: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export type SnippetInput = Pick<
  Snippet,
  'file_name' | 'description' | 'code' | 'language' | 'category_id' | 'subcategory_id' | 'tags'
>;

const COLUMNS = 'id, file_name, description, code, language, category_id, subcategory_id, tags, created_at, updated_at';

export async function getSnippets(): Promise<Snippet[]> {
  const { data, error } = await supabase.from('snippets').select(COLUMNS).order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

// `user_id` defaults to auth.uid() in the database, and RLS limits every query to the owner.
export async function createSnippet(input: SnippetInput): Promise<Snippet> {
  const { data, error } = await supabase.from('snippets').insert(input).select(COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function updateSnippet(id: string, input: SnippetInput): Promise<Snippet> {
  const { data, error } = await supabase.from('snippets').update(input).eq('id', id).select(COLUMNS).single();
  if (error) throw error;
  return data;
}

export async function deleteSnippet(id: string): Promise<void> {
  const { error } = await supabase.from('snippets').delete().eq('id', id);
  if (error) throw error;
}

/** Trim, drop blanks and de-duplicate (ignoring case), keeping the first spelling. */
export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags
    .map((t) => t.trim().replace(/\s+/g, ' '))
    .filter((t) => {
      const key = t.toLowerCase();
      if (!t || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** Split a search box value into lowercase words. */
export const searchWords = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** A snippet matches when every word appears in its name, description, tags, folder names or code. */
export function matchesWords(snippet: Snippet, words: string[], folderNames: string[] = []): boolean {
  if (words.length === 0) return true;
  const haystack = [snippet.file_name, snippet.description, snippet.tags.join(' '), folderNames.join(' '), snippet.code]
    .join('\n')
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}
