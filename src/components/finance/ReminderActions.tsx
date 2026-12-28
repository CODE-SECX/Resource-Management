import { useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { today } from '../../lib/financeCore';
import { deleteReminder, reminderAction, type Reminder } from '../../lib/financeReminders';

const SNOOZE = [['1', 'for a day'], ['7', 'for a week'], ['30', 'for a month']] as const;
const later = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return today(d);
};

export function ReminderActions({ reminder, onChanged }: { reminder: Reminder; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const { id, status } = reminder;

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (error) {
      console.error('Reminder action failed:', error);
      toast.error('That didn’t work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === 'confirm' && (
        <>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => act(() => reminderAction(id, 'confirm'))}>
            <Check className="h-4 w-4" />
            Yes, it happened
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(() => reminderAction(id, 'reject'))}>
            <X className="h-4 w-4" />
            No, keep watching
          </button>
        </>
      )}
      {status !== 'done' && status !== 'confirm' && (
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => act(() => reminderAction(id, 'done'))}>
          <Check className="h-4 w-4" />
          Done
        </button>
      )}
      {status === 'ready' && (
        <select
          value=""
          onChange={(e) => e.target.value && act(() => reminderAction(id, 'snooze', later(Number(e.target.value))))}
          className="input-primary w-auto pr-9"
          aria-label={`Snooze ${reminder.title}`}
          disabled={busy}
        >
          <option value="">Snooze…</option>
          {SNOOZE.map(([days, label]) => <option key={days} value={days}>Snooze {label}</option>)}
        </select>
      )}
      <button type="button" className="btn-ghost hover:text-destructive" disabled={busy} aria-label={`Delete ${reminder.title}`} title="Delete" onClick={() => confirm(`Delete “${reminder.title}”?`) && act(() => deleteReminder(id))}>
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
