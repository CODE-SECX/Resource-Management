// Hit/miss rules, then saving and checking predictions through the real functions against the real
// schema (PGlite), with every outside service mocked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from './db';
import { SERVICE, testClient } from './postgrest';
import { judgePrediction, addDays, type PredictionInput } from '../functions/_shared/financeTriggers';
import { buildRecords, istDate } from '../functions/_shared/financeAi';
import { isDue, isNewResult, scorecard, type Call } from '../../src/lib/financeCore';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const SECRET = 'a-long-cron-secret-for-tests';
const CANARY = 'ZZCANARY';

const base: PredictionInput = { start_price: 100, start_date: '2026-03-02', target_price: 110, direction: 'above', due_date: '2026-03-20', made_on: '2026-03-02' };
const p = (date: string, price: number) => ({ date, price, source: 'test' });
/** A price on every day of March from the 3rd to `to`. */
const daily = (to: number, price = 101) => Array.from({ length: to - 2 }, (_, i) => p(`2026-03-${String(i + 3).padStart(2, '0')}`, price));
const judge = (prices: ReturnType<typeof p>[], today: string, extra: Partial<PredictionInput> = {}, failed = false) =>
  judgePrediction({ ...base, ...extra }, prices, today, 4, failed);

describe('hit or miss', () => {
  it('is a hit on the first price reaching the target, even if it falls back', () => {
    const out = judge([p('2026-03-05', 104), p('2026-03-09', 110), p('2026-03-10', 130), p('2026-03-11', 90)], '2026-03-12');
    expect(out).toMatchObject({ outcome: 'right', result: { price: 110, date: '2026-03-09' }, progress: 100 });
  });

  it('works downwards', () => {
    const down = { target_price: 90, direction: 'below' as const };
    expect(judge([p('2026-03-05', 89)], '2026-03-06', down).outcome).toBe('right');
    expect(judge([p('2026-03-05', 95)], '2026-03-06', down)).toMatchObject({ progress: 50, closest: { price: 95 } });
  });

  it('stays open until the deadline has passed, recording how close it got', () => {
    const out = judge([p('2026-03-05', 106), p('2026-03-06', 98)], '2026-03-07');
    expect(out.outcome).toBeUndefined();
    expect(out).toMatchObject({ progress: 60, closest: { price: 106, date: '2026-03-05' } });
    expect(judge(daily(20), '2026-03-20').outcome).toBeUndefined(); // the deadline day itself
  });

  it('counts the deadline day, and nothing after it', () => {
    expect(judge([...daily(19), p('2026-03-20', 110)], '2026-03-21').outcome).toBe('right');
    const late = judge([...daily(20), p('2026-03-21', 150)], '2026-03-21');
    expect(late).toMatchObject({ outcome: 'wrong', result: { price: 101, date: '2026-03-20' }, progress: 10 });
  });

  it('never counts a price from before it was made, even one published late', () => {
    const out = judge([p('2026-03-02', 200), p('2026-03-03', 200)], '2026-03-06', { start_date: '2026-03-01', made_on: '2026-03-04' });
    expect(out.outcome).toBeUndefined();
  });

  it('waits a few days for the last prices before calling it missed', () => {
    expect(judge(daily(19), '2026-03-21').note).toMatch(/Waiting/);
    expect(judge(daily(19), '2026-03-25').outcome).toBe('wrong');
  });

  it('is unverifiable, not missed, when data has gaps', () => {
    const gap = judge([p('2026-03-03', 101), p('2026-03-20', 102)], '2026-03-21');
    expect(gap.outcome).toBe('void');
    expect(gap.note).toMatch(/between 2026-03-03 and 2026-03-20/);
    expect(gap.progress).toBe(20);
    expect(judge([], '2026-04-01')).toMatchObject({ outcome: 'void' });
    expect(judge(daily(10), '2026-04-01').outcome).toBe('void'); // stopped before the deadline
  });

  it('does not close while a fetch is failing, but gives up after two weeks', () => {
    expect(judge(daily(12), '2026-03-26', {}, true).outcome).toBeUndefined();
    expect(judge(daily(12), '2026-04-10', {}, true).outcome).toBe('void');
  });

  it('says when an open prediction has no recent price', () => {
    expect(judge([], '2026-03-15').note).toMatch(/No price newer/);
  });
});

type Handler = (req: Request) => Promise<Response>;
const handlers: Handler[] = [];
let db: Db;
let nav: Record<string, number> = {};
let marketDown = false;
let answers: unknown[] = [];
let sent: string[] = [];
const env: Record<string, string> = {};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { handlers.push(h); } });
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  sent.push(`${url} ${init?.body ?? ''}`);
  if (url.includes('api.mfapi.in')) {
    if (marketDown) return reply({}, 500);
    const data = Object.entries(nav).map(([date, v]) => ({ date: date.split('-').reverse().join('-'), nav: String(v) }));
    return reply({ meta: { scheme_name: 'Test Flexi Cap Fund' }, data });
  }
  return reply({ candidates: [{ content: { parts: [{ text: JSON.stringify(answers.shift() ?? {}) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
});

const [market, job] = [0, 1];
beforeAll(async () => {
  Object.assign(env, { GEMINI_API_KEY: 'k', SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', FINANCE_CRON_SECRET: SECRET });
  await import('../functions/finance-market/index.ts');
  await import('../functions/finance-daily/index.ts');
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
  await db.admin(`INSERT INTO resources (user_id, title) VALUES ('${ALICE}', '${CANARY} flexi cap fund')`);
});

const tables: string[] = [];
beforeEach(async () => {
  for (const t of ['finance_calls', 'finance_reminders', 'finance_assets', 'finance_job_runs', 'finance_ai_usage', 'finance_notes']) await db.admin(`DELETE FROM ${t}`);
  const spy = (user: string) => {
    const client = testClient(db, user);
    return { ...client, from: (t: string) => { tables.push(t); return client.from(t); } };
  };
  globalThis.__clientFor = (auth) => spy(auth.replace(/^Bearer /, ''));
  globalThis.__serviceClient = () => spy(SERVICE);
  tables.length = 0;
  nav = { [istDate()]: 100 };
  marketDown = false;
  answers = [];
  sent = [];
});

async function call(body: unknown, user = ALICE) {
  const res = await handlers[market](new Request('http://fn', { method: 'POST', headers: { Authorization: `Bearer ${user}` }, body: JSON.stringify(body) }));
  return { http: res.status, ...(await res.json()) };
}
const runDaily = () => handlers[job](new Request('http://fn', { method: 'POST', headers: { 'x-cron-secret': SECRET } }));
const soon = () => addDays(istDate(), 60);
const predict = (extra: Record<string, unknown> = {}, user = ALICE) => call({
  action: 'predict', kind: 'mutual_fund', symbol: '122639', target_type: 'percent', percent: 10, due_date: soon(),
  confidence: 60, reasoning: 'Earnings are strong', made_by: 'me', ...extra,
}, user);
type Row = Record<string, unknown>;
const mine = (user = ALICE) => db.as<Row>(user, 'SELECT * FROM finance_calls ORDER BY created_at, statement');
/** Moves the saved prediction into the past, which the app itself can't do. */
async function age(days: number, due: number) {
  await db.admin('ALTER TABLE finance_calls DISABLE TRIGGER trg_finance_calls_guard');
  await db.admin(`UPDATE finance_calls SET start_date = $1, created_at = $2, due_date = $3`,
    [addDays(istDate(), -days), `${addDays(istDate(), -days)}T06:00:00Z`, addDays(istDate(), due)]);
  await db.admin('ALTER TABLE finance_calls ENABLE TRIGGER trg_finance_calls_guard');
  await db.admin('DELETE FROM finance_prices');
}
const series = (from: number, to: number, price: number) =>
  Object.fromEntries(Array.from({ length: from - to + 1 }, (_, i) => [addDays(istDate(), -(from - i)), price]));

describe('saving a prediction', () => {
  it('writes the claim, basis and starting price from the source, not from the request', async () => {
    const out = await predict({ statement: 'anything', start_price: 1, basis: 'mine', outcome: 'right' });
    expect(out.http).toBe(200);
    const [c] = await mine();
    expect(c).toMatchObject({ start_price: 100, target_price: 110, percent: 10, direction: 'above', confidence: 60, made_by: 'me', outcome: null });
    expect(c.statement).toMatch(/^Test Flexi Cap Fund will rise 10% \(to ₹110 or higher\) by \d/);
    expect(c.basis).toBe('Test Flexi Cap Fund · mfapi.in · NAV per unit · INR');
  });

  it('takes a target price, and a confidence below 50%', async () => {
    expect((await predict({ target_type: 'price', target_price: 90, confidence: 20 })).http).toBe(200);
    expect((await mine())[0]).toMatchObject({ direction: 'below', percent: -10, confidence: 20 });
  });

  it('refuses bad deadlines, confidence and missing data', async () => {
    expect((await predict({ due_date: istDate() })).http).toBe(400);
    expect((await predict({ due_date: '2099-01-01' })).error).toMatch(/two years/);
    expect((await predict({ confidence: 100 })).http).toBe(400);
    nav = {};
    expect((await predict()).error).toMatch(/no recent price/);
    expect(await mine()).toHaveLength(0);
  });

  it('cannot be written or changed directly by the user', async () => {
    await predict();
    const [c] = await mine();
    for (const change of ["outcome = 'right'", 'target_price = 100', 'start_price = 1', 'confidence = 99', 'progress = 100', "made_by = 'ai'", "lesson = 'x'"]) {
      await expect(db.as(ALICE, `UPDATE finance_calls SET ${change}`)).rejects.toThrow(/can't be edited/);
    }
    await expect(db.as(ALICE, `INSERT INTO finance_calls (statement, confidence, due_date, asset_id, basis, start_price, start_date, target_price, direction)
      VALUES ('fake', 90, '2030-01-01', $1, 'b', 1, '2026-01-01', 2, 'above')`, [c.asset_id])).rejects.toThrow(/by the server/);
    await expect(db.as(ALICE, `INSERT INTO finance_calls (statement, confidence, due_date, outcome) VALUES ('fake', 90, '2030-01-01', 'right')`)).rejects.toThrow(/by the server/);
    await expect(db.as(ALICE, `INSERT INTO finance_calls (statement, confidence, due_date, made_by) VALUES ('fake', 90, '2030-01-01', 'ai')`)).rejects.toThrow(/by the server/);
    await db.as(ALICE, `INSERT INTO finance_calls (statement, confidence, due_date, created_at) VALUES ('old', 90, '2030-01-01', '2000-01-01')`);
    expect((await mine()).every((r) => new Date(String(r.created_at)).getFullYear() > 2000)).toBe(true);
  });

  it('keeps update notes add-only and private', async () => {
    await predict();
    const [c] = await mine();
    await db.as(ALICE, `INSERT INTO finance_call_updates (call_id, body, created_at) VALUES ($1, 'Rates changed', '2000-01-01')`, [c.id]);
    await db.as(ALICE, `UPDATE finance_call_updates SET body = 'rewritten'`);
    await db.as(ALICE, `DELETE FROM finance_call_updates`);
    const [u] = await db.as<Row>(ALICE, 'SELECT * FROM finance_call_updates');
    expect(u.body).toBe('Rates changed');
    expect(new Date(String(u.created_at)).getFullYear()).toBeGreaterThan(2000);
    expect(await db.as(BOB, 'SELECT * FROM finance_call_updates')).toEqual([]);
    await expect(db.as(BOB, `INSERT INTO finance_call_updates (call_id, body) VALUES ($1, 'mine')`, [c.id])).rejects.toThrow();
    expect(await mine(BOB)).toEqual([]);
  });
});

describe('daily check', () => {
  it('closes a hit and lets only its owner dismiss it', async () => {
    await predict();
    await age(10, 30);
    nav = { ...series(10, 6, 100), [addDays(istDate(), -5)]: 111, ...series(4, 0, 100) };
    await runDaily();
    const [c] = await mine();
    expect(c).toMatchObject({ outcome: 'right', result_price: 111, progress: 110, acknowledged_at: null });
    expect(c.resolved_at).not.toBeNull();
    expect(isNewResult(c as unknown as Call)).toBe(true);
    await expect(db.as(BOB, 'SELECT finance_ack_prediction($1)', [c.id])).rejects.toThrow(/not found/);
    await db.as(ALICE, 'SELECT finance_ack_prediction($1)', [c.id]);
    expect((await mine())[0].acknowledged_at).not.toBeNull();
    // A closed prediction stays as it was.
    nav = series(10, 0, 50);
    await db.admin('DELETE FROM finance_prices');
    await runDaily();
    expect((await mine())[0]).toMatchObject({ outcome: 'right', result_price: 111 });
  });

  it('closes a miss after the deadline, with how close it got', async () => {
    await predict();
    await age(20, -6);
    nav = { ...series(20, 0, 102), [addDays(istDate(), -12)]: 107 };
    await runDaily();
    expect((await mine())[0]).toMatchObject({ outcome: 'wrong', closest_price: 107, progress: 70, result_price: 102 });
  });

  it('marks it unverifiable when the data is missing', async () => {
    await predict();
    await age(40, -16);
    nav = {};
    await runDaily();
    const [c] = await mine();
    expect(c.outcome).toBe('void');
    expect(c.check_note).toMatch(/No reliable price data/);
  });

  it('stays open and says why while the source is down', async () => {
    await predict();
    await age(20, -3);
    marketDown = true;
    await runDaily();
    expect((await mine())[0]).toMatchObject({ outcome: null });
    expect(String((await mine())[0].check_note)).toMatch(/Waiting|could not/i);
  });
});

describe('AI predictions', () => {
  const ai = (extra: Record<string, unknown> = {}) => predict({ made_by: 'ai', confidence: 99, reasoning: 'ignored', ...extra });

  it('records the AI’s confidence and reasoning against the same claim', async () => {
    await db.as(ALICE, `INSERT INTO finance_notes (kind, title, summary) VALUES ('idea', 'Flexi cap funds', 'Broad exposure')`);
    answers = [{ confidence: 30, reasoning: 'The latest price is 100 and a move to 110 is large. I put it at 30%.' }];
    expect((await ai()).http).toBe(200);
    expect((await mine())[0]).toMatchObject({ made_by: 'ai', confidence: 30, target_price: 110 });
    expect(sent.join()).toContain('Broad exposure');
    expect(sent.join()).not.toContain(CANARY);
    expect(await db.as(ALICE, 'SELECT * FROM finance_ai_usage')).toHaveLength(1);
    expect(tables.filter((t) => !t.startsWith('finance_'))).toEqual([]);
  });

  it('does not show the AI earlier predictions', async () => {
    await predict({ reasoning: 'MYSECRETVIEW' });
    sent = [];
    answers = [{ confidence: 40, reasoning: 'Little data.' }];
    await ai();
    expect(sent.join()).not.toContain('MYSECRETVIEW');
  });

  it('saves nothing if the reasoning keeps inventing figures', async () => {
    answers = [{ confidence: 50, reasoning: 'It grew 847% last year.' }, { confidence: 50, reasoning: 'It grew 847% last year.' }];
    expect((await ai()).http).toBe(422);
    expect(await mine()).toHaveLength(0);
    expect(await db.as(ALICE, 'SELECT * FROM finance_ai_usage')).toHaveLength(1);
  });

  it('respects the daily AI limit', async () => {
    env.FINANCE_AI_DAILY_LIMIT = '1';
    answers = [{ confidence: 50, reasoning: 'Little data.' }];
    expect((await ai()).http).toBe(200);
    expect((await ai()).http).toBe(429);
    delete env.FINANCE_AI_DAILY_LIMIT;
  });
});

describe('scores', () => {
  const made = (made_by: 'me' | 'ai', outcome: Call['outcome'], id: string) => ({
    id, statement: id, reasoning: '', confidence: 70, due_date: '2026-03-01', note_id: null, outcome, lesson: '',
    resolved_at: null, created_at: '2026-01-01T00:00:00Z', made_by,
  }) as Call;

  it('keeps the AI’s results out of the user’s scorecard', () => {
    const calls = [made('me', 'right', 'a'), made('ai', 'wrong', 'b'), made('ai', 'wrong', 'c')];
    const { records } = buildRecords({ notes: [], links: [], calls, indicators: [] }, 'how am I doing', '2026-12-28');
    const byId = Object.fromEntries(records.map((r) => [r.alias, JSON.parse(r.text)]));
    expect(byId.S1).toMatchObject({ totalPredictions: 1, hit: 1 });
    expect(byId.S2).toMatchObject({ predictionsMadeBy: 'AI', totalPredictions: 2, hit: 0 });
    expect(scorecard(calls).scored).toBe(3);
  });

  it('never asks the user to score a price prediction', () => {
    expect(isDue({ ...made('me', null, 'a'), asset_id: 'x' }, '2026-12-28')).toBe(false);
    expect(isDue(made('me', null, 'a'), '2026-12-28')).toBe(true);
  });
});
