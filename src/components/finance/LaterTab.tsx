import { useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { AiError } from '../../lib/ai';
import { formatDate, today } from '../../lib/financeCore';
import { checkNow, createReminder, searchAssets, type AssetKind, type Reminder, type ReminderData, type TriggerType } from '../../lib/financeReminders';
import { ReminderActions } from './ReminderActions';

const TRIGGERS: [TriggerType, string][] = [
  ['none', 'No reminder, just save it'], ['date', 'On a date'], ['price', 'At a price'], ['percent', 'On a % change'], ['event', 'When something happens'],
];
const KINDS: [AssetKind, string][] = [['mutual_fund', 'Mutual fund'], ['metal', 'Gold or silver'], ['currency', 'Currency'], ['crypto', 'Crypto']];
const FIXED: Partial<Record<AssetKind, [string, string][]>> = {
  metal: [['gold', 'Gold, per gram (international spot)'], ['silver', 'Silver, per gram (international spot)']],
  currency: ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'SGD', 'HKD', 'CNY', 'NZD', 'SEK', 'NOK', 'DKK', 'ZAR', 'THB', 'MYR', 'IDR', 'KRW', 'BRL', 'MXN'].map((c) => [c, `${c} to INR`]),
};

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 4 })}`;
const message = (e: unknown, fallback: string) =>
  e instanceof AiError && e.message !== 'AI request failed' ? e.message : `${fallback} Check that the finance-market function is deployed.`;

function AddForm({ onAdded }: { onAdded: () => void }) {
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [type, setType] = useState<TriggerType>('none');
  const [kind, setKind] = useState<AssetKind>('mutual_fund');
  const [symbol, setSymbol] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ symbol: string; name: string }[] | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const priced = type === 'price' || type === 'percent';
  const fixed = FIXED[kind];

  const search = async () => {
    if (!query.trim()) return;
    setBusy(true);
    try {
      const { results } = await searchAssets(kind, query);
      setFound(results);
      setSymbol(results[0]?.symbol ?? '');
    } catch (e) {
      toast.error(message(e, 'Search failed.'));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (priced && !symbol) return void toast.error('Choose what to track first');
    setBusy(true);
    try {
      await createReminder({
        title, note, trigger_type: type,
        ...(type === 'date' && { trigger_date: value }),
        ...(type === 'event' && { event_text: value }),
        ...(priced && { kind, symbol }),
        ...(type === 'price' && { target_price: Number(value) }),
        ...(type === 'percent' && { percent: Number(value) }),
      });
      toast.success('Saved for later');
      setTitle(''); setNote(''); setType('none'); setValue(''); setSymbol(''); setQuery(''); setFound(null);
      onAdded();
    } catch (err) {
      toast.error(message(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-3 p-5">
      <h2 className="text-lg">Pick up later</h2>
      <input value={title} onChange={(e) => setTitle(e.target.value)} className="input-primary" maxLength={200} required placeholder="What do you want to buy or look at later?" aria-label="Title" />
      <textarea value={note} onChange={(e) => setNote(e.target.value)} className="input-primary" rows={2} maxLength={2000} placeholder="Note to your future self: why?" aria-label="Note" />
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="later-trigger" className="text-sm font-medium">Remind me</label>
        <select id="later-trigger" value={type} onChange={(e) => { setType(e.target.value as TriggerType); setValue(''); }} className="input-primary w-auto pr-9">
          {TRIGGERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>

      {priced && (
        <div className="flex flex-wrap gap-2">
          <select value={kind} onChange={(e) => { setKind(e.target.value as AssetKind); setSymbol(''); setFound(null); setQuery(''); }} className="input-primary w-auto pr-9" aria-label="Kind of asset">
            {KINDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          {fixed ? (
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="input-primary w-auto pr-9" aria-label="Asset" required>
              <option value="">Choose…</option>
              {fixed.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          ) : (
            <>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }}
                className="input-primary min-w-0 flex-1 basis-48"
                placeholder={kind === 'mutual_fund' ? 'Fund name' : 'Coin name'}
                aria-label="Search"
              />
              <button type="button" className="btn-secondary" onClick={search} disabled={busy || !query.trim()}>Search</button>
              {found && (found.length ? (
                <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="input-primary w-full pr-9" aria-label="Search results">
                  {found.map((f) => <option key={f.symbol} value={f.symbol}>{f.name}</option>)}
                </select>
              ) : <p className="w-full text-sm text-muted-foreground">Nothing found.</p>)}
            </>
          )}
        </div>
      )}

      {type === 'date' && <input type="date" value={value} min={today()} onChange={(e) => setValue(e.target.value)} className="input-primary w-auto" required aria-label="Date" />}
      {type === 'price' && <input type="number" step="any" min="0" value={value} onChange={(e) => setValue(e.target.value)} className="input-primary w-56" required placeholder="Target price in ₹" aria-label="Target price in rupees" />}
      {type === 'percent' && <input type="number" step="any" value={value} onChange={(e) => setValue(e.target.value)} className="input-primary w-56" required placeholder="10 for up, -10 for down" aria-label="Percent change" />}
      {type === 'event' && <input value={value} onChange={(e) => setValue(e.target.value)} className="input-primary" minLength={10} maxLength={300} required placeholder="The RBI cuts the repo rate" aria-label="Event" />}
      {priced && <p className="form-hint">The starting price is fetched when you save.</p>}
      {type === 'event' && <p className="form-hint">News is searched once a day. You confirm before it counts.</p>}

      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={busy || !title.trim()}>{busy ? 'Working…' : 'Save'}</button>
      </div>
    </form>
  );
}

function describe(r: Reminder, asset?: { name: string }) {
  if (r.trigger_type === 'none') return 'Saved, no reminder';
  if (r.trigger_type === 'date') return `On ${formatDate(r.trigger_date!)}`;
  if (r.trigger_type === 'event') return `When: ${r.event_text}`;
  const move = r.percent === null ? '' : ` (${r.percent > 0 ? '+' : ''}${r.percent}%)`;
  return `When ${asset?.name ?? 'the price'} ${r.direction === 'above' ? 'rises to' : 'falls to'} ${inr(r.target_price!)}${move}, from ${inr(r.baseline_price!)} on ${formatDate(r.baseline_date!)}`;
}

export function LaterTab({ data, onChanged }: { data: ReminderData; onChanged: () => void }) {
  const [checking, setChecking] = useState(false);
  const { reminders, assets, prices, lastDaily } = data;
  const open = reminders.filter((r) => r.status !== 'done');
  const done = reminders.filter((r) => r.status === 'done');

  const check = async () => {
    setChecking(true);
    try {
      const result = await checkNow();
      toast.success(result.triggered ? `${result.triggered} ready for you` : `Checked ${result.checked}. Nothing has triggered yet.`);
      if (result.errors) toast.error(result.errors);
      onChanged();
    } catch (e) {
      toast.error(message(e, 'Check failed.'));
    } finally {
      setChecking(false);
    }
  };

  const item = (r: Reminder) => {
    const asset = assets.find((a) => a.id === r.asset_id);
    const price = prices.find((p) => p.asset_id === r.asset_id); // newest first
    const status = r.status === 'ready' && r.snoozed_until && r.snoozed_until > today() ? `Snoozed until ${formatDate(r.snoozed_until)}`
      : { waiting: r.trigger_type === 'none' ? 'Saved' : 'Watching', confirm: 'Needs your confirmation', ready: 'Ready', done: 'Done' }[r.status];
    return (
      <li key={r.id} className="card space-y-2 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="min-w-0 break-words font-serif text-lg font-semibold">{r.title}</p>
          <span className="category-tag">{status}</span>
        </div>
        {r.note && <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{r.note}</p>}
        <p className="break-words text-sm">{describe(r, asset)}</p>
        {price && asset && r.status !== 'done' && (
          <p className="text-xs text-muted-foreground">
            Last price {inr(price.price)} {asset.unit} · {formatDate(price.price_date)} · {price.source}
          </p>
        )}
        {r.check_note && r.status === 'waiting' && <p role="status" className="text-xs font-medium text-destructive">{r.check_note}</p>}
        <ReminderActions reminder={r} onChanged={onChanged} />
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-reading space-y-4">
      <AddForm onAdded={onChanged} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {lastDaily
            ? `Last daily check: ${new Date(lastDaily.ran_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST${lastDaily.errors ? ` · ${lastDaily.errors}` : ''}`
            : 'The daily check has not run yet.'}
        </p>
        <button type="button" className="btn-secondary" onClick={check} disabled={checking}>
          <RefreshCw className={checking ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          Check now
        </button>
      </div>
      {open.length ? <ul className="space-y-3">{open.map(item)}</ul> : <div className="card p-8 text-center text-sm text-muted-foreground">Nothing saved for later.</div>}
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Done ({done.length})</summary>
          <ul className="mt-3 space-y-3">{done.map(item)}</ul>
        </details>
      )}
      <p className="text-xs text-muted-foreground">Prices are information from third-party sources, not financial advice.</p>
    </div>
  );
}
