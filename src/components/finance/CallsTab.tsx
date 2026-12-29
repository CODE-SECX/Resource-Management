import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, Plus, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '../Modal';
import { addCallUpdate, deleteCall, resolveCall } from '../../lib/finance';
import { formatDate, isDue, isMine, scorecard, STATUS_LABELS, today, verdict, type Call, type CallUpdate, type Note, type Outcome } from '../../lib/financeCore';
import { checkNow, marketError } from '../../lib/financeReminders';
import { cn } from '../../utils/cn';
import { CallForm } from './CallForm';
import { PredictionResult } from './PredictionResult';

const OUTCOMES: { value: Outcome; label: string; icon: typeof Check; tone: string }[] = [
  { value: 'right', label: STATUS_LABELS.right, icon: Check, tone: 'text-success' },
  { value: 'wrong', label: STATUS_LABELS.wrong, icon: X, tone: 'text-destructive' },
  { value: 'void', label: STATUS_LABELS.void, icon: Minus, tone: 'text-muted-foreground' },
];

function Updates({ callId, updates, onChanged }: { callId: string; updates: CallUpdate[]; onChanged: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await addCallUpdate(callId, text.trim());
      setText('');
      onChanged();
    } catch (error) {
      console.error('Error adding update:', error);
      toast.error('Could not add the update. Check that the predictions migration has been applied.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="border-t border-border pt-3">
      <summary className="cursor-pointer text-sm font-medium">Updates{updates.length > 0 && ` (${updates.length})`}</summary>
      <div className="mt-3 space-y-2">
        {updates.map((u) => (
          <p key={u.id} className="whitespace-pre-wrap break-words text-sm">
            <span className="text-xs text-muted-foreground">{formatDate(today(new Date(u.created_at)))} · </span>
            {u.body}
          </p>
        ))}
        <form onSubmit={add} className="flex flex-wrap gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} className="input-primary min-w-0 flex-1 basis-48" maxLength={2000} placeholder="What has changed since?" aria-label="New update" />
          <button type="submit" className="btn-secondary" disabled={busy || !text.trim()}>Add</button>
        </form>
      </div>
    </details>
  );
}

function CallCard({ call, note, updates, onChanged }: { call: Call; note?: Note; updates: CallUpdate[]; onChanged: () => void }) {
  const [lesson, setLesson] = useState(call.lesson);
  const [busy, setBusy] = useState(false);
  const priced = !!call.asset_id;
  const due = isDue(call);
  const outcome = OUTCOMES.find((o) => o.value === call.outcome);

  const act = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (error) {
      console.error(failure, error);
      toast.error(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={cn('card space-y-3 p-5', due && 'border-warning')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="break-words font-serif text-lg font-semibold">{call.statement}</p>
          <p className="text-xs text-muted-foreground">
            {isMine(call) ? `${call.confidence}% sure` : `AI prediction · ${call.confidence}% likely`} · made {formatDate(today(new Date(call.created_at)))} · {due ? 'due since' : 'deadline'} {formatDate(call.due_date)}
            {note && <> · <Link to={`/finance/${note.id}`} className="text-primary hover:underline">{note.title}</Link></>}
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          {outcome ? (
            <span className={cn('inline-flex items-center gap-1 text-sm font-semibold', outcome.tone)}>
              <outcome.icon className="h-4 w-4" />
              {outcome.label}
            </span>
          ) : <span className="category-tag">Open</span>}
          {outcome && !priced && (
            <button type="button" className="btn-ghost" title="Undo score" aria-label="Undo score" disabled={busy} onClick={() => act(() => resolveCall(call.id, null, call.lesson), 'Failed to reopen')}>
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          <button type="button" className="btn-ghost hover:text-destructive" title="Delete" aria-label="Delete prediction" disabled={busy} onClick={() => confirm('Delete this prediction and its updates? It will leave your scorecard.') && act(() => deleteCall(call.id), 'Failed to delete')}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      {priced && <PredictionResult call={call} />}
      {call.reasoning && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{call.reasoning}</p>}
      {!isMine(call) && <p className="text-xs text-muted-foreground">AI output is information, not financial advice.</p>}
      {call.outcome && call.lesson && <p className="whitespace-pre-wrap border-l-2 border-primary/50 pl-3 text-sm">{call.lesson}</p>}
      {!call.outcome && !priced && (
        <details open={due} className="border-t border-border pt-3">
          <summary className="cursor-pointer text-sm font-medium">{due ? 'Time to score this' : 'Score it early'}</summary>
          <div className="mt-3 space-y-2">
            <input value={lesson} onChange={(e) => setLesson(e.target.value)} className="input-primary" placeholder="What did you learn? (optional)" aria-label="What did you learn?" />
            <div className="flex flex-wrap gap-2">
              {OUTCOMES.map((o) => (
                <button key={o.value} type="button" className="btn-secondary" disabled={busy} onClick={() => act(() => resolveCall(call.id, o.value, lesson.trim()), 'Failed to score')}>
                  <o.icon className={cn('h-4 w-4', o.tone)} />
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </details>
      )}
      <Updates callId={call.id} updates={updates} onChanged={onChanged} />
    </li>
  );
}

function ScorePanel({ calls, who }: { calls: Call[]; who: 'you' | 'AI' }) {
  const s = scorecard(calls);
  const title = who === 'you' ? 'Your scorecard' : 'AI scorecard';
  const stats = [
    ['Hit', s.hitRate === null ? '–' : `${Math.round(s.hitRate)}%`, `${s.right} of ${s.scored} scored`],
    [who === 'you' ? 'You expected' : 'AI expected', s.avgConfidence === null ? '–' : `${Math.round(s.avgConfidence)}%`, 'average confidence'],
    ['Brier score', s.brier === null ? '–' : s.brier.toFixed(2), 'lower is better, 0 is perfect'],
  ];
  return (
    <section className="card space-y-4 p-5" aria-label={title}>
      <h2 className="text-lg">{title}</h2>
      <dl className="grid grid-cols-3 gap-3">
        {stats.map(([label, value, hint]) => (
          <div key={label}>
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-bold sm:text-3xl">{value}</dd>
            <dd className="text-xs text-muted-foreground">{hint}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm font-medium">{verdict(s, who)}</p>
      {s.buckets.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">How often it happened (bar) against the confidence stated (line)</p>
          {s.buckets.map((b) => (
            <div key={b.label} className="grid grid-cols-[5rem_1fr_7rem] items-center gap-3 text-xs">
              <span>{b.label}</span>
              <div className="relative h-3 rounded bg-muted" aria-hidden="true">
                <div className="h-full rounded bg-primary" style={{ width: `${b.actual}%` }} />
                <div className="absolute -top-1 h-5 w-0.5 bg-foreground" style={{ left: `${b.said}%` }} />
              </div>
              <span className="text-muted-foreground">{Math.round(b.actual)}% of {b.count}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function CallsTab({ calls, updates, notes, onChanged }: { calls: Call[]; updates: CallUpdate[]; notes: Note[]; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);
  const open = calls.filter((c) => !c.outcome); // already ordered by deadline, so overdue ones lead
  const done = calls.filter((c) => c.outcome).sort((a, b) => (b.resolved_at ?? '').localeCompare(a.resolved_at ?? ''));
  const byAi = calls.filter((c) => !isMine(c));

  const check = async () => {
    setChecking(true);
    try {
      const result = await checkNow();
      toast.success(result.triggered ? `${result.triggered} ready for you` : 'Prices checked. Nothing has closed.');
      if (result.errors) toast.error(result.errors);
      onChanged();
    } catch (e) {
      toast.error(marketError(e, 'Check failed.'));
    } finally {
      setChecking(false);
    }
  };

  const list = (items: Call[]) => (
    <ul className="space-y-3">
      {items.map((c) => (
        <CallCard key={c.id} call={c} note={notes.find((n) => n.id === c.note_id)} updates={updates.filter((u) => u.call_id === c.id)} onChanged={onChanged} />
      ))}
    </ul>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Say what you expect, then let time score you.</p>
        <div className="flex flex-wrap gap-2">
          <Link to="/finance/report" className="btn-ghost">Accuracy report</Link>
          {open.some((c) => c.asset_id) && (
            <button type="button" className="btn-secondary" onClick={check} disabled={checking}>
              <RefreshCw className={cn('h-4 w-4', checking && 'animate-spin')} />
              Check prices
            </button>
          )}
          <button type="button" className="btn-primary" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" />
            New prediction
          </button>
        </div>
      </div>
      <ScorePanel calls={calls.filter(isMine)} who="you" />
      {byAi.length > 0 && <ScorePanel calls={byAi} who="AI" />}
      {calls.length === 0 && <div className="card p-10 text-center text-sm text-muted-foreground">No predictions yet. What do you think happens next?</div>}
      {open.length > 0 && <section className="space-y-3"><h2 className="text-lg">Open</h2>{list(open)}</section>}
      {done.length > 0 && <section className="space-y-3"><h2 className="text-lg">Closed</h2>{list(done)}</section>}
      {adding && (
        <Modal isOpen onClose={() => setAdding(false)} title="New prediction" size="lg">
          <CallForm notes={notes} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged(); }} />
        </Modal>
      )}
    </div>
  );
}
