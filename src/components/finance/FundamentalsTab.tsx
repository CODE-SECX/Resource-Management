import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useLoad } from '../../hooks/useLoad';
import { getLessons } from '../../lib/finance';
import { LEVELS } from '../../lib/financeCore';
import { Modal } from '../Modal';
import { Skeleton } from '../ui/Skeleton';
import { LessonForm } from './LessonForm';

export function FundamentalsTab() {
  const navigate = useNavigate();
  const { data: lessons, failed, reload } = useLoad(getLessons);
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const [level, setLevel] = useState('');
  const [adding, setAdding] = useState(false);
  const dirty = useRef(false);

  if (!lessons) {
    return failed ? (
      <div role="alert" className="card space-y-3 p-8 text-center text-sm text-muted-foreground">
        <p>Could not load Fundamentals. Check your connection and that the Fundamentals migration has been applied.</p>
        <button type="button" className="btn-secondary" onClick={reload}>Try again</button>
      </div>
    ) : (
      <div role="status" aria-label="Loading"><Skeleton height={240} rounded="xl" /></div>
    );
  }

  const topics = [...new Set(lessons.map((l) => l.topic).filter(Boolean))].sort();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = lessons.filter((l) => {
    const text = `${l.title} ${l.topic} ${l.body_text}`.toLowerCase();
    return (!topic || l.topic === topic) && (!level || l.level === level) && words.every((w) => text.includes(w));
  });

  const close = () => {
    if (dirty.current && !confirm('Discard what you have typed?')) return;
    dirty.current = false;
    setAdding(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="input-primary min-w-0 flex-1 basis-60" placeholder="Search fundamentals" aria-label="Search fundamentals" />
        <select value={topic} onChange={(e) => setTopic(e.target.value)} className="input-primary w-auto pr-9" aria-label="Filter by topic">
          <option value="">All topics</option>
          {topics.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} className="input-primary w-auto pr-9" aria-label="Filter by level">
          <option value="">All levels</option>
          {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" />
          Add learning
        </button>
      </div>

      {shown.length === 0 ? (
        <div className="card p-10 text-center text-sm text-muted-foreground">
          {lessons.length ? 'Nothing matches your search and filters.' : 'Nothing here yet. Write up the first basic you have learned, and attach its PDF or charts.'}
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((l) => (
            <li key={l.id}>
              <Link to={`/finance/fundamentals/${l.id}`} className="card card-hover flex h-full flex-col gap-2 p-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  {l.level}
                  {l.topic && <span className="text-muted-foreground"> · {l.topic}</span>}
                </p>
                <h2 className="break-words font-serif text-xl font-semibold">{l.title}</h2>
                <p className="line-clamp-3 text-sm text-muted-foreground">{l.body_text}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <Modal isOpen onClose={close} title="Add learning" size="lg">
          <LessonForm
            lesson={null}
            topics={topics}
            onDirtyChange={(v) => { dirty.current = v; }}
            onCancel={close}
            onSaved={(saved) => navigate(`/finance/fundamentals/${saved.id}`)}
          />
        </Modal>
      )}
    </div>
  );
}
