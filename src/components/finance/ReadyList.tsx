import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import { ackPrediction } from '../../lib/finance';
import { formatDate, isNewResult, STATUS_LABELS, today, type Call } from '../../lib/financeCore';
import { isReady, type Reminder } from '../../lib/financeReminders';
import { PredictionResult } from './PredictionResult';
import { ReminderActions } from './ReminderActions';

interface Props {
  reminders: Reminder[];
  predictions: Call[];
  onChanged: () => void;
}

export function ReadyList({ reminders, predictions, onChanged }: Props) {
  const ready = reminders.filter((r) => isReady(r));
  const closed = predictions.filter(isNewResult);
  if (!ready.length && !closed.length) return null;

  const dismiss = async (id: string) => {
    try {
      await ackPrediction(id);
      onChanged();
    } catch (error) {
      console.error('Error dismissing result:', error);
      toast.error('Could not dismiss this');
    }
  };
  return (
    <section className="card space-y-4 border-warning p-5" aria-labelledby="ready-title">
      <h2 id="ready-title" className="text-lg">Ready for you ({ready.length + closed.length})</h2>
      <ul className="divide-y divide-border">
        {closed.map((c) => (
          <li key={c.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              {c.made_by === 'ai' ? 'AI prediction' : 'Your prediction'}: {STATUS_LABELS[c.outcome!]}
            </p>
            <p className="break-words font-serif text-lg font-semibold">{c.statement}</p>
            <PredictionResult call={c} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary" onClick={() => dismiss(c.id)}>Got it</button>
              <Link to="/finance?tab=calls" className="btn-ghost">See predictions</Link>
            </div>
          </li>
        ))}
        {ready.map((r) => (
          <li key={r.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <p className="break-words font-serif text-lg font-semibold">{r.title}</p>
            {r.note && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{r.note}</p>}
            {r.status === 'confirm' && <p className="text-xs font-semibold uppercase tracking-wide text-primary">Found by web search. Did this really happen: “{r.event_text}”?</p>}
            <p className="break-words text-sm">{r.reason}</p>
            {r.reason_url && /^https?:\/\//i.test(r.reason_url) && (
              <p className="text-xs text-muted-foreground">
                <a href={r.reason_url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-primary underline">
                  <span className="truncate">{r.reason_title || r.reason_url}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
                {r.reason_at && ` · found ${formatDate(today(new Date(r.reason_at)))}`}
              </p>
            )}
            <ReminderActions reminder={r} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </section>
  );
}
