import { useMemo, useState } from 'react';
import { Code2, FolderCog, Plus, Search, X } from 'lucide-react';
import { ManageCodeCategories } from '../components/ManageCodeCategories';
import { ShareSnippetModal } from '../components/ShareSnippetModal';
import { SnippetFormModal } from '../components/SnippetFormModal';
import { SnippetView } from '../components/SnippetView';
import { SectionTabs } from '../components/SectionTabs';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { useSnippets } from '../hooks/useSnippets';
import { languageLabel } from '../lib/languages';
import { matchesWords, searchWords, type Snippet } from '../lib/snippets';

export function Snippets() {
  const { snippets, categories, subcategories, tagOptions, categoryById, subcategoryById, loading, loadFailed, save, remove, reload, shares, share, unshare } = useSnippets();
  const [sharing, setSharing] = useState<Snippet | null>(null);
  const [managing, setManaging] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  // null: form closed. 'new': adding one. A snippet: editing it.
  const [editing, setEditing] = useState<Snippet | 'new' | null>(null);

  const languages = useMemo(() => [...new Set(snippets.map((s) => s.language))].sort(), [snippets]);
  const tags = useMemo(() => [...new Set(snippets.flatMap((s) => s.tags))].sort((a, b) => a.localeCompare(b)), [snippets]);

  const words = useMemo(() => searchWords(query), [query]);
  // A category deleted in the manage window stops filtering.
  const activeCategory = categoryById.has(categoryFilter) ? categoryFilter : '';
  const visible = useMemo(
    () =>
      snippets.filter((s) => {
        if (activeCategory && s.category_id !== activeCategory) return false;
        if (languageFilter && s.language !== languageFilter) return false;
        if (tagFilter && !s.tags.includes(tagFilter)) return false;
        const folders = [categoryById.get(s.category_id ?? '')?.name, subcategoryById.get(s.subcategory_id ?? '')?.name];
        return matchesWords(s, words, folders.filter((n): n is string => Boolean(n)));
      }),
    [snippets, words, activeCategory, languageFilter, tagFilter, categoryById, subcategoryById]
  );

  const filtering = Boolean(query.trim() || activeCategory || languageFilter || tagFilter);
  const clearFilters = () => {
    setQuery('');
    setCategoryFilter('');
    setLanguageFilter('');
    setTagFilter('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Code"
        subtitle="Keep code you want to reuse, formatted and colored like your editor. Stored for reference only, never run"
        className="mb-0"
        actions={
          <>
            <button onClick={() => setManaging(true)} className="btn-secondary" disabled={loading || loadFailed}>
              <FolderCog className="h-4 w-4" />
              Manage categories
            </button>
            <button onClick={() => setEditing('new')} className="btn-primary" disabled={loading || loadFailed}>
              <Plus className="h-4 w-4" />
              Add snippet
            </button>
          </>
        }
      />

      <SectionTabs section="snippets" />

      <div className="space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search file names, descriptions, tags and code…"
            aria-label="Search snippets"
            className="input-primary py-3 pl-10"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={activeCategory} onChange={(e) => setCategoryFilter(e.target.value)} className="input-primary w-auto" aria-label="Filter by category">
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select value={languageFilter} onChange={(e) => setLanguageFilter(e.target.value)} className="input-primary w-auto" aria-label="Filter by language">
            <option value="">All languages</option>
            {languages.map((l) => (
              <option key={l} value={l}>{languageLabel(l)}</option>
            ))}
          </select>
          <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="input-primary w-auto" aria-label="Filter by tag">
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          {filtering && (
            <button onClick={clearFilters} className="btn-ghost">
              <X className="h-4 w-4" />
              Clear
            </button>
          )}
          {!loading && !loadFailed && (
            <span className="ml-auto text-xs text-muted-foreground">
              {visible.length} of {snippets.length} {snippets.length === 1 ? 'snippet' : 'snippets'}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} height={220} rounded="xl" />
          ))}
        </div>
      ) : loadFailed ? (
        <div className="card p-8 text-center text-sm text-muted-foreground">
          Could not load your snippets. Check your connection and that the snippet migrations have been applied, then reload.
        </div>
      ) : visible.length === 0 ? (
        <div className="card p-10 text-center">
          <Code2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {snippets.length === 0 ? 'No snippets yet. Add your first one.' : 'No snippets match your search and filters.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((s) => (
            <SnippetView
              key={s.id}
              snippet={s}
              category={categoryById.get(s.category_id ?? '')}
              subcategory={subcategoryById.get(s.subcategory_id ?? '')}
              collapseAfter={18}
              shared={shares.has(s.id)}
              onShare={() => setSharing(s)}
              onEdit={() => setEditing(s)}
              onDelete={() => remove(s)}
            />
          ))}
        </div>
      )}

      {managing && (
        <ManageCodeCategories categories={categories} subcategories={subcategories} onChanged={reload} onClose={() => setManaging(false)} />
      )}

      {sharing && (
        <ShareSnippetModal
          snippet={sharing}
          token={shares.get(sharing.id)}
          onShare={() => share(sharing.id)}
          onUnshare={() => unshare(sharing.id)}
          onClose={() => setSharing(null)}
        />
      )}

      {editing && (
        <SnippetFormModal
          snippet={editing === 'new' ? null : editing}
          categories={categories}
          subcategories={subcategories}
          tagOptions={tagOptions}
          onSave={(input) => save(editing === 'new' ? null : editing.id, input)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
