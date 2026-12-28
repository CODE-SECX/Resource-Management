import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { EntryForm } from '../components/english/EntryForm';
import { RichHtml } from '../components/english/RichHtml';
import { Skeleton } from '../components/ui/Skeleton';
import { useEnglishTaxonomy } from '../hooks/useEnglishTaxonomy';
import { deleteEntry, getEntry, type Entry } from '../lib/english';

function Detail({ id }: { id: string }) {
  const navigate = useNavigate();
  const from: string = useLocation().state?.from ?? '';
  const { taxonomy, loaded, failed: taxonomyFailed, reload } = useEnglishTaxonomy();
  // undefined: loading. null: not found.
  const [entry, setEntry] = useState<Entry | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const dirty = useRef(false);

  useEffect(() => {
    getEntry(id)
      .then(setEntry)
      .catch((error) => {
        console.error('Error loading entry:', error);
        setFailed(true);
      });
  }, [id]);

  const list = from || (entry?.kind === 'lesson' ? '?tab=learning' : '');
  const back = (
    <Link to={`/my-english${list}`} className="btn-ghost -ml-3">
      <ArrowLeft className="h-4 w-4" />
      My English
    </Link>
  );

  if (failed || taxonomyFailed || entry === null) {
    return (
      <div className="mx-auto max-w-reading space-y-4">
        {back}
        <div role="alert" className="card p-8 text-center text-sm text-muted-foreground">
          {entry === null ? 'This entry does not exist. It may have been deleted.' : 'Could not load this entry. Check your connection and reload.'}
        </div>
      </div>
    );
  }
  if (!entry || !loaded) {
    return (
      <div className="mx-auto max-w-reading" role="status" aria-label="Loading">
        <Skeleton height={280} rounded="xl" />
      </div>
    );
  }

  const remove = async () => {
    if (!confirm(`Delete “${entry.title}”? This cannot be undone.`)) return;
    try {
      await deleteEntry(entry.id);
      toast.success('Deleted');
      navigate(`/my-english${list}`, { replace: true });
    } catch (error) {
      console.error('Error deleting entry:', error);
      toast.error('Failed to delete');
    }
  };

  const name = (items: { id: string; name: string }[], itemId: string | null) => items.find((x) => x.id === itemId)?.name;
  const facts = [
    ['Category', name(taxonomy.categories, entry.category_id)],
    ['Subcategory', name(taxonomy.subcategories, entry.subcategory_id)],
    ['Reference', name(taxonomy.references, entry.reference_id)],
  ].filter(([, value]) => value);

  return (
    <div className="mx-auto max-w-reading space-y-4">
      {back}
      {editing ? (
        <div className="card p-5 sm:p-6">
          <EntryForm
            kind={entry.kind}
            entry={entry}
            taxonomy={taxonomy}
            onDirtyChange={(value) => { dirty.current = value; }}
            onCancel={() => {
              if (dirty.current && !confirm('Discard your changes?')) return;
              dirty.current = false;
              setEditing(false);
            }}
            onSaved={(saved) => {
              reload();
              setEntry(saved);
              setEditing(false);
            }}
          />
        </div>
      ) : (
        <article className="card space-y-6 p-5 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 break-words font-serif text-3xl font-bold">{entry.title}</h1>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" />
                Edit
              </button>
              <button type="button" className="btn-ghost hover:text-destructive" onClick={remove}>
                <Trash2 className="h-4 w-4" />
                Delete
              </button>
            </div>
          </div>
          {([['Meaning', entry.meaning_html], ['Context', entry.context_html]] as const)
            .filter(([, html]) => html)
            .map(([label, html]) => (
              <section key={label} className="space-y-1">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</h2>
                <RichHtml html={html} />
              </section>
            ))}
          {facts.length > 0 && (
            <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t border-border pt-4 text-sm">
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
        </article>
      )}
    </div>
  );
}

// Keyed by id, so following a link to another entry starts afresh.
export default function MyEnglishEntry() {
  const { id = '' } = useParams();
  return <Detail key={id} id={id} />;
}
