// Client side of "pick up later". Reading is direct (RLS); every write goes through the server.
import { AiError, callAi } from './ai';
import { supabase } from './supabase';
import { today } from './financeCore';

export type AssetKind = 'mutual_fund' | 'currency' | 'crypto' | 'metal';
export type TriggerType = 'none' | 'date' | 'price' | 'percent' | 'event';

export interface Reminder {
  id: string;
  title: string;
  note: string;
  trigger_type: TriggerType;
  trigger_date: string | null;
  asset_id: string | null;
  baseline_price: number | null;
  baseline_date: string | null;
  target_price: number | null;
  percent: number | null;
  direction: 'above' | 'below' | null;
  event_text: string | null;
  status: 'waiting' | 'confirm' | 'ready' | 'done';
  reason: string;
  reason_url: string | null;
  reason_title: string | null;
  reason_at: string | null;
  snoozed_until: string | null;
  check_note: string;
  last_checked_at: string | null;
}
export interface Asset { id: string; name: string; unit: string; source: string }
export interface Price { asset_id: string; price_date: string; price: number; source: string; fetched_at: string }
export interface JobRun { manual: boolean; errors: string; ran_at: string }

export async function getReminderData() {
  const [reminders, assets, prices, runs] = await Promise.all([
    supabase.from('finance_reminders').select('*').order('created_at', { ascending: false }).limit(500),
    supabase.from('finance_assets').select('id, name, unit, source').limit(500),
    supabase.from('finance_prices').select('asset_id, price_date, price, source, fetched_at').order('price_date', { ascending: false }).limit(1000),
    supabase.from('finance_job_runs').select('manual, errors, ran_at').eq('manual', false).order('ran_at', { ascending: false }).limit(1),
  ]);
  const error = reminders.error || assets.error || prices.error || runs.error;
  if (error) throw error;
  return {
    reminders: (reminders.data ?? []) as Reminder[],
    assets: (assets.data ?? []) as Asset[],
    prices: (prices.data ?? []) as Price[],
    lastDaily: ((runs.data ?? [])[0] ?? null) as JobRun | null,
  };
}
export type ReminderData = Awaited<ReturnType<typeof getReminderData>>;

/** Shown in "Ready for you": fired or awaiting confirmation, and not snoozed past today. */
export const isReady = (r: Reminder, on = today()) =>
  r.status === 'confirm' || (r.status === 'ready' && (!r.snoozed_until || r.snoozed_until <= on));

export interface NewReminder {
  title: string;
  note: string;
  trigger_type: TriggerType;
  trigger_date?: string;
  kind?: AssetKind;
  symbol?: string;
  target_price?: number;
  percent?: number;
  event_text?: string;
}

const market = <T>(body: Record<string, unknown>) => callAi<T>(body, 'finance-market');
export const createReminder = (reminder: NewReminder) => market<{ ok: true; id: string }>({ action: 'create', ...reminder });
export const searchAssets = (kind: AssetKind, query: string) => market<{ results: { symbol: string; name: string }[] }>({ action: 'search', kind, query });
export const checkNow = () => market<{ checked: number; triggered: number; errors: string }>({ action: 'check' });

export interface AssetChoice { kind: AssetKind; symbol: string }
export const NO_ASSET: AssetChoice = { kind: 'mutual_fund', symbol: '' };

export interface NewPrediction {
  kind: AssetKind;
  symbol: string;
  target_type: 'percent' | 'price';
  percent?: number;
  target_price?: number;
  due_date: string;
  note_id: string | null;
  made_by: 'me' | 'ai';
  confidence?: number;
  reasoning?: string;
}
export const createPrediction = (prediction: NewPrediction) => market<{ ok: true; id: string }>({ action: 'predict', ...prediction });

export const writeReview = (call_id: string) => market<{ ok: true }>({ action: 'review', call_id });

/** The server's own message where it sent one. */
export const marketError = (e: unknown, fallback: string) =>
  e instanceof AiError && e.message !== 'AI request failed' ? e.message : `${fallback} Check that the finance-market function is deployed.`;

export async function reminderAction(id: string, action: 'done' | 'snooze' | 'confirm' | 'reject', until?: string) {
  const { error } = await supabase.rpc('finance_reminder_action', { p_id: id, p_action: action, p_until: until ?? null });
  if (error) throw error;
}
export async function deleteReminder(id: string) {
  const { error } = await supabase.from('finance_reminders').delete().eq('id', id);
  if (error) throw error;
}
