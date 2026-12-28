import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Modal } from '../Modal';
import { NoteForm } from './NoteForm';
import { filterNotes, KINDS, TEMPLATES, type Link as CauseLink, type Note } from '../../lib/financeCore';

export function NotesTab({ notes, links }: { notes: Note[]; links: CauseLink[] }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [topic, setTopic] = useState('');
  const [adding, setAdding] = useState(false);
  const dirty = useRef(false);

  const topics = [...new Set(notes.map((n) => n.topic).filter(Boolean))].sort();
  const shown = filterNotes(notes, { q, kind, topic });
  const connections = (id: string) => links.filter((l) => l.from_id === id || l.to_id === id).length;

  const close = () => {
    if (dirty.current && !confirm('Discard what you have typed?')) return;
    dirty.current = false;
    setAdding(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="input-primary min-w-0 flex-1 basis-60" placeholder="Search notes" aria-label="Search notes" />
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="input-primary w-auto pr-9" aria-label="Filter by kind">
          <option value="">All kinds</option>
          {KINDS.map((k) => <option key={k} value={k}>{TEMPLATES[k].label}</option>)}
        </select>
        <select value={topic} onChange={(e) => setTopic(e.target.value)} className="input-primary w-auto pr-9" aria-label="Filter by topic">
          <option value="">All topics</option>
          {topics.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" />
          Add note
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="card p-10 text-center text-sm text-muted-foreground">
          {notes.length ? 'No notes match your search and filters.' : 'No notes yet. Start with one idea you understand well, then link others to it.'}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((n) => (
            <li key={n.id}>
              <Link to={`/finance/${n.id}`} className="card card-hover flex h-full flex-col gap-2 p-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  {TEMPLATES[n.kind].label}
                  {n.topic && <span className="text-muted-foreground"> · {n.topic}</span>}
                </p>
                <h2 className="break-words font-serif text-xl font-semibold">{n.title}</h2>
                <p className="line-clamp-3 text-sm text-muted-foreground">{n.summary || n.body_text}</p>
                {connections(n.id) > 0 && (
                  <p className="mt-auto pt-1 text-xs text-muted-foreground">
                    {connections(n.id)} {connections(n.id) === 1 ? 'connection' : 'connections'}
                  </p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <Modal isOpen onClose={close} title="Add finance note" size="lg">
          <NoteForm
            note={null}
            topics={topics}
            onDirtyChange={(v) => { dirty.current = v; }}
            onCancel={close}
            onSaved={(saved) => navigate(`/finance/${saved.id}`)}
          />
        </Modal>
      )}
    </div>
  );
}
