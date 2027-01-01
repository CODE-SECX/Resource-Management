import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Pencil, Trash2, Waves, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { RichHtml } from '../components/english/RichHtml';
import { CallForm } from '../components/finance/CallForm';
import { Attachments } from '../components/finance/Attachments';
import { NoteForm } from '../components/finance/NoteForm';
import { Modal } from '../components/Modal';
import { Skeleton } from '../components/ui/Skeleton';
import { useLoad } from '../hooks/useLoad';
import { addLink, deleteLink, deleteNote, getCalls, getLinks, getNotes, isDuplicate } from '../lib/finance';
import { formatDate, ripple, TEMPLATES, type Effect, type Link as CauseLink, type Note, type Ripple, STATUS_LABELS } from '../lib/financeCore';
import { cn } from '../utils/cn';

const load = async () => {
  const [notes, links, calls] = await Promise.all([getNotes(), getLinks(), getCalls()]);
  return { notes, links, calls };
};

function Direction({ effect }: { effect: Effect }) {
  const Icon = effect === 'raises' ? ArrowUp : effect === 'lowers' ? ArrowDown : Waves;
  return <Icon className={cn('h-4 w-4', effect === 'affects' ? 'text-muted-foreground' : 'text-primary')} aria-hidden="true" />;
}

const WORDS: Record<'effects' | 'causes', Record<Effect, string>> = {
  effects: { raises: 'goes up', lowers: 'goes down', affects: 'is affected' },
  causes: { raises: 'pushes it up', lowers: 'pushes it down', affects: 'affects it' },
};

function Tree({ items, notes, direction, links, parent, onRemove }: {
  items: Ripple[];
  notes: Note[];
  direction: 'effects' | 'causes';
  links: CauseLink[];
  parent: string;
  /** Only direct links can be removed from this page. */
  onRemove?: (linkId: string) => void;
}) {
  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const link = links.find((l) => (direction === 'effects' ? l.from_id === parent && l.to_id === item.noteId : l.to_id === parent && l.from_id === item.noteId));
        const title = notes.find((n) => n.id === item.noteId)?.title ?? 'Unknown note';
        // Downstream, show what happens to each note when the starting one goes up.
        const effect = direction === 'effects' ? item.net : item.effect;
        return (
          <li key={item.noteId}>
            <div className="flex items-center gap-2 text-sm">
              <Direction effect={effect} />
              <Link to={`/finance/${item.noteId}`} className="min-w-0 break-words font-medium hover:text-primary">{title}</Link>
              <span className="shrink-0 text-xs text-muted-foreground">{WORDS[direction][effect]}</span>
              {onRemove && link && (
                <button type="button" className="btn-ghost ml-auto px-2 py-1" aria-label={`Remove link with ${title}`} title="Remove link" onClick={() => onRemove(link.id)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {item.children.length > 0 && (
              <div className="ml-2 mt-2 border-l border-border pl-4">
                <Tree items={item.children} notes={notes} direction={direction} links={links} parent={item.noteId} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Connections({ note, notes, links, onChanged }: { note: Note; notes: Note[]; links: CauseLink[]; onChanged: () => void }) {
  const [side, setSide] = useState<'effects' | 'causes'>('effects');
  const [effect, setEffect] = useState<Effect>('raises');
  const [other, setOther] = useState('');
  const effects = ripple(links, note.id, 'effects');
  const causes = ripple(links, note.id, 'causes', 2);
  const linked = new Set(links.flatMap((l) => (l.from_id === note.id ? [l.to_id] : side === 'causes' && l.to_id === note.id ? [l.from_id] : [])));
  const options = notes.filter((n) => n.id !== note.id && !linked.has(n.id));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!other) return;
    try {
      const [from_id, to_id] = side === 'effects' ? [note.id, other] : [other, note.id];
      await addLink({ from_id, to_id, effect });
      setOther('');
      onChanged();
    } catch (error) {
      console.error('Error linking notes:', error);
      toast.error(isDuplicate(error) ? 'Those two are already linked' : 'Failed to link the notes');
    }
  };

  const remove = async (id: string) => {
    try {
      await deleteLink(id);
      onChanged();
    } catch (error) {
      console.error('Error removing link:', error);
      toast.error('Failed to remove the link');
    }
  };

  return (
    <section className="card space-y-5 p-5 sm:p-6">
      <h2 className="text-lg">Cause and effect</h2>
      {causes.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">What drives it</h3>
          <Tree items={causes} notes={notes} direction="causes" links={links} parent={note.id} onRemove={remove} />
        </div>
      )}
      {effects.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ripple: when this goes up or happens</h3>
          <Tree items={effects} notes={notes} direction="effects" links={links} parent={note.id} onRemove={remove} />
        </div>
      )}
      {!causes.length && !effects.length && <p className="text-sm text-muted-foreground">Nothing linked yet. Connect another note to start a chain.</p>}

      {notes.length > 1 ? (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <select value={side} onChange={(e) => { setSide(e.target.value as 'effects' | 'causes'); setOther(''); }} className="input-primary w-auto pr-9" aria-label="Which side is this note on">
            <option value="effects">This</option>
            <option value="causes">Another note</option>
          </select>
          <select value={effect} onChange={(e) => setEffect(e.target.value as Effect)} className="input-primary w-auto pr-9" aria-label="Effect">
            <option value="raises">pushes up</option>
            <option value="lowers">pushes down</option>
            <option value="affects">affects</option>
          </select>
          <select value={other} onChange={(e) => setOther(e.target.value)} className="input-primary w-auto min-w-0 max-w-full flex-1 pr-9" aria-label="Other note">
            <option value="">{side === 'effects' ? 'Choose a note' : 'Choose the cause'}</option>
            {options.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
          </select>
          {side === 'causes' && <span className="text-sm text-muted-foreground">this one</span>}
          <button type="submit" className="btn-secondary" disabled={!other}>Link</button>
        </form>
      ) : (
        <p className="border-t border-border pt-4 text-sm text-muted-foreground">Add a second note to link them.</p>
      )}
    </section>
  );
}

function Detail({ id }: { id: string }) {
  const navigate = useNavigate();
  const { data, failed, reload } = useLoad(load);
  const [editing, setEditing] = useState(false);
  const [calling, setCalling] = useState(false);
  const dirty = useRef(false);

  const back = (
    <Link to="/finance" className="btn-ghost -ml-3">
      <ArrowLeft className="h-4 w-4" />
      Finance
    </Link>
  );
  const note = data?.notes.find((n) => n.id === id);

  if (!data || !note) {
    return (
      <div className="mx-auto max-w-reading space-y-4">
        {back}
        {!data && !failed ? (
          <div role="status" aria-label="Loading"><Skeleton height={280} rounded="xl" /></div>
        ) : (
          <div role="alert" className="card p-8 text-center text-sm text-muted-foreground">
            {data ? 'This note does not exist. It may have been deleted.' : 'Could not load this note. Check your connection and reload.'}
          </div>
        )}
      </div>
    );
  }

  const template = TEMPLATES[note.kind];
  const calls = data.calls.filter((c) => c.note_id === note.id);

  const remove = async () => {
    if (!confirm(`Delete “${note.title}”, its links and its files? This cannot be undone.`)) return;
    try {
      await deleteNote(note.id);
      toast.success('Deleted');
      navigate('/finance', { replace: true });
    } catch (error) {
      console.error('Error deleting note:', error);
      toast.error('Failed to delete');
    }
  };

  if (editing) {
    return (
      <div className="mx-auto max-w-reading space-y-4">
        {back}
        <div className="card p-5 sm:p-6">
          <NoteForm
            note={note}
            topics={data.notes.map((n) => n.topic).filter(Boolean)}
            onDirtyChange={(v) => { dirty.current = v; }}
            onCancel={() => {
              if (dirty.current && !confirm('Discard your changes?')) return;
              dirty.current = false;
              setEditing(false);
            }}
            onSaved={() => { reload(); setEditing(false); }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-reading space-y-4">
      {back}
      <article className="card space-y-6 p-5 sm:p-8">
        <header className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              {[template.label, note.topic, note.happened_on && formatDate(note.happened_on)].filter(Boolean).join(' · ')}
            </p>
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
          <h1 className="break-words font-serif text-3xl font-bold">{note.title}</h1>
          {note.summary && <p className="font-serif text-xl text-muted-foreground">{note.summary}</p>}
        </header>
        {template.sections.filter((s) => note.sections[s.key]).map((s) => (
          <section key={s.key} className="space-y-1">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.label}</h2>
            <RichHtml full html={note.sections[s.key]} />
          </section>
        ))}
        {note.source && (
          <p className="break-words border-t border-border pt-4 text-sm text-muted-foreground">
            Source:{' '}
            {/^https?:\/\/\S+$/i.test(note.source) ? (
              <a href={note.source} target="_blank" rel="noopener noreferrer" className="text-primary underline">{note.source}</a>
            ) : note.source}
          </p>
        )}
      </article>

      <Attachments owner={{ noteId: note.id }} />

      <Connections note={note} notes={data.notes} links={data.links} onChanged={reload} />

      <section className="card space-y-3 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg">Predictions on this</h2>
          <button type="button" className="btn-secondary" onClick={() => setCalling(true)}>New prediction</button>
        </div>
        {calls.length === 0 ? (
          <p className="text-sm text-muted-foreground">Understanding is tested by predicting. What do you expect?</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {calls.map((c) => (
              <li key={c.id}>
                <Link to="/finance?tab=calls" className="hover:text-primary">{c.statement}</Link>
                <span className="text-muted-foreground"> · {c.made_by === 'ai' ? 'AI ' : ''}{c.confidence}% · {c.outcome ? STATUS_LABELS[c.outcome] : `deadline ${formatDate(c.due_date)}`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {calling && (
        <Modal isOpen onClose={() => setCalling(false)} title="New prediction" size="lg">
          <CallForm noteId={note.id} notes={data.notes} onCancel={() => setCalling(false)} onSaved={() => { setCalling(false); reload(); }} />
        </Modal>
      )}
    </div>
  );
}

// Keyed by id, so following a link to another note starts afresh.
export default function FinanceNote() {
  const { id = '' } = useParams();
  return <Detail key={id} id={id} />;
}
