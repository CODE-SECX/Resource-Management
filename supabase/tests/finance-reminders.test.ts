// Trigger logic, then the real finance-market and finance-daily functions against the real schema
// (PGlite), with every outside service mocked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from './db';
import { SERVICE, testClient } from './postgrest';
import { evaluate, targetFromPercent, type TriggerInput } from '../functions/_shared/financeTriggers';
import { ownedBy } from '../functions/_shared/financeDb';
import { istDate } from '../functions/_shared/financeAi';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const SECRET = 'a-long-cron-secret-for-tests';
const CANARY = 'ZZCANARY';

const base: TriggerInput = { trigger_type: 'price', trigger_date: null, baseline_price: 100, baseline_date: '2026-12-01', target_price: 110, percent: null, direction: 'above' };
const p = (date: string, price: number) => ({ date, price, source: 'test' });

describe('triggers', () => {
  it('fires a date on the day and after, not before', () => {
    const r: TriggerInput = { ...base, trigger_type: 'date', trigger_date: '2026-12-10' };
    expect(evaluate(r, [], '2026-12-09').reason).toBeUndefined();
    expect(evaluate(r, [], '2026-12-10').reason).toMatch(/arrived/);
    expect(evaluate(r, [], '2027-01-05').reason).toBeDefined();
  });

  it('fires on the first price reaching the target, even if it later falls back', () => {
    const out = evaluate(base, [p('2026-12-08', 96), p('2026-12-03', 110), p('2026-12-05', 120)], '2026-12-09');
    expect(out.reason).toContain('2026-12-03');
    expect(out.reason).toContain('+10.00%');
    expect(evaluate(base, [p('2026-12-08', 109.99)], '2026-12-09')).toEqual({});
  });

  it('works downwards, and with a % change', () => {
    const down: TriggerInput = { ...base, target_price: 90, direction: 'below' };
    expect(evaluate(down, [p('2026-12-02', 90)], '2026-12-03').reason).toMatch(/at or below/);
    expect(evaluate(down, [p('2026-12-02', 91)], '2026-12-03').reason).toBeUndefined();
    expect(targetFromPercent(100, 10)).toBe(110);
    expect(targetFromPercent(200, -5)).toBe(190);
  });

  it('never fires on missing, old or future data, and says why', () => {
    expect(evaluate(base, [], '2026-12-20').note).toMatch(/No price data since 2026-12-01/);
    expect(evaluate(base, [p('2026-11-20', 500)], '2026-12-20').reason).toBeUndefined(); // before the baseline
    expect(evaluate(base, [p('2026-12-05', 101)], '2026-12-20').note).toMatch(/No price newer than 2026-12-05/);
    expect(evaluate(base, [p('2027-01-01', 500)], '2026-12-02').reason).toBeUndefined(); // after "today"
  });
});

type Handler = (req: Request) => Promise<Response>;
const handlers: Handler[] = [];
let db: Db;
let nav: Record<string, number> = {};
let marketDown = false;
let news: { title: string; url: string; content: string }[] = [];
let verdict: unknown = { happened: false };
let sent: string[] = [];
const env: Record<string, string> = {};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { handlers.push(h); } });
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  sent.push(`${url} ${init?.body ?? ''}`);
  if (url.includes('api.mfapi.in')) {
    if (marketDown) return reply({}, 500);
    const data = Object.entries(nav).map(([date, v]) => ({ date: date.split('-').reverse().join('-'), nav: String(v) }));
    return reply({ meta: { scheme_name: url.includes('/999999') ? '' : 'Test Flexi Cap Fund' }, data });
  }
  if (url.includes('tavily')) return reply({ results: news });
  return reply({ candidates: [{ content: { parts: [{ text: JSON.stringify(verdict) }] } }] });
});

const [market, daily] = [0, 1];
beforeAll(async () => {
  Object.assign(env, { GEMINI_API_KEY: 'k', TAVILY_API_KEY: 'k', SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc' });
  await import('../functions/finance-market/index.ts');
  await import('../functions/finance-daily/index.ts');
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
  await db.admin(`INSERT INTO resources (user_id, title) VALUES ('${ALICE}', '${CANARY} rate cut')`);
});

const tables: string[] = [];
beforeEach(async () => {
  for (const t of ['finance_reminders', 'finance_assets', 'finance_job_runs']) await db.admin(`DELETE FROM ${t}`);
  const spy = (user: string) => {
    const client = testClient(db, user);
    return { ...client, from: (t: string) => { tables.push(t); return client.from(t); } };
  };
  globalThis.__clientFor = (auth) => spy(auth.replace(/^Bearer /, ''));
  globalThis.__serviceClient = () => spy(SERVICE);
  tables.length = 0;
  nav = { [istDate()]: 100 };
  marketDown = false;
  news = [];
  verdict = { happened: false };
  sent = [];
  env.FINANCE_CRON_SECRET = SECRET;
});

async function call(body: unknown, user = ALICE) {
  const res = await handlers[market](new Request('http://fn', { method: 'POST', headers: { Authorization: `Bearer ${user}` }, body: JSON.stringify(body) }));
  return { http: res.status, ...(await res.json()) };
}
const runDaily = async (secret = SECRET) => (await handlers[daily](new Request('http://fn', { method: 'POST', headers: { 'x-cron-secret': secret } }))).status;
const fund = (title: string, extra: Record<string, unknown> = {}, user = ALICE) =>
  call({ action: 'create', title, trigger_type: 'percent', kind: 'mutual_fund', symbol: '122639', percent: 10, ...extra }, user);
type Row = Record<string, unknown>;
const mine = (user = ALICE) => db.as<Row>(user, 'SELECT * FROM finance_reminders ORDER BY title');
const act = (id: unknown, action: string, until: string | null = null, user = ALICE) =>
  db.as(user, 'SELECT finance_reminder_action($1, $2, $3)', [id, action, until]);

describe('creating', () => {
  it('takes the starting price from the source, not from the request', async () => {
    expect((await fund('Buy fund', { baseline_price: 1, price: 1 })).http).toBe(200);
    const [r] = await mine();
    expect(r).toMatchObject({ baseline_price: 100, target_price: 110, direction: 'above', status: 'waiting' });
    expect(await db.as(ALICE, 'SELECT price, source FROM finance_prices')).toEqual([{ price: 100, source: 'mfapi.in' }]);
  });

  it('refuses unknown assets, missing data and past dates', async () => {
    expect((await fund('x', { symbol: '999999' })).http).toBe(502);
    nav = {};
    expect((await fund('x')).error).toMatch(/no recent price/);
    expect((await call({ action: 'create', title: 'x', trigger_type: 'date', trigger_date: '2020-01-01' })).http).toBe(400);
    expect((await fund('x', { symbol: '1; drop' })).http).toBe(502);
    expect(await mine()).toHaveLength(0);
  });

  it('does not let users write prices or results directly', async () => {
    await fund('Buy fund');
    const [r] = await mine();
    await db.as(ALICE, `UPDATE finance_reminders SET status = 'ready', baseline_price = 1`);
    await db.as(ALICE, `UPDATE finance_prices SET price = 999`);
    expect((await mine())[0]).toMatchObject({ status: 'waiting', baseline_price: 100 });
    expect(await db.as(ALICE, 'SELECT price FROM finance_prices')).toEqual([{ price: 100 }]);
    await expect(db.as(ALICE, `INSERT INTO finance_prices (asset_id, user_id, price_date, price, source) VALUES ($1, $2, '2026-01-01', 5, 'me')`, [r.asset_id, ALICE])).rejects.toThrow();
    await expect(db.as(ALICE, `INSERT INTO finance_reminders (user_id, title, trigger_type) VALUES ($1, 'x', 'none')`, [ALICE])).rejects.toThrow();
  });
});

describe('daily job', () => {
  it('needs the secret', async () => {
    expect(await runDaily('wrong')).toBe(401);
    env.FINANCE_CRON_SECRET = '';
    expect(await runDaily('')).toBe(503);
  });

  it('fires price and date reminders for each user, with the reason', async () => {
    await fund('Alice fund');
    await fund('Bob fund', { percent: 50 }, BOB);
    await call({ action: 'create', title: 'Today', trigger_type: 'date', trigger_date: istDate() });
    nav = { [istDate()]: 112 };
    expect(await runDaily()).toBe(202);
    const rows = await mine();
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready']);
    expect(rows[0].reason).toMatch(/₹112 .*mfapi\.in/);
    expect((await mine(BOB))[0].status).toBe('waiting');
    expect(await db.as(ALICE, 'SELECT triggered, errors FROM finance_job_runs WHERE NOT manual')).toEqual([{ triggered: 2, errors: '' }]);
  });

  it('keeps waiting and explains when the source is down', async () => {
    await fund('Fund');
    marketDown = true;
    await runDaily();
    expect((await mine())[0]).toMatchObject({ status: 'waiting', check_note: 'mfapi.in returned an error (500)' });
  });

  it('asks the user to confirm an event, with the search’s own link', async () => {
    await call({ action: 'create', title: 'Debt funds', trigger_type: 'event', event_text: 'The RBI cuts the repo rate' });
    news = [{ title: 'RBI cuts rate', url: 'https://news.example/a', content: 'The RBI cut the repo rate today.' }];
    verdict = { happened: true, result: 1, why: 'The RBI cut it by 75 points.' };
    await runDaily();
    const [r] = await mine();
    expect(r).toMatchObject({ status: 'confirm', reason_url: 'https://news.example/a', reason_title: 'RBI cuts rate' });
    expect(r.reason).not.toMatch(/75/); // a figure the article doesn't contain is dropped
    expect(sent.join()).not.toContain(CANARY);

    await act(r.id, 'reject');
    expect((await mine())[0]).toMatchObject({ status: 'waiting', reason_url: null });
    await db.admin('UPDATE finance_reminders SET last_checked_at = NULL');
    await runDaily();
    expect((await mine())[0].status).toBe('waiting'); // the rejected page isn't offered again
  });

  it('ignores a pick the search did not return', async () => {
    await call({ action: 'create', title: 'x', trigger_type: 'event', event_text: 'Something specific happens' });
    news = [{ title: 'n', url: 'https://news.example/b', content: 'c' }];
    verdict = { happened: true, result: 7 };
    await runDaily();
    expect((await mine())[0].status).toBe('waiting');
  });
});

describe('actions', () => {
  it('snoozes, finishes and deletes only the owner’s reminders', async () => {
    await call({ action: 'create', title: 'Today', trigger_type: 'date', trigger_date: istDate() });
    await runDaily();
    const [r] = await mine();
    await expect(act(r.id, 'done', null, BOB)).rejects.toThrow(/not found/);
    await expect(act(r.id, 'snooze', '2020-01-01')).rejects.toThrow(/later date/);
    await expect(act(r.id, 'confirm')).rejects.toThrow(/not available/);
    await act(r.id, 'snooze', '2099-01-01');
    await act(r.id, 'done');
    expect((await mine())[0]).toMatchObject({ status: 'done', snoozed_until: null });
    await db.as(BOB, 'DELETE FROM finance_reminders');
    expect(await mine()).toHaveLength(1);
    await db.as(ALICE, 'DELETE FROM finance_reminders');
    expect(await mine()).toHaveLength(0);
  });
});

describe('isolation', () => {
  it('only touches finance tables', async () => {
    await fund('Fund');
    await call({ action: 'check' });
    await runDaily();
    expect(tables.length).toBeGreaterThan(5);
    expect(tables.filter((t) => !t.startsWith('finance_'))).toEqual([]);
    expect(() => ownedBy(testClient(db, SERVICE) as never, ALICE).from('resources')).toThrow(/may not/);
  });

  it('pins the service role to one user', async () => {
    await fund('Bob fund', {}, BOB);
    const asAlice = ownedBy(testClient(db, SERVICE) as never, ALICE);
    expect((await asAlice.from('finance_reminders').select('*')).data).toEqual([]);
    await asAlice.from('finance_reminders').update({ title: 'taken' }).eq('status', 'waiting');
    expect((await mine(BOB))[0].title).toBe('Bob fund');
  });
});
