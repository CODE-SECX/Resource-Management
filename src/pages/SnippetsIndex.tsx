import { useMemo, useState } from 'react';
import { ChevronRight, Code2, FileCode, Folder, FolderCog, FolderOpen, Plus, Search } from 'lucide-react';
import { ManageCodeCategories } from '../components/ManageCodeCategories';
import { ShareSnippetModal } from '../components/ShareSnippetModal';
import { SnippetFormModal } from '../components/SnippetFormModal';
import { SnippetView } from '../components/SnippetView';
import { SectionTabs } from '../components/SectionTabs';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';
import { useSnippets } from '../hooks/useSnippets';
import { matchesWords, searchWords, type Snippet } from '../lib/snippets';
import { cn } from '../utils/cn';

const UNSORTED = 'unsorted';

interface FolderNode {
  key: string;
  name: string;
  color?: string | null;
  /** Snippets that sit directly in this folder. */
  files: Snippet[];
  children: FolderNode[];
}

const count = (f: FolderNode): number => f.files.length + f.children.reduce((n, c) => n + count(c), 0);

// The same snippets as the list, laid out like a file explorer: category > sub-category > file.
export function SnippetsIndex() {
  const { snippets, categories, subcategories, tagOptions, categoryById, subcategoryById, loading, loadFailed, save, remove, reload, shares, share, unshare } = useSnippets();
  const [sharing, setSharing] = useState<Snippet | null>(null);
  const [managing, setManaging] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Snippet | 'new' | null>(null);

  const words = useMemo(() => searchWords(query), [query]);
  const searching = words.length > 0;

  const tree = useMemo(() => {
    const shown = snippets.filter((s) => {
      const folders = [categoryById.get(s.category_id ?? '')?.name, subcategoryById.get(s.subcategory_id ?? '')?.name];
      return matchesWords(s, words, folders.filter((n): n is string => Boolean(n)));
    });
    const byName = (a: { file_name: string }, b: { file_name: string }) => a.file_name.localeCompare(b.file_name);

    const folders: FolderNode[] = [];
    for (const cat of categories) {
      // A sub-category's own category wins if the snippet's category was left blank.
      const inCat = shown.filter((s) => (s.category_id ?? subcategoryById.get(s.subcategory_id ?? '')?.category_id) === cat.id);
      if (inCat.length === 0) continue;
      const subNodes = subcategories
        .filter((sub) => sub.category_id === cat.id)
        .map((sub) => ({
          key: `sub:${sub.id}`,
          name: sub.name,
          color: cat.color,
          files: inCat.filter((s) => s.subcategory_id === sub.id).sort(byName),
          children: [],
        }))
        .filter((n) => n.files.length > 0);
      folders.push({
        key: `cat:${cat.id}`,
        name: cat.name,
        color: cat.color,
        files: inCat.filter((s) => !s.subcategory_id || !subcategoryById.has(s.subcategory_id)).sort(byName),
        children: subNodes,
      });
    }
    const placed = new Set(folders.flatMap((f) => [...f.files, ...f.children.flatMap((c) => c.files)]).map((s) => s.id));
    const loose = shown.filter((s) => !placed.has(s.id)).sort(byName);
    if (loose.length > 0) folders.push({ key: UNSORTED, name: 'Uncategorized', files: loose, children: [] });
    return folders;
  }, [snippets, categories, subcategories, categoryById, subcategoryById, words]);

  // The tree's order, so a stale or missing selection falls back to the first file on screen.
  const order = useMemo(() => tree.flatMap((f) => [...f.files, ...f.children.flatMap((c) => c.files)]), [tree]);
  const selected = order.find((s) => s.id === selectedId) ?? order[0];

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const fileRow = (s: Snippet, depth: number) => (
    <li key={s.id}>
      <button
        onClick={() => setSelectedId(s.id)}
        aria-current={selected?.id === s.id}
        className={cn(
          'flex w-full items-center gap-2 rounded-md py-1.5 pr-2 text-left text-sm transition-colors',
          depth === 1 ? 'pl-7' : depth === 2 ? 'pl-12' : 'pl-3',
          selected?.id === s.id ? 'bg-primary/10 font-medium text-primary' : 'text-foreground hover:bg-accent'
        )}
      >
        <FileCode className="h-4 w-4 shrink-0 opacity-70" />
        <span className="truncate font-mono text-[13px]">{s.file_name}</span>
      </button>
    </li>
  );

  const folderRow = (f: FolderNode, depth: number) => {
    const open = searching || !collapsed.has(f.key);
    const Icon = open ? FolderOpen : Folder;
    return (
      <li key={f.key}>
        <button
          onClick={() => toggle(f.key)}
          aria-expanded={open}
          className={cn(
            'flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent',
            depth === 0 ? 'pl-1.5' : 'pl-6'
          )}
        >
          <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
          <Icon className="h-4 w-4 shrink-0" style={f.color ? { color: f.color } : undefined} />
          <span className="truncate">{f.name}</span>
          <span className="ml-auto text-xs font-normal text-muted-foreground">{count(f)}</span>
        </button>
        {open && (
          <ul>
            {f.children.map((c) => folderRow(c, depth + 1))}
            {f.files.map((s) => fileRow(s, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Code"
        subtitle="Browse your snippets folder by folder. Stored for reference only, never run"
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

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          <Skeleton height={320} rounded="xl" />
          <Skeleton height={320} rounded="xl" />
        </div>
      ) : loadFailed ? (
        <div className="card p-8 text-center text-sm text-muted-foreground">
          Could not load your snippets. Check your connection and that the snippet migrations have been applied, then reload.
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[20rem_1fr]">
          <aside className="card p-2 lg:sticky lg:top-4">
            <div className="relative p-1">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search…"
                aria-label="Search snippets"
                className="input-primary pl-9"
              />
            </div>
            {tree.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                {snippets.length === 0 ? 'No snippets yet.' : 'Nothing matches your search.'}
              </p>
            ) : (
              <ul className="max-h-[60vh] overflow-y-auto px-1 pb-1 pt-1" aria-label="Snippet folders">
                {tree.map((f) => folderRow(f, 0))}
              </ul>
            )}
          </aside>

          <section className="min-w-0">
            {selected ? (
              <SnippetView
                key={selected.id}
                snippet={selected}
                category={categoryById.get(selected.category_id ?? '') ?? categoryById.get(subcategoryById.get(selected.subcategory_id ?? '')?.category_id ?? '')}
                subcategory={subcategoryById.get(selected.subcategory_id ?? '')}
                shared={shares.has(selected.id)}
                onShare={() => setSharing(selected)}
                onEdit={() => setEditing(selected)}
                onDelete={() => remove(selected)}
              />
            ) : (
              <div className="card p-10 text-center">
                <Code2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  {snippets.length === 0 ? 'Add your first snippet to see it here.' : 'Pick another search to see a snippet.'}
                </p>
              </div>
            )}
          </section>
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
          onSave={async (input) => {
            const saved = await save(editing === 'new' ? null : editing.id, input);
            setSelectedId(saved.id);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
