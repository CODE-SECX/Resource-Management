import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { addIndicator, deleteIndicator, deleteReading, isDuplicate, saveReading } from '../../lib/finance';
import { formatDate, formatValue, today, type Indicator } from '../../lib/financeCore';
import { LineChart } from './LineChart';

function IndicatorCard({ indicator, onChanged }: { indicator: Indicator; onChanged: () => void }) {
  const { id, name, unit, readings } = indicator;
  const [date, setDate] = useState(() => today());
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = readings[readings.length - 1];
  const previous = readings[readings.length - 2];
  const change = latest && previous ? Number((latest.value - previous.value).toFixed(4)) : null;

  const act = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await action();
      onChanged();
      return true;
    } catch (error) {
      console.error(failure, error);
      toast.error(failure);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const number = Number(value);
    if (!value.trim() || !Number.isFinite(number) || !date) return;
    if (await act(() => saveReading(id, { as_of: date, value: number }), 'Failed to save the reading')) setValue('');
  };

  return (
    <li className="card flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-sm font-medium text-muted-foreground">{name}</h2>
          <p className="text-3xl font-bold">{latest ? formatValue(latest.value, unit) : '–'}</p>
          {change !== null && (
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              {change > 0 && <ArrowUp className="h-3 w-3" />}
              {change < 0 && <ArrowDown className="h-3 w-3" />}
              {change === 0 ? 'No change' : `${change > 0 ? '+' : ''}${change.toLocaleString()}${unit === '%' ? ' points' : ''}`} since {formatDate(previous.as_of)}
            </p>
          )}
        </div>
        <button type="button" className="btn-ghost hover:text-destructive" aria-label={`Delete ${name}`} title="Delete" disabled={busy} onClick={() => confirm(`Delete “${name}” and all its readings?`) && act(() => deleteIndicator(id), 'Failed to delete')}>
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {latest ? <LineChart readings={readings} unit={unit} label={name} /> : <p className="text-sm text-muted-foreground">No readings yet.</p>}

      <form onSubmit={submit} className="mt-auto flex flex-wrap gap-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input-primary w-auto" aria-label={`Date of ${name} reading`} required />
        <input type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} className="input-primary w-28 min-w-0 flex-1" placeholder="Value" aria-label={`${name} value`} required />
        <button type="submit" className="btn-secondary" disabled={busy}>Log</button>
      </form>

      {latest && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">All readings ({readings.length})</summary>
          <div className="mt-2 max-h-56 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sr-only"><tr><th>Date</th><th>Value</th><th>Remove</th></tr></thead>
              <tbody>
                {[...readings].reverse().map((r) => (
                  <tr key={r.as_of} className="border-b border-border last:border-0">
                    <td className="py-1">{formatDate(r.as_of)}</td>
                    <td className="py-1 text-right tabular-nums">{formatValue(r.value, unit)}</td>
                    <td className="w-10 text-right">
                      <button type="button" className="btn-ghost px-2 py-1 hover:text-destructive" aria-label={`Delete reading of ${formatDate(r.as_of)}`} disabled={busy} onClick={() => confirm('Delete this reading?') && act(() => deleteReading(id, r.as_of), 'Failed to delete')}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </li>
  );
}

export function IndicatorsTab({ indicators, onChanged }: { indicators: Indicator[]; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('%');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await addIndicator(name.trim(), unit.trim());
      setName('');
      onChanged();
    } catch (error) {
      console.error('Error adding indicator:', error);
      toast.error(isDuplicate(error) ? 'You already track that indicator' : 'Failed to add the indicator');
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="flex flex-wrap gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} className="input-primary min-w-0 flex-1 basis-60" maxLength={100} placeholder="Track a number: CPI inflation, repo rate, gold…" aria-label="Indicator name" required />
        <input value={unit} onChange={(e) => setUnit(e.target.value)} className="input-primary w-24" maxLength={20} placeholder="Unit" aria-label="Unit" />
        <button type="submit" className="btn-primary">Track</button>
      </form>
      {indicators.length === 0 ? (
        <div className="card p-10 text-center text-sm text-muted-foreground">Nothing tracked yet. Logging a number yourself is a good way to get a feel for it.</div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {indicators.map((i) => <IndicatorCard key={i.id} indicator={i} onChanged={onChanged} />)}
        </ul>
      )}
    </div>
  );
}
