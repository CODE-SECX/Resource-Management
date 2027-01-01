import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../contexts/AuthContext';
import { getSnippetCategories, type SnippetCategory, type SnippetSubcategory } from '../lib/snippetCategories';
import { createShare, getShares, removeShare } from '../lib/snippetSharing';
import { createSnippet, deleteSnippet, getSnippets, updateSnippet, type Snippet, type SnippetInput } from '../lib/snippets';

// Loads the snippets with the Code page's categories and public links, and wraps the changes to them.
export function useSnippets() {
  const { user } = useAuth();
  const userId = user?.id;
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [categories, setCategories] = useState<SnippetCategory[]>([]);
  const [subcategories, setSubcategories] = useState<SnippetSubcategory[]>([]);
  const [shares, setShares] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const [items, folders, links] = await Promise.all([
          getSnippets(),
          getSnippetCategories(),
          // Sharing is extra: never fail the page over it.
          getShares().catch(() => new Map<string, string>()),
        ]);
        if (cancelled) return;
        setSnippets(items);
        setCategories(folders.categories);
        setSubcategories(folders.subcategories);
        setShares(links);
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

  // Deleting a folder also unfiles its snippets in the database, so both are read again.
  const reload = useCallback(async () => {
    const [items, folders] = await Promise.all([getSnippets(), getSnippetCategories()]);
    setSnippets(items);
    setCategories(folders.categories);
    setSubcategories(folders.subcategories);
  }, []);

  const share = useCallback(async (id: string) => {
    const token = await createShare(id);
    setShares((prev) => new Map(prev).set(id, token));
  }, []);

  const unshare = useCallback(async (id: string) => {
    await removeShare(id);
    setShares((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, []);

  /** Tags already used on files, most used first. */
  const tagOptions = useMemo(() => {
    const used = new Map<string, number>();
    snippets.forEach((s) => s.tags.forEach((t) => used.set(t, (used.get(t) ?? 0) + 1)));
    return [...used.keys()].sort((a, b) => used.get(b)! - used.get(a)! || a.localeCompare(b));
  }, [snippets]);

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

  return { snippets, categories, subcategories, tagOptions, categoryById, subcategoryById, loading, loadFailed, save, remove, reload, shares, share, unshare };
}
