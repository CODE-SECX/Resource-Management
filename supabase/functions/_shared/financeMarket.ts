// Market data for Finance. Every price comes from one of these sources, in INR, with its date.
//   mutual_fund  mfapi.in (NAVs published by AMFI)
//   currency     Frankfurter (daily reference rates)
//   crypto       CoinGecko
//   metal        metals.dev international spot, per gram (excludes Indian duty and GST)
import { istDate } from './financeAi.ts';

export type AssetKind = 'mutual_fund' | 'currency' | 'crypto' | 'metal';
export interface AssetInfo { kind: AssetKind; symbol: string; name: string; unit: string; source: string }
export interface PricePoint { date: string; price: number; sourceTime: string | null }

export class MarketError extends Error {}

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'SGD', 'HKD', 'CNY', 'NZD', 'SEK', 'NOK', 'DKK', 'ZAR', 'THB', 'MYR', 'IDR', 'KRW', 'BRL', 'MXN'];
const SYMBOL: Record<AssetKind, RegExp> = {
  mutual_fund: /^\d{3,9}$/,
  currency: new RegExp(`^(${CURRENCIES.join('|')})$`),
  crypto: /^[a-z0-9-]{1,80}$/,
  metal: /^(gold|silver)$/,
};
export const SOURCES: Record<AssetKind, string> = {
  mutual_fund: 'mfapi.in', currency: 'frankfurter.dev', crypto: 'coingecko.com', metal: 'metals.dev',
};

async function getJson(url: string, source: string, headers: Record<string, string> = {}): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new MarketError(`${source} did not respond`);
  }
  if (!res.ok) throw new MarketError(res.status === 429 ? `${source} rate limit reached` : `${source} returned an error (${res.status})`);
  try {
    return await res.json();
  } catch {
    throw new MarketError(`${source} returned an unreadable reply`);
  }
}

const coingeckoHeaders = (): Record<string, string> => {
  const key = Deno.env.get('COINGECKO_API_KEY');
  return key ? { 'x-cg-demo-api-key': key } : {};
};

const point = (date: string, price: unknown, sourceTime: string | null = null): PricePoint[] => {
  const n = Number(price);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(n) && n > 0 ? [{ date, price: n, sourceTime }] : [];
};

/** Funds and coins matching `query`; currencies and metals are fixed lists in the app. */
export async function searchAssets(kind: string, query: string): Promise<{ symbol: string; name: string }[]> {
  const q = encodeURIComponent(query.trim().slice(0, 100));
  if (!q) return [];
  if (kind === 'mutual_fund') {
    const found = await getJson(`https://api.mfapi.in/mf/search?q=${q}`, SOURCES.mutual_fund);
    return (Array.isArray(found) ? found : []).slice(0, 25).map((f) => ({ symbol: String(f.schemeCode), name: String(f.schemeName) }));
  }
  if (kind === 'crypto') {
    const found = await getJson(`https://api.coingecko.com/api/v3/search?query=${q}`, SOURCES.crypto, coingeckoHeaders());
    return (found?.coins ?? []).slice(0, 15).map((c: { id: string; name: string; symbol: string }) => ({ symbol: c.id, name: `${c.name} (${c.symbol})` }));
  }
  throw new MarketError('Nothing to search for this kind of asset');
}

/** Looks the asset up, so its name and unit never come from the browser. */
export async function describeAsset(kind: string, symbol: string): Promise<AssetInfo> {
  const k = kind as AssetKind;
  if (!SYMBOL[k]?.test(symbol)) throw new MarketError('Unknown asset');
  const info = (name: string, unit: string) => ({ kind: k, symbol, name, unit, source: SOURCES[k] });
  if (k === 'currency') return info(`${symbol}/INR`, `per 1 ${symbol}`);
  if (k === 'metal') return info(`${symbol === 'gold' ? 'Gold' : 'Silver'} (international spot)`, 'per gram, without Indian duty or GST');
  if (k === 'mutual_fund') {
    const name = (await getJson(`https://api.mfapi.in/mf/${symbol}/latest`, SOURCES[k]))?.meta?.scheme_name;
    if (!name) throw new MarketError('No mutual fund with that code');
    return info(name, 'NAV per unit');
  }
  const found = await getJson(`https://api.coingecko.com/api/v3/search?query=${symbol}`, SOURCES[k], coingeckoHeaders());
  const coin = (found?.coins ?? []).find((c: { id: string }) => c.id === symbol);
  if (!coin) throw new MarketError('No coin with that id');
  return info(`${coin.name} (${coin.symbol})`, 'per coin');
}

/**
 * Prices from `since` (YYYY-MM-DD) to today, oldest first. Funds and currencies give daily history;
 * crypto and metals only the latest price. An empty list means the source has nothing.
 * `cache` lets one run share a reply, e.g. one metals.dev call serves gold and silver.
 */
export async function fetchPrices(kind: AssetKind, symbol: string, since: string, cache: Map<string, Promise<unknown>>): Promise<PricePoint[]> {
  if (!SYMBOL[kind]?.test(symbol)) throw new MarketError('Unknown asset');
  const source = SOURCES[kind];
  const get = (url: string, headers?: Record<string, string>) => {
    if (!cache.has(url)) cache.set(url, getJson(url, source, headers));
    return cache.get(url) as Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const today = istDate();
  let points: PricePoint[] = [];
  if (kind === 'mutual_fund') {
    const body = await get(`https://api.mfapi.in/mf/${symbol}?startDate=${since}&endDate=${today}`);
    points = (body?.data ?? []).flatMap((d: { date: string; nav: string }) => point(d.date.split('-').reverse().join('-'), d.nav));
  } else if (kind === 'currency') {
    const body = await get(`https://api.frankfurter.dev/v1/${since}..?base=${symbol}&symbols=INR`);
    points = Object.entries((body?.rates ?? {}) as Record<string, { INR?: number }>).flatMap(([date, r]) => point(date, r.INR));
  } else if (kind === 'crypto') {
    const body = await get(`https://api.coingecko.com/api/v3/simple/price?ids=${symbol}&vs_currencies=inr&include_last_updated_at=true`, coingeckoHeaders());
    const coin = body?.[symbol];
    if (coin?.last_updated_at) {
      const at = new Date(coin.last_updated_at * 1000).toISOString();
      points = point(istDate(at), coin.inr, at);
    }
  } else {
    const key = Deno.env.get('METALS_DEV_API_KEY');
    if (!key) throw new MarketError('Gold and silver prices are not set up (METALS_DEV_API_KEY)');
    const body = await get(`https://api.metals.dev/v1/latest?api_key=${encodeURIComponent(key)}&currency=INR&unit=g`);
    if (body?.status !== 'success' || body.currency !== 'INR' || body.unit !== 'g') {
      throw new MarketError(`metals.dev: ${body?.error_message ?? 'unexpected reply'}`);
    }
    const at = body.timestamps?.metal;
    if (at) points = point(istDate(at), body.metals?.[symbol], new Date(at).toISOString());
  }
  return points.sort((a, b) => a.date.localeCompare(b.date));
}
