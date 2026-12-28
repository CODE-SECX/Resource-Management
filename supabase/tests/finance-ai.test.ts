// The real finance-ai Edge Function against the real schema (PGlite), with Gemini mocked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from './db';
import { testClient } from './postgrest';
import { buildRecords, figures, istDate, unsupportedFigures } from '../functions/_shared/financeAi';
import { financeOnly } from '../functions/_shared/financeDb';
import type { Note } from '../functions/_shared/financeCore';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const CANARY = 'ZZCANARY';

type Handler = (req: Request) => Promise<Response>;
let handler: Handler;
let db: Db;
let tables: string[] = [];
let sent: string[] = [];
let replies: unknown[] = [];
const env: Record<string, string> = { GEMINI_API_KEY: 'test-key', SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'anon' };

vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { handler = h; } });
vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
  sent.push(init.body as string);
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(replies.shift() ?? { status: 'not_in_data', answer: '', used: [] }) }] } }],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
  }));
});

beforeAll(async () => {
  await import('../functions/finance-ai/index.ts');
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
  // Content in other sections, and another user's finance data: none of it may ever reach the model.
  await db.admin(`INSERT INTO resources (user_id, title, description) VALUES ('${ALICE}', '${CANARY} resource', '${CANARY} inflation')`);
  await db.admin(`INSERT INTO learning (user_id, title) VALUES ('${ALICE}', '${CANARY} inflation lesson')`);
  await db.as(ALICE, `INSERT INTO english_entries (kind, title) VALUES ('lesson', '${CANARY} inflation')`);
  await db.as(BOB, `INSERT INTO finance_notes (kind, title, body_text) VALUES ('concept', '${CANARY} inflation', 'private')`);
  await db.as(ALICE, `INSERT INTO finance_notes (kind, title, summary) VALUES ('concept', 'Inflation', 'Money buying less over time.')`);
  const [{ id }] = await db.as<{ id: string }>(ALICE, `INSERT INTO finance_indicators (name, unit) VALUES ('CPI', '%') RETURNING id`);
  await db.as(ALICE, `INSERT INTO finance_readings (indicator_id, as_of, value) VALUES ($1, '2026-08-01', 5.4), ($1, '2026-11-01', 4.2)`, [id]);
});

beforeEach(async () => {
  tables = [];
  sent = [];
  replies = [];
  delete env.FINANCE_AI_DAILY_LIMIT;
  await db.admin('DELETE FROM finance_ai_usage');
  globalThis.__clientFor = (auth: string) => {
    const client = testClient(db, auth.replace(/^Bearer /, ''));
    return { ...client, from: (t: string) => { tables.push(t); return client.from(t); } };
  };
});

async function ask(question: string, user = ALICE) {
  const res = await handler(new Request('http://fn', { method: 'POST', headers: { Authorization: `Bearer ${user}` }, body: JSON.stringify({ question }) }));
  return { http: res.status, ...(await res.json()) };
}

/** The alias the model was given for the record with this title or name. */
const aliasOf = (title: string) => JSON.parse(sent[0]).contents.at(-1).parts[0].text.match(new RegExp(`"id":"(\\w+)"[^\\n]*"(?:title|name)":"${title}"`))![1];
const answered = (answer: string, ...used: string[]) => ({ status: 'answered', answer, used });

describe('isolation', () => {
  it('only reads finance tables, and nothing from elsewhere reaches the model', async () => {
    await ask(`Tell me about ${'inflation'}`);
    expect(tables.length).toBeGreaterThan(0);
    expect(tables.filter((t) => !t.startsWith('finance_'))).toEqual([]);
    expect(sent.join()).toContain('Money buying less');
    expect(sent.join()).not.toContain(CANARY);
  });

  it('refuses other tables, joins and database functions in code', () => {
    const guarded = financeOnly(testClient(db, ALICE) as never);
    for (const table of ['resources', 'learning', 'english_entries', 'content_embeddings', 'finance_notes; drop']) {
      expect(() => guarded.from(table)).toThrow(/may not/);
    }
    expect(() => guarded.from('finance_notes').select('*, resources(title)')).toThrow(/may not/);
    expect('rpc' in guarded).toBe(false);
  });
});

describe('answers', () => {
  it('returns a grounded answer with the records it used, and logs usage', async () => {
    replies = [{ status: 'not_in_data', answer: '', used: [] }];
    await ask('CPI');
    const cpi = aliasOf('CPI');
    replies = [answered('CPI was 4.2% on 1 Nov 2026, a change of -1.2 since 1 August 2026.', cpi)];
    const res = await ask('What is CPI now?');
    expect(res.http).toBe(200);
    expect(res.answer).toContain('4.2%');
    expect(res.sources).toEqual([expect.objectContaining({ type: 'indicator', title: 'CPI' })]);
    expect(await db.admin('SELECT input_tokens, output_tokens FROM finance_ai_usage LIMIT 1')).toEqual([{ input_tokens: 100, output_tokens: 20 }]);
  });

  it('retries, then withholds an answer with an invented figure', async () => {
    await ask('CPI');
    const cpi = aliasOf('CPI');
    sent = [];
    replies = [answered('CPI averaged 4.8%.', cpi), answered('CPI will be 3.9%.', cpi)];
    const res = await ask('What is the average?');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('not in the records: 4.8');
    expect(res.http).toBe(200);
    expect(res.answer).not.toMatch(/4\.8|3\.9/);
    expect((res as unknown as { sources: unknown[] }).sources).toHaveLength(1);
  });

  it('replaces the model’s text when it is off topic, unsure or cites nothing', async () => {
    replies = [{ status: 'out_of_scope', answer: 'Here is a recipe', used: [] }];
    expect((await ask('A recipe?')).answer).toMatch(/only help with what is in your Finance/);
    replies = [answered('Gold is doing well.')];
    expect((await ask('Gold?')).answer).toMatch(/doesn’t cover that/);
    replies = [answered('Gold is doing well.', 'N99')];
    expect((await ask('Gold?')).answer).toMatch(/doesn’t cover that/);
  });

  it('does not call the model when the user has no finance data', async () => {
    await db.admin(`INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-00000000000c') ON CONFLICT DO NOTHING`);
    const res = await ask('Anything?', '00000000-0000-0000-0000-00000000000c');
    expect(res.answer).toMatch(/nothing in your Finance section/);
    expect(sent).toHaveLength(0);
  });

  it('enforces the daily limit, which the user cannot reset', async () => {
    env.FINANCE_AI_DAILY_LIMIT = '1';
    expect((await ask('CPI')).http).toBe(200);
    await db.as(ALICE, 'DELETE FROM finance_ai_usage');
    expect((await ask('CPI')).http).toBe(429);
  });
});

describe('figure check', () => {
  const source = '{"value":4.2,"on":"1 Nov 2026","amount":"1,50,000","title":"2008 crisis"}';

  it('accepts the same figures and dates written differently', () => {
    expect(unsupportedFigures('1. It was 4.20% on November 1, 2026 (Nov 2026).\n2. ₹150,000 after 2008.', [source])).toEqual([]);
    expect(unsupportedFigures('- on 1st November 2026 [N1]', [source], ['N1'])).toEqual([]);
  });

  it('rejects anything new, including wrong dates and record ids used as numbers', () => {
    expect(unsupportedFigures('About 4% or 12.5', [source])).toEqual(['4', '12.5']);
    expect(unsupportedFigures('on 2 Nov 2026', [source])).toEqual(['2 Nov 2026']);
    expect(unsupportedFigures('rose 7 points', ['{"id":"N7"}'], ['N7'])).toEqual(['7']);
    expect(figures('no numbers here, may be later')).toEqual([]);
  });
});

describe('records', () => {
  it('uses Indian dates and keeps the most relevant notes when they do not all fit', () => {
    expect(istDate('2026-12-31T20:00:00Z')).toBe('2027-01-01');
    const note = (i: number, title: string) => ({ id: `n${i}`, kind: 'concept', title, summary: '', topic: '', source: '', happened_on: null, body_text: 'x'.repeat(3000), updated_at: '2026-01-01' }) as Note;
    const notes = [...Array.from({ length: 30 }, (_, i) => note(i, `Filler ${i}`)), note(99, 'Duration risk')];
    const { records, omittedNotes } = buildRecords({ notes, links: [], calls: [], indicators: [] }, 'what is duration', '2026-12-28');
    expect(records[0].title).toBe('Duration risk');
    expect(omittedNotes).toBeGreaterThan(0);
    expect(records.length + omittedNotes).toBe(31);
  });
});
