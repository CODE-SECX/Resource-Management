import { useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { addCall } from '../../lib/finance';
import { today, type Note } from '../../lib/financeCore';
import { createPrediction, marketError, NO_ASSET } from '../../lib/financeReminders';
import { cn } from '../../utils/cn';
import { AssetPicker } from './AssetPicker';
import { SimilarLessons } from './SimilarLessons';

const tomorrow = () => today(new Date(Date.now() + 86_400_000));

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn('rounded-full border px-3 py-1.5 text-sm font-medium', value === key ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:border-primary/40')}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** A new prediction. There is no editing: once saved it stays as written. */
export function CallForm({ noteId, notes, onSaved, onCancel }: { noteId?: string; notes: Note[]; onSaved: () => void; onCancel: () => void }) {
  const [mode, setMode] = useState<'price' | 'text'>('price');
  const [madeBy, setMadeBy] = useState<'me' | 'ai'>('me');
  const [asset, setAsset] = useState(NO_ASSET);
  const [targetType, setTargetType] = useState<'percent' | 'price'>('percent');
  const [target, setTarget] = useState('');
  const [statement, setStatement] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [confidence, setConfidence] = useState(70);
  const [due, setDue] = useState('');
  const [linked, setLinked] = useState(noteId ?? '');
  const [saving, setSaving] = useState(false);
  const priced = mode === 'price';
  const ai = priced && madeBy === 'ai';
  const ready = !!due && (priced ? !!asset.symbol && !!target : !!statement.trim());

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    try {
      if (priced) {
        await createPrediction({
          ...asset, target_type: targetType, due_date: due, note_id: linked || null, made_by: madeBy,
          ...(targetType === 'percent' ? { percent: Number(target) } : { target_price: Number(target) }),
          ...(!ai && { confidence, reasoning: reasoning.trim() }),
        });
      } else {
        await addCall({ statement: statement.trim(), reasoning: reasoning.trim(), confidence, due_date: due, note_id: linked || null });
      }
      toast.success('Prediction saved');
      onSaved();
    } catch (error) {
      console.error('Error saving prediction:', error);
      toast.error(priced ? marketError(error, 'Could not save.') : 'Failed to save the prediction');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Choice label="Kind of prediction" value={mode} onChange={setMode} options={[['price', 'A price'], ['text', 'Something else']]} />

      {priced ? (
        <>
          <div className="space-y-2">
            <p className="form-label">Who is predicting?</p>
            <Choice label="Who is predicting" value={madeBy} onChange={setMadeBy} options={[['me', 'Me'], ['ai', 'Ask the AI']]} />
            {ai && <p className="form-hint">You choose the price and deadline. The AI says how likely it is and why, from the price data and your notes.</p>}
          </div>
          <AssetPicker value={asset} onChange={setAsset} />
          <div className="flex flex-wrap items-center gap-2">
            <select value={targetType} onChange={(e) => { setTargetType(e.target.value as 'percent' | 'price'); setTarget(''); }} className="input-primary w-auto pr-9" aria-label="Kind of target">
              <option value="percent">Will change by %</option>
              <option value="price">Will reach price ₹</option>
            </select>
            <input
              type="number"
              step="any"
              min={targetType === 'price' ? 0 : undefined}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="input-primary w-48"
              required
              placeholder={targetType === 'percent' ? '10 up, -10 down' : 'Target in ₹'}
              aria-label={targetType === 'percent' ? 'Percent change' : 'Target price in rupees'}
            />
          </div>
        </>
      ) : (
        <div className="form-group">
          <label htmlFor="call-statement" className="form-label">What will happen?</label>
          <input id="call-statement" value={statement} onChange={(e) => setStatement(e.target.value)} className="input-primary" maxLength={500} required autoComplete="off" placeholder="The central bank cuts rates before July" />
          <p className="form-hint">Write it so that later you can say plainly whether it happened. You score this one yourself.</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="form-group">
          <label htmlFor="call-due" className="form-label">Deadline</label>
          <input id="call-due" type="date" value={due} min={priced ? tomorrow() : today()} onChange={(e) => setDue(e.target.value)} className="input-primary" required />
        </div>
        <div className="form-group">
          <label htmlFor="call-note" className="form-label">Related note</label>
          <select id="call-note" value={linked} onChange={(e) => setLinked(e.target.value)} className="input-primary">
            <option value="">None</option>
            {notes.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
          </select>
        </div>
      </div>

      <SimilarLessons draft={priced ? { kind: asset.kind, symbol: asset.symbol } : { statement }} />

      {!ai && (
        <>
          <div className="form-group">
            <label htmlFor="call-confidence" className="form-label">How sure are you? {confidence}%</label>
            <input id="call-confidence" type="range" min={1} max={99} value={confidence} onChange={(e) => setConfidence(Number(e.target.value))} className="w-full accent-[hsl(var(--primary))]" />
            <p className="form-hint">The chance you give it of happening. 50% is a coin flip.</p>
          </div>
          <div className="form-group">
            <label htmlFor="call-reasoning" className="form-label">Why do you think so?</label>
            <textarea id="call-reasoning" value={reasoning} onChange={(e) => setReasoning(e.target.value)} className="input-primary" rows={3} maxLength={2000} />
          </div>
        </>
      )}

      <p className="form-hint">
        {priced && 'The starting price is fetched when you save, and it counts as hit if a daily price reaches the target by the deadline. '}
        A saved prediction can’t be edited. You can add update notes to it.
      </p>
      <div className="flex justify-end gap-3">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={saving || !ready}>{saving ? (ai ? 'Asking…' : 'Saving…') : 'Save prediction'}</button>
      </div>
    </form>
  );
}
