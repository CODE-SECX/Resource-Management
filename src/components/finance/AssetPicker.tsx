import { useState } from 'react';
import toast from 'react-hot-toast';
import { marketError, searchAssets, type AssetChoice, type AssetKind } from '../../lib/financeReminders';

const KINDS: [AssetKind, string][] = [['mutual_fund', 'Mutual fund'], ['metal', 'Gold or silver'], ['currency', 'Currency'], ['crypto', 'Crypto']];
const FIXED: Partial<Record<AssetKind, [string, string][]>> = {
  metal: [['gold', 'Gold, per gram (international spot)'], ['silver', 'Silver, per gram (international spot)']],
  currency: ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'SGD', 'HKD', 'CNY', 'NZD', 'SEK', 'NOK', 'DKK', 'ZAR', 'THB', 'MYR', 'IDR', 'KRW', 'BRL', 'MXN'].map((c) => [c, `${c} to INR`]),
};

/** Picks something with a tracked price: a fixed list, or a search for funds and coins. */
export function AssetPicker({ value: { kind, symbol }, onChange, initialQuery = '' }: { value: AssetChoice; onChange: (choice: AssetChoice) => void; initialQuery?: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [found, setFound] = useState<{ symbol: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const fixed = FIXED[kind];
  const choose = (next: string) => onChange({ kind, symbol: next });

  const search = async () => {
    if (!query.trim()) return;
    setBusy(true);
    try {
      const { results } = await searchAssets(kind, query);
      setFound(results);
      choose(results[0]?.symbol ?? '');
    } catch (e) {
      toast.error(marketError(e, 'Search failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <select value={kind} onChange={(e) => { onChange({ kind: e.target.value as AssetKind, symbol: '' }); setFound(null); setQuery(''); }} className="input-primary w-auto pr-9" aria-label="Kind of asset">
        {KINDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      {fixed ? (
        <select value={symbol} onChange={(e) => choose(e.target.value)} className="input-primary w-auto pr-9" aria-label="Asset" required>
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
            <select value={symbol} onChange={(e) => choose(e.target.value)} className="input-primary w-full pr-9" aria-label="Search results">
              {found.map((f) => <option key={f.symbol} value={f.symbol}>{f.name}</option>)}
            </select>
          ) : <p className="w-full text-sm text-muted-foreground">Nothing found.</p>)}
        </>
      )}
    </div>
  );
}
