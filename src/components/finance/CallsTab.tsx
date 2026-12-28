import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '../Modal';
import { deleteCall, resolveCall, saveCall } from '../../lib/finance';
import { formatDate, isDue, scorecard, today, verdict, type Call, type Note, type Outcome } from '../../lib/financeCore';
import { cn } from '../../utils/cn';

const OUTCOMES: { value: Outcome; label: string; icon: typeof Check; tone: string }[] = [
  { value: 'right', label: 'Right', icon: Check, tone: 'text-success' },
  { value: 'wrong', label: 'Wrong', icon: X, tone: 'text-destructive' },
  { value: 'void', label: 'Can’t tell', icon: Minus, tone: 'text-muted-foreground' },
];

export function CallForm({ call, noteId, notes, onSaved, onCancel }: { call: Call | null; noteId?: string; notes: Note[]; onSaved: () => void; onCancel: () => void }) {
  const [statement, setStatement] = useState(call?.statement ?? '');
  const [reasoning, setReasoning] = useState(call?.reasoning ?? '');
  const [confidence, setConfidence] = useState(call?.confidence ?? 70);
  const [due, setDue] = useState(call?.due_date ?? '');
  const [linked, setLinked] = useState(call?.note_id ?? noteId ?? '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!statement.trim() || !due || saving) return;
    setSaving(true);
    try {
      await saveCall(call?.id ?? null, { statement: statement.trim(), reasoning: reasoning.trim(), confidence, due_date: due, note_id: linked || null });
      toast.success('Call saved');
      onSaved();
    } catch (error) {
      console.error('Error saving call:', error);
      toast.error('Failed to save the call');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="form-group">
        <label htmlFor="call-statement" className="form-label">What will happen?</label>
        <input id="call-statement" value={statement} onChange={(e) => setStatement(e.target.value)} className="input-primary" maxLength={500} required autoFocus autoComplete="off" placeholder="The central bank cuts rates before July" />
        <p className="form-hint">Write it so that later you can say plainly whether it happened.</p>
      </div>
      <div className="form-group">
        <label htmlFor="call-confidence" className="form-label">How sure are you? {confidence}%</label>
        <input id="call-confidence" type="range" min={50} max={99} value={confidence} onChange={(e) => setConfidence(Number(e.target.value))} className="w-full accent-[hsl(var(--primary))]" />
        <p className="form-hint">50% is a coin flip. If you think it is unlikely, state the opposite.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="form-group">
          <label htmlFor="call-due" className="form-label">Check it on</label>
          <input id="call-due" type="date" value={due} min={call ? undefined : today()} onChange={(e) => setDue(e.target.value)} className="input-primary" required />
        </div>
        <div className="form-group">
          <label htmlFor="call-note" className="form-label">Related note</label>
          <select id="call-note" value={linked} onChange={(e) => setLinked(e.target.value)} className="input-primary">
            <option value="">None</option>
            {notes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
          </select>
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="call-reasoning" className="form-label">Why do you think so?</label>
        <textarea id="call-reasoning" value={reasoning} onChange={(e) => setReasoning(e.target.value)} className="input-primary" rows={3} />
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={saving || !statement.trim() || !due}>Save call</button>
      </div>
    </form>
  );
}

function CallCard({ call, note, onChanged, onEdit }: { call: Call; note?: Note; onChanged: () => void; onEdit: () => void }) {
  const [lesson, setLesson] = useState(call.lesson);
  const [busy, setBusy] = useState(false);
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
            {call.confidence}% sure · {due ? 'Due since' : 'Check on'} {formatDate(call.due_date)}
            {note && <> · <Link to={`/finance/${note.id}`} className="text-primary hover:underline">{note.title}</Link></>}
          </p>
        </div>
        <div className="flex shrink-0 items-center">
          {outcome ? (
            <>
              <span className={cn('inline-flex items-center gap-1 text-sm font-semibold', outcome.tone)}>
                <outcome.icon className="h-4 w-4" />
                {outcome.label}
              </span>
              <button type="button" className="btn-ghost" title="Reopen" aria-label="Reopen call" disabled={busy} onClick={() => act(() => resolveCall(call.id, null, call.lesson), 'Failed to reopen')}>
                <RotateCcw className="h-4 w-4" />
              </button>
            </>
          ) : (
            <button type="button" className="btn-ghost" title="Edit" aria-label="Edit call" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </button>
          )}
          <button type="button" className="btn-ghost hover:text-destructive" title="Delete" aria-label="Delete call" disabled={busy} onClick={() => confirm('Delete this call? It will leave your scorecard.') && act(() => deleteCall(call.id), 'Failed to delete')}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      {call.reasoning && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{call.reasoning}</p>}
      {call.outcome && call.lesson && <p className="whitespace-pre-wrap border-l-2 border-primary/50 pl-3 text-sm">{call.lesson}</p>}
      {!call.outcome && (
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
    </li>
  );
}

function ScorePanel({ calls }: { calls: Call[] }) {
  const s = scorecard(calls);
  const stats = [
    ['Right', s.hitRate === null ? '–' : `${Math.round(s.hitRate)}%`, `${s.right} of ${s.scored} scored`],
    ['You expected', s.avgConfidence === null ? '–' : `${Math.round(s.avgConfidence)}%`, 'average confidence'],
    ['Brier score', s.brier === null ? '–' : s.brier.toFixed(2), 'lower is better, 0 is perfect'],
  ];
  return (
    <section className="card space-y-4 p-5" aria-label="Scorecard">
      <dl className="grid grid-cols-3 gap-3">
        {stats.map(([label, value, hint]) => (
          <div key={label}>
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-bold sm:text-3xl">{value}</dd>
            <dd className="text-xs text-muted-foreground">{hint}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm font-medium">{verdict(s)}</p>
      {s.buckets.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">How often you were right (bar) against how sure you said you were (line)</p>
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

export function CallsTab({ calls, notes, onChanged }: { calls: Call[]; notes: Note[]; onChanged: () => void }) {
  // null: closed. 'new': adding. Otherwise the call being edited.
  const [editing, setEditing] = useState<Call | 'new' | null>(null);
  const open = calls.filter((c) => !c.outcome); // already ordered by due date, so overdue ones lead
  const done = calls.filter((c) => c.outcome).sort((a, b) => (b.resolved_at ?? '').localeCompare(a.resolved_at ?? ''));

  const list = (items: Call[]) => (
    <ul className="space-y-3">
      {items.map((c) => (
        <CallCard key={c.id} call={c} note={notes.find((n) => n.id === c.note_id)} onChanged={onChanged} onEdit={() => setEditing(c)} />
      ))}
    </ul>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Say what you expect, then let time score you.</p>
        <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" />
          Make a call
        </button>
      </div>
      <ScorePanel calls={calls} />
      {calls.length === 0 && <div className="card p-10 text-center text-sm text-muted-foreground">No calls yet. What do you think happens next?</div>}
      {open.length > 0 && <section className="space-y-3"><h2 className="text-lg">Open</h2>{list(open)}</section>}
      {done.length > 0 && <section className="space-y-3"><h2 className="text-lg">Scored</h2>{list(done)}</section>}
      {editing && (
        <Modal isOpen onClose={() => setEditing(null)} title={editing === 'new' ? 'Make a call' : 'Edit call'} size="lg">
          <CallForm call={editing === 'new' ? null : editing} notes={notes} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />
        </Modal>
      )}
    </div>
  );
}
