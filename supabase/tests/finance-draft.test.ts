// "Add with AI": the checks on drafts and links, then the real finance-ai function against the real
// schema (PGlite) with the model mocked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from './db';
import { testClient } from './postgrest';
import {
  checkLink, cleanDraft, draftRecords, missingForPrediction, missingForReading, missingForReminder, similarNotes, type DraftContext,
} from '../functions/_shared/financeDraft';
import type { Note } from '../functions/_shared/financeCore';

const note = (id: string, title: string, extra: Partial<Note> = {}): Note => ({
  id, kind: 'concept', title, summary: '', topic: '', source: '', happened_on: null, sections: {}, body_text: '', created_at: '', updated_at: '', ...extra,
});
const INPUT = 'Gold gets volatile when the stock market slows, because investors look for safety. I think gold will rise 3% in the next month, I am 60% sure. CPI is 4.2 today.';
const context = (extra: Partial<DraftContext> = {}): DraftContext => ({
  input: INPUT, today: '2026-12-29', notes: [note('g', 'Gold', { summary: 'A metal' })], links: [], indicators: [{ id: 'i', name: 'CPI', unit: '%', readings: [] }], ...extra,
});
const clean = (raw: Record<string, unknown>, ctx = context()) => cleanDraft(raw, ctx, draftRecords(ctx).aliases);
const slowdown = { key: 'D1', kind: 'concept', title: 'Stock market slowdown' };

describe('cleaning a draft', () => {
  it('adds to an existing note instead of creating a second one, and links to it', () => {
    const d = clean({
      notes: [slowdown, { key: 'D2', kind: 'concept', title: 'gold', sections: [{ key: 'how', text: 'Investors look for safety.' }] }],
      links: [{ from: 'D1', to: 'D2', effect: 'affects', quote: 'Gold gets volatile when the stock market slows' }],
    });
    expect(d.notes.map((n) => n.title)).toEqual(['Stock market slowdown']);
    expect(d.additions).toEqual([{ noteId: 'g', field: 'how', text: 'Investors look for safety.' }]);
    expect(d.links).toEqual([{ from: 'D1', to: 'g', effect: 'affects', quote: 'Gold gets volatile when the stock market slows' }]);
  });

  it('marks a link the text does not say as a suggestion, and drops links to nothing', () => {
    const d = clean({
      notes: [slowdown],
      links: [
        { from: 'N1', to: 'D1', effect: 'lowers', quote: 'gold pushes the market down' },
        { from: 'D1', to: 'N9', effect: 'raises' },
        { from: 'D1', to: 'D7', effect: 'raises' },
      ],
    });
    expect(d.links).toEqual([{ from: 'g', to: 'D1', effect: 'lowers', quote: '' }]);
    expect(d.warnings.join()).toMatch(/does not exist/);
  });

  it('removes figures, confidence and dates the user never gave', () => {
    const d = clean({
      notes: [{ key: 'D1', kind: 'idea', title: 'Safety', summary: 'Investors look for safety. Gold rose 25% in 2008.' }],
      predictions: [
        { mode: 'price', statement: 'Gold rises', assetKind: 'metal', symbol: 'Gold', targetType: 'percent', target: 3, confidence: 60, due: '2027-01-29', dueQuote: 'in the next month' },
        { mode: 'price', statement: 'Gold rises', assetKind: 'metal', symbol: 'platinum', target: 8, confidence: 85, due: '2027-06-01', dueQuote: 'by June' },
      ],
      readings: [{ indicator: 'I1', name: 'CPI', value: 4.2, date: '2026-12-29', dateQuote: 'today' }, { name: 'Repo rate', value: 6.5 }],
    });
    expect(d.notes[0].summary).toBe('Investors look for safety.');
    expect(d.predictions[0]).toMatchObject({ symbol: 'gold', target: 3, confidence: 60, due_date: '2027-01-29' });
    expect(d.predictions[1]).toMatchObject({ symbol: '', target: null, confidence: null, due_date: null });
    expect(d.readings[0]).toMatchObject({ indicatorId: 'i', value: 4.2, as_of: '2026-12-29' });
    expect(d.readings[1]).toMatchObject({ indicatorId: null, value: null, as_of: null });
  });

  it('says what is still needed before saving', () => {
    const d = clean({
      predictions: [{ mode: 'price', statement: 'Gold rises', assetKind: 'metal' }],
      reminders: [{ title: 'Gold', trigger: 'date' }],
      readings: [{ name: 'CPI' }],
    });
    expect(missingForPrediction(d.predictions[0], '2026-12-29')).toEqual(['which asset', 'the target', 'a future deadline', 'how sure you are (1–99%)']);
    expect(missingForReminder(d.reminders[0], '2026-12-29')).toEqual(['a date']);
    expect(missingForReading(d.readings[0], '2026-12-29')).toEqual(['the value', 'the date it applies to']);
  });
});

describe('keeping the web of causes sound', () => {
  const name = (id: string) => id;
  const e = (from: string, to: string, effect: 'raises' | 'lowers' | 'affects') => ({ from, to, effect });

  it('refuses a second link between the same two notes', () => {
    expect(checkLink(e('a', 'b', 'raises'), [e('a', 'b', 'raises')], name).blocked).toMatch(/already linked/);
    expect(checkLink(e('a', 'b', 'lowers'), [e('a', 'b', 'raises')], name).blocked).toMatch(/a pushes up b/);
    expect(checkLink(e('a', 'a', 'raises'), [], name).blocked).toBeDefined();
  });

  it('notices a link that contradicts a longer chain', () => {
    const chain = [e('a', 'b', 'raises'), e('b', 'c', 'raises')];
    expect(checkLink(e('a', 'c', 'lowers'), chain, name).conflict).toMatch(/goes up/);
    expect(checkLink(e('a', 'c', 'raises'), chain, name)).toEqual({});
    expect(checkLink(e('a', 'c', 'affects'), chain, name)).toEqual({});
  });

  it('points out a loop', () => {
    expect(checkLink(e('c', 'a', 'raises'), [e('a', 'b', 'raises'), e('b', 'c', 'raises')], name).loop).toMatch(/loop/);
  });

  it('spots titles that may mean the same thing', () => {
    const notes = [note('1', 'Gold price'), note('2', 'Gold'), note('3', 'Bond prices'), note('4', 'Stock market')];
    expect(similarNotes('Gold prices', notes).map((n) => n.id)).toEqual(['1', '2']);
    expect(similarNotes('Stock market slowdown', notes).map((n) => n.id)).toEqual(['4']);
    expect(similarNotes('Inflation', notes)).toEqual([]);
  });
});

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
type Handler = (req: Request) => Promise<Response>;
let handler: Handler;
let db: Db;
let sent: string[] = [];
let answer: unknown;
const env: Record<string, string> = {};

vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { handler = h; } });
vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
  sent.push(String(init?.body ?? ''));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }));
});

describe('the draft action', () => {
  const tables: string[] = [];
  beforeAll(async () => {
    Object.assign(env, { GEMINI_API_KEY: 'k', SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'anon' });
    await import('../functions/finance-ai/index.ts');
    db = await createDb();
    await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
    await db.admin(`INSERT INTO finance_notes (user_id, kind, title) VALUES ('${ALICE}', 'concept', 'Gold'), ('${BOB}', 'concept', 'BOBSECRET gold')`);
    await db.admin(`INSERT INTO resources (user_id, title) VALUES ('${ALICE}', 'ZZCANARY gold')`);
  });
  beforeEach(() => {
    sent = [];
    tables.length = 0;
    answer = { notes: [slowdown], additions: [], links: [{ from: 'D1', to: 'N1', effect: 'affects' }], readings: [], predictions: [], reminders: [], questions: [] };
    globalThis.__clientFor = (auth) => {
      const client = testClient(db, auth.replace(/^Bearer /, ''));
      return { ...client, from: (t: string) => { tables.push(t); return client.from(t); } };
    };
  });

  const call = async (body: unknown) => {
    const res = await handler(new Request('http://fn', { method: 'POST', headers: { Authorization: `Bearer ${ALICE}` }, body: JSON.stringify(body) }));
    return { http: res.status, ...(await res.json()) };
  };

  it('drafts from the user’s Finance data only, and saves nothing', async () => {
    const out = await call({ action: 'draft', text: INPUT });
    expect(out.http).toBe(200);
    expect(out.notes).toHaveLength(1);
    expect(out.links).toHaveLength(1);
    expect(sent.join()).not.toMatch(/ZZCANARY|BOBSECRET/);
    expect(tables.filter((t) => !t.startsWith('finance_'))).toEqual([]);
    expect(await db.admin('SELECT * FROM finance_notes')).toHaveLength(2);
    expect(await db.admin('SELECT * FROM finance_links')).toHaveLength(0);
    expect(await db.admin('SELECT * FROM finance_ai_usage')).toHaveLength(1);
  });

  it('refuses text that is too short or too long, and respects the daily limit', async () => {
    expect((await call({ action: 'draft', text: 'gold' })).http).toBe(400);
    expect((await call({ action: 'draft', text: 'x'.repeat(4001) })).http).toBe(400);
    env.FINANCE_AI_DAILY_LIMIT = '1';
    expect((await call({ action: 'draft', text: INPUT })).http).toBe(429);
    delete env.FINANCE_AI_DAILY_LIMIT;
    expect(sent).toEqual([]);
  });
});
