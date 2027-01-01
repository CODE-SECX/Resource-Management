import { supabase } from './supabase';

// Public links to single code files. See the snippet_shares table and get_shared_snippet().
export interface SharedSnippet {
  file_name: string;
  description: string;
  code: string;
  language: string;
  updated_at: string;
}

export const shareUrl = (token: string) => `${window.location.origin}/share/code/${token}`;

/** The owner's links, as snippet id → token. */
export async function getShares(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from('snippet_shares').select('snippet_id, token');
  if (error) throw error;
  return new Map((data || []).map((s) => [s.snippet_id, s.token]));
}

export async function createShare(snippetId: string): Promise<string> {
  const { data, error } = await supabase.from('snippet_shares').insert({ snippet_id: snippetId }).select('token').single();
  if (!error) return data.token;
  // Already shared (for example from another tab): hand back that link.
  if (error.code !== '23505') throw error;
  const existing = await supabase.from('snippet_shares').select('token').eq('snippet_id', snippetId).single();
  if (existing.error) throw existing.error;
  return existing.data.token;
}

export async function removeShare(snippetId: string): Promise<void> {
  const { error } = await supabase.from('snippet_shares').delete().eq('snippet_id', snippetId);
  if (error) throw error;
}

/** For visitors: null when the link doesn't exist or was switched off. */
export async function getSharedSnippet(token: string): Promise<SharedSnippet | null> {
  const { data, error } = await supabase.rpc('get_shared_snippet', { p_token: token });
  if (error) throw error;
  return (data as SharedSnippet[] | null)?.[0] ?? null;
}
