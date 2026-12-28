import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Printer, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { EntryForm } from '../components/english/EntryForm';
import { ManageTermsModal } from '../components/english/ManageTermsModal';
import { RichHtml } from '../components/english/RichHtml';
import { Modal } from '../components/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { useEnglishTaxonomy } from '../hooks/useEnglishTaxonomy';
import { getCounts, getLetters, searchAllEntries, searchEntries, type Entry, type Taxonomy } from '../lib/english';
import { DEFAULT_PARAMS, isFiltering, parseParams, toSearchParams, type ListParams, type Sort } from '../lib/englishParams';
import { cn } from '../utils/cn';

const PAGE_SIZE = { cards: 30, table: 50 };
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz', '#'];

function Pill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-full border px-4 py-2 text-sm font-medium transition-colors',
        active ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:border-primary/40'
      )}
    >
      {children}
    </button>
  );
}

function Cards({ entries, taxonomy, from }: { entries: Entry[]; taxonomy: Taxonomy; from: string }) {
  const name = (list: { id: string; name: string }[], id: string | null) => list.find((x) => x.id === id)?.name;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {entries.map((e) => (
        <li key={e.id}>
          <Link to={`/my-english/${e.id}`} state={{ from }} className="card card-hover flex h-full flex-col gap-2 p-5">
            <h2 className="break-words font-serif text-2xl font-semibold">{e.title}</h2>
            <p className="line-clamp-2 text-sm text-muted-foreground">{e.kind === 'vocabulary' ? e.meaning_text : e.context_text}</p>
            <p className="mt-auto text-xs text-muted-foreground">
              {[name(taxonomy.categories, e.category_id), name(taxonomy.subcategories, e.subcategory_id), name(taxonomy.references, e.reference_id)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function WordTable({ entries, from }: { entries: Entry[]; from: string }) {
  return (
    // No overflow wrapper: it would stop the header sticking to the page.
    <table className="english-print w-full table-fixed border-separate border-spacing-0 rounded-xl border border-border bg-card text-left [&_tbody_tr:last-child>*]:border-b-0">
      <caption className="sr-only">Words and their meanings</caption>
      <thead>
        <tr>
          <th scope="col" className="sticky top-16 z-10 w-1/3 border-b border-border bg-muted px-3 py-3 text-sm font-semibold sm:px-5">Word</th>
          <th scope="col" className="sticky top-16 z-10 border-b border-border bg-muted px-3 py-3 text-sm font-semibold sm:px-5">Meaning</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <th scope="row" className="break-words border-b border-border px-3 py-3 align-top font-serif text-base font-semibold sm:px-5 sm:text-lg">
              <Link to={`/my-english/${e.id}`} state={{ from }} className="hover:text-primary">{e.title}</Link>
            </th>
            <td className="border-b border-border px-3 py-3 align-top text-sm sm:px-5">
              <RichHtml html={e.meaning_html} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function MyEnglish() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.toString();
  const params = parseParams(searchParams);
  const from = search ? `?${search}` : '';
  const { taxonomy, loaded: taxonomyLoaded, failed: taxonomyFailed, reload: reloadTaxonomy } = useEnglishTaxonomy();

  const [query, setQuery] = useState(params.q);
  const [result, setResult] = useState<{ key: string; entries: Entry[]; total: number } | null>(null);
  const [letters, setLetters] = useState<Set<string>>(new Set());
  const [counts, setCounts] = useState<{ words: number; lessons: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0); // bumped to reload after a change
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [printRows, setPrintRows] = useState<Entry[] | null>(null);
  const [preparingPrint, setPreparingPrint] = useState(false);
  const dirty = useRef(false);

  // Any change other than the page itself goes back to the first page.
  const update = useCallback(
    (patch: Partial<ListParams>, replace = false) => {
      setSearchParams((prev) => toSearchParams({ ...parseParams(prev), page: 1, ...patch }), { replace });
    },
    [setSearchParams]
  );

  useEffect(() => setQuery(params.q), [params.q]);

  useEffect(() => {
    if (query === params.q) return;
    const timer = setTimeout(() => update({ q: query }, true), 150);
    return () => clearTimeout(timer);
  }, [query, params.q, update]);

  useEffect(() => {
    let cancelled = false;
    const p = parseParams(new URLSearchParams(search));
    const size = PAGE_SIZE[p.view];
    Promise.all([searchEntries(p, size, (p.page - 1) * size), getLetters(p)])
      .then(([found, available]) => {
        if (cancelled) return;
        // The page no longer exists, e.g. after deleting its last entry.
        if (!found.entries.length && p.page > 1) return update({}, true);
        setResult({ key: search, ...found });
        setLetters(available);
        setFailed(false);
      })
      .catch((error) => {
        console.error('Error searching My English:', error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [search, version, update]);

  useEffect(() => {
    getCounts().then(setCounts).catch((error) => console.error('Error counting entries:', error));
  }, [version]);

  // Printing swaps in every matching word, prints, then goes back to the current page.
  useEffect(() => {
    if (!printRows) return;
    const done = () => setPrintRows(null);
    window.addEventListener('afterprint', done, { once: true });
    const frame = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', done);
    };
  }, [printRows]);

  const print = async () => {
    setPreparingPrint(true);
    try {
      setPrintRows(await searchAllEntries(params));
    } catch (error) {
      console.error('Error preparing print:', error);
      toast.error('Could not load the words to print');
    } finally {
      setPreparingPrint(false);
    }
  };

  const closeAdd = () => {
    if (dirty.current && !confirm('Discard what you have typed?')) return;
    dirty.current = false;
    setAdding(false);
  };

  const noun = params.kind === 'vocabulary' ? 'word' : 'lesson';
  const subOptions = taxonomy.subcategories.filter((s) => !params.category || s.category_id === params.category);
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE[params.view])) : 1;
  const filtering = isFiltering(params);
  const stale = result?.key !== search;

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl font-bold sm:text-4xl">My English</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {counts
              ? `${counts.words} ${counts.words === 1 ? 'word' : 'words'} and ${counts.lessons} ${counts.lessons === 1 ? 'lesson' : 'lessons'} saved`
              : '\u00a0'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => setManaging(true)} disabled={!taxonomyLoaded}>Manage categories</button>
          <button type="button" className="btn-primary" onClick={() => setAdding(true)} disabled={!taxonomyLoaded}>Add {noun}</button>
        </div>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="group" aria-label="Section">
          {(['vocabulary', 'lesson'] as const).map((kind) => (
            // Categories and references are shared by both tabs, so those filters carry over.
            <Pill key={kind} active={params.kind === kind} onClick={() => update({ kind, letter: '' })}>
              {kind === 'vocabulary' ? 'Vocabulary' : 'English learning'}
            </Pill>
          ))}
        </div>
        {params.kind === 'vocabulary' && (
          <div className="flex gap-2" role="group" aria-label="View">
            <Pill active={params.view === 'cards'} onClick={() => update({ view: 'cards' })}>Cards</Pill>
            <Pill active={params.view === 'table'} onClick={() => update({ view: 'table' })}>Word and meaning</Pill>
          </div>
        )}
      </div>

      <div className="no-print space-y-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="input-primary py-3 text-base"
          placeholder={params.kind === 'vocabulary' ? 'Search words, meanings, context, references in this section' : 'Search titles, context, references in this section'}
          aria-label="Search My English"
        />
        <div className="flex flex-wrap items-center gap-2">
          <select value={params.category} onChange={(e) => update({ category: e.target.value, subcategory: '' })} className="input-primary w-auto pr-9" aria-label="Filter by category">
            <option value="">All categories</option>
            {taxonomy.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select value={params.subcategory} onChange={(e) => update({ subcategory: e.target.value })} className="input-primary w-auto pr-9" aria-label="Filter by subcategory">
            <option value="">All subcategories</option>
            {subOptions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <select value={params.reference} onChange={(e) => update({ reference: e.target.value })} className="input-primary w-auto max-w-full pr-9" aria-label="Filter by reference">
            <option value="">All references</option>
            {taxonomy.references.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
          <select value={params.sort} onChange={(e) => update({ sort: e.target.value as Sort })} className="input-primary w-auto pr-9" aria-label="Sort by">
            <option value="relevance">{params.q.trim() ? 'Best match' : 'A to Z'}</option>
            {params.q.trim() && <option value="az">A to Z</option>}
            <option value="newest">Newest</option>
            <option value="updated">Recently updated</option>
          </select>
          {filtering && (
            <button type="button" className="btn-ghost" onClick={() => { setQuery(''); update({ ...DEFAULT_PARAMS, kind: params.kind, view: params.view, sort: params.sort }); }}>
              <X className="h-4 w-4" />
              Clear filters
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by first letter">
          {['', ...LETTERS].map((letter) => {
            const active = params.letter === letter;
            return (
              <button
                key={letter || 'all'}
                type="button"
                aria-pressed={active}
                disabled={Boolean(letter) && !active && !letters.has(letter)}
                onClick={() => update({ letter })}
                className={cn(
                  'h-9 min-w-9 rounded-lg border px-2 text-sm font-semibold uppercase transition-colors',
                  active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary/40',
                  'disabled:border-transparent disabled:bg-transparent disabled:text-muted-foreground/50'
                )}
              >
                {letter || 'All'}
              </button>
            );
          })}
        </div>

        <div className="flex min-h-9 items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted-foreground">
            {result && !stale ? `${result.total} ${result.total === 1 ? 'result' : 'results'}` : failed ? '' : 'Searching…'}
          </p>
          {params.view === 'table' && Boolean(result?.total) && (
            <button type="button" className="btn-secondary" onClick={print} disabled={preparingPrint || stale}>
              <Printer className="h-4 w-4" />
              {preparingPrint ? 'Preparing…' : 'Print'}
            </button>
          )}
        </div>
      </div>

      {failed || taxonomyFailed ? (
        <div role="alert" className="card space-y-3 p-8 text-center text-sm text-muted-foreground">
          <p>Could not load My English. Check your connection and that the My English migration has been applied.</p>
          <button type="button" className="btn-secondary" onClick={() => { setVersion((v) => v + 1); reloadTaxonomy(); }}>Try again</button>
        </div>
      ) : !result ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} height={160} rounded="xl" />)}
        </div>
      ) : result.entries.length === 0 ? (
        <div className="card p-10 text-center text-sm text-muted-foreground">
          {filtering ? `No ${noun}s match your search and filters.` : `No ${noun}s yet. Add your first one.`}
        </div>
      ) : params.view === 'table' ? (
        <WordTable entries={printRows ?? result.entries} from={from} />
      ) : (
        <Cards entries={result.entries} taxonomy={taxonomy} from={from} />
      )}

      {pages > 1 && !failed && (
        <nav className="no-print flex items-center justify-center gap-3" aria-label="Pagination">
          <button type="button" className="btn-secondary" disabled={params.page <= 1} onClick={() => update({ page: params.page - 1 })}>Previous</button>
          <span className="text-sm text-muted-foreground">Page {params.page} of {pages}</span>
          <button type="button" className="btn-secondary" disabled={params.page >= pages} onClick={() => update({ page: params.page + 1 })}>Next</button>
        </nav>
      )}

      {adding && (
        <Modal isOpen onClose={closeAdd} title={`Add ${noun}`} size="lg">
          <EntryForm
            kind={params.kind}
            entry={null}
            taxonomy={taxonomy}
            onDirtyChange={(value) => { dirty.current = value; }}
            onCancel={closeAdd}
            onSaved={(_, addAnother) => {
              setVersion((v) => v + 1);
              reloadTaxonomy(); // a new reference may have been saved
              if (!addAnother) setAdding(false);
            }}
          />
        </Modal>
      )}
      {managing && (
        <ManageTermsModal
          taxonomy={taxonomy}
          onChanged={async () => {
            await reloadTaxonomy();
            setVersion((v) => v + 1);
          }}
          onClose={() => setManaging(false)}
        />
      )}
    </div>
  );
}
