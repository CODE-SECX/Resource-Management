import { useCallback, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { RichHtml } from '../components/english/RichHtml';
import { Attachments } from '../components/finance/Attachments';
import { LessonForm } from '../components/finance/LessonForm';
import { Skeleton } from '../components/ui/Skeleton';
import { useLoad } from '../hooks/useLoad';
import { deleteLesson, getLesson } from '../lib/finance';

function Detail({ id }: { id: string }) {
  const navigate = useNavigate();
  // Wrapped, so "not found" is told apart from "still loading".
  const load = useCallback(async () => ({ lesson: await getLesson(id) }), [id]);
  const { data, failed, reload } = useLoad(load);
  const [editing, setEditing] = useState(false);
  const dirty = useRef(false);

  const back = (
    <Link to="/finance?tab=fundamentals" className="btn-ghost -ml-3">
      <ArrowLeft className="h-4 w-4" />
      Fundamentals
    </Link>
  );
  const lesson = data?.lesson;

  if (!lesson) {
    return (
      <div className="mx-auto max-w-reading space-y-4">
        {back}
        {!data && !failed ? (
          <div role="status" aria-label="Loading"><Skeleton height={280} rounded="xl" /></div>
        ) : (
          <div role="alert" className="card p-8 text-center text-sm text-muted-foreground">
            {data ? 'This entry does not exist. It may have been deleted.' : 'Could not load this entry. Check your connection and reload.'}
          </div>
        )}
      </div>
    );
  }

  const remove = async () => {
    if (!confirm(`Delete “${lesson.title}” and its files? This cannot be undone.`)) return;
    try {
      await deleteLesson(lesson.id);
      toast.success('Deleted');
      navigate('/finance?tab=fundamentals', { replace: true });
    } catch (error) {
      console.error('Error deleting lesson:', error);
      toast.error('Failed to delete');
    }
  };

  return (
    <div className="mx-auto max-w-reading space-y-4">
      {back}
      {editing ? (
        <div className="card p-5 sm:p-6">
          <LessonForm
            lesson={lesson}
            topics={[lesson.topic].filter(Boolean)}
            onDirtyChange={(v) => { dirty.current = v; }}
            onCancel={() => {
              if (dirty.current && !confirm('Discard your changes?')) return;
              dirty.current = false;
              setEditing(false);
            }}
            onSaved={() => { reload(); setEditing(false); }}
          />
        </div>
      ) : (
        <>
          <article className="card space-y-6 p-5 sm:p-8">
            <header className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">{[lesson.level, lesson.topic].filter(Boolean).join(' · ')}</p>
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
              <h1 className="break-words font-serif text-3xl font-bold">{lesson.title}</h1>
              {/^https?:\/\//i.test(lesson.url) && (
                <a href={lesson.url} target="_blank" rel="noopener noreferrer" className="btn-secondary">
                  <ExternalLink className="h-4 w-4" />
                  Open link
                </a>
              )}
            </header>
            {lesson.content && <RichHtml full html={lesson.content} />}
          </article>
          <Attachments owner={{ lessonId: lesson.id }} />
        </>
      )}
    </div>
  );
}

export default function FinanceLesson() {
  const { id = '' } = useParams();
  return <Detail key={id} id={id} />;
}
