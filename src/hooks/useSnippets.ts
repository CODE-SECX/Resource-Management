import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { getSubcategories, getTags, supabase, type Category, type Subcategory, type Tag } from '../lib/supabase';
import { createSnippet, deleteSnippet, getSnippets, updateSnippet, type Snippet, type SnippetInput } from '../lib/snippets';

// Loads the snippets together with the taxonomy they point at, and wraps create / edit / delete.
export function useSnippets() {
  const { user } = useAuth();
  const userId = user?.id;
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [tagOptions, setTagOptions] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const [items, cats, subs, tags] = await Promise.all([
          getSnippets(),
          supabase.from('categories').select('*').eq('user_id', userId).order('name'),
          getSubcategories(userId),
          // Tag suggestions are a nicety: never fail the page over them.
          getTags(userId).catch(() => [] as Tag[]),
        ]);
        if (cats.error) throw cats.error;
        if (cancelled) return;
        setSnippets(items);
        setCategories(cats.data || []);
        setSubcategories(subs);
        setTagOptions(tags);
      } catch (error) {
        console.error('Error loading snippets:', error);
        if (!cancelled) setLoadFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const subcategoryById = useMemo(() => new Map(subcategories.map((s) => [s.id, s])), [subcategories]);

  /** Creates the snippet, or updates it when `id` is given. Throws on failure so a form can stay open. */
  const save = useCallback(async (id: string | null, input: SnippetInput) => {
    try {
      if (id) {
        const updated = await updateSnippet(id, input);
        setSnippets((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        return updated;
      }
      const created = await createSnippet(input);
      setSnippets((prev) => [created, ...prev]);
      return created;
    } catch (error) {
      console.error('Error saving snippet:', error);
      toast.error('Failed to save snippet');
      throw error;
    }
  }, []);

  const remove = useCallback(async (snippet: Snippet) => {
    if (!confirm(`Delete “${snippet.file_name}”? This cannot be undone.`)) return false;
    try {
      await deleteSnippet(snippet.id);
      setSnippets((prev) => prev.filter((s) => s.id !== snippet.id));
      toast.success('Snippet deleted');
      return true;
    } catch (error) {
      console.error('Error deleting snippet:', error);
      toast.error('Failed to delete snippet');
      return false;
    }
  }, []);

  return { snippets, categories, subcategories, tagOptions, categoryById, subcategoryById, loading, loadFailed, save, remove };
}
