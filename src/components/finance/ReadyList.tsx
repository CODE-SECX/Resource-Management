import { ExternalLink } from 'lucide-react';
import { formatDate, today } from '../../lib/financeCore';
import { isReady, type Reminder } from '../../lib/financeReminders';
import { ReminderActions } from './ReminderActions';

export function ReadyList({ reminders, onChanged }: { reminders: Reminder[]; onChanged: () => void }) {
  const ready = reminders.filter((r) => isReady(r));
  if (!ready.length) return null;
  return (
    <section className="card space-y-4 border-warning p-5" aria-labelledby="ready-title">
      <h2 id="ready-title" className="text-lg">Ready for you ({ready.length})</h2>
      <ul className="divide-y divide-border">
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
