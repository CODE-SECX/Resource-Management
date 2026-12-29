// The report's arithmetic, then writing reviews through the real function against the real schema
// (PGlite), with every outside service mocked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from './db';
import { SERVICE, testClient } from './postgrest';
import { breakdown, checklist, mistakesOf, repeatedMistakes, similarLessons, story, tally, type ReportAsset, type Review } from '../functions/_shared/financeReport';
import { buildRecords } from '../functions/_shared/financeAi';
import type { Call } from '../functions/_shared/financeCore';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
const CANARY = 'ZZCANARY';

const make = (id: string, outcome: Call['outcome'], extra: Partial<Call> = {}): Call => ({
  id, statement: id, reasoning: 'because', confidence: 60, due_date: '2026-03-31', note_id: null, outcome, lesson: '',
  resolved_at: '2026-04-01T00:00:00Z', created_at: '2026-03-10T06:00:00Z', made_by: 'me', ...extra,
});
const priced = (id: string, outcome: Call['outcome'], extra: Partial<Call> = {}) => make(id, outcome, {
  asset_id: 'gold', basis: 'Gold · metals.dev', start_price: 100, start_date: '2026-03-10', target_price: 110, percent: 10, direction: 'above',
  closest_price: 104, closest_date: '2026-03-20', progress: 40, result_price: 102, result_date: '2026-03-31', ...extra,
});
const assets: ReportAsset[] = [{ id: 'gold', kind: 'metal', symbol: 'gold', name: 'Gold' }, { id: 'usd', kind: 'currency', symbol: 'USD', name: 'USD/INR' }];
const review = (call_id: string, extra: Partial<Review> = {}): Review => ({
  call_id, outcome: 'wrong', reasons: [], right_points: '', wrong_points: '', next_time: [], mistakes: [], search_note: '', created_at: '', ...extra,
});

describe('hit rates', () => {
  it('counts hits out of hits and misses only, with the sample size', () => {
    const calls = [make('a', 'right'), make('b', 'wrong'), make('c', 'wrong'), make('d', 'void'), make('e', null)];
    expect(tally('x', calls)).toMatchObject({ hit: 1, missed: 2, unverifiable: 1, n: 3, avgConfidence: 60 });
    expect(tally('x', calls).hitRate).toBeCloseTo(33.33, 1);
    expect(tally('none', [make('d', 'void')])).toMatchObject({ n: 0, hitRate: null, avgConfidence: null });
  });

  it('groups by asset type, time frame and confidence', () => {
    const b = breakdown([
      priced('a', 'right', { confidence: 90 }),
      priced('b', 'wrong', { asset_id: 'usd', due_date: '2026-09-01' }),
      make('c', 'wrong', { confidence: 30, due_date: '2028-01-01' }),
      make('open', null),
    ], assets);
    const rows = (g: { label: string; hit: number; n: number }[]) => g.map((x) => [x.label, x.hit, x.n]);
    expect(rows(b.byKind)).toEqual([['Currencies', 0, 1], ['Gold and silver', 1, 1], ['Other (scored by hand)', 0, 1]]);
    expect(rows(b.byFrame)).toEqual([['Up to 1 month', 1, 1], ['3 to 12 months', 0, 1], ['Over a year', 0, 1]]);
    expect(rows(b.byConfidence)).toEqual([['Under 50%', 0, 1], ['50–69%', 0, 1], ['90% and over', 1, 1]]);
    expect(b.overall.n).toBe(3);
  });

  it('says what was expected and what happened from the stored figures', () => {
    expect(story(priced('a', 'wrong'))).toEqual({
      expected: '₹110 or higher by 2026-03-31, from ₹100 on 2026-03-10 (+10.00%), at 60% confidence.',
      happened: 'The last price before the deadline was ₹102 on 2026-03-31 (+2.00%). The closest was ₹104 on 2026-03-20, 40% of the way.',
    });
    expect(story(priced('a', 'right', { result_price: 111 })).happened).toContain('reached ₹111');
    // Missing data: nothing is claimed about the deadline price.
    const gap = story(priced('a', 'void', { check_note: 'No reliable price data.', closest_price: null, result_price: null })).happened;
    expect(gap).toBe('It could not be checked. No reliable price data.');
  });
});

describe('mistakes and lessons', () => {
  const calls = [
    priced('a', 'wrong', { confidence: 80 }),
    priced('b', 'wrong', { confidence: 90, progress: -5 }),
    priced('c', 'wrong', { progress: 70 }),
    make('d', 'wrong', { reasoning: '' }),
    priced('e', 'void'),
  ];
  const reviews = [review('a', { mistakes: ['single_reason', 'made_up'], next_time: ['Watch the dollar'] }), review('c', { mistakes: ['single_reason'] })];

  it('reads mistakes off the record and adds the review’s judgement', () => {
    expect(mistakesOf(calls[0], reviews)).toEqual(['overconfident', 'too_ambitious', 'single_reason']);
    expect(mistakesOf(calls[1], reviews)).toEqual(['overconfident', 'wrong_direction']);
    expect(mistakesOf(calls[2], reviews)).toEqual(['not_enough_time', 'single_reason']);
    expect(mistakesOf(calls[3], reviews)).toEqual(['no_reasoning']);
    expect(mistakesOf(calls[4], reviews)).toEqual([]); // missing data is nobody's mistake
  });

  it('lists only what repeats, and turns it into a checklist', () => {
    expect(repeatedMistakes(calls, reviews).map((m) => [m.tag, m.count])).toEqual([['overconfident', 2], ['single_reason', 2]]);
    expect(checklist(calls, reviews)).toEqual([
      'Before going above 70%, write down what would make this fail.', 'Find a second, independent reason.', 'Watch the dollar',
    ]);
  });

  it('ignores a review written for a different outcome', () => {
    expect(mistakesOf(make('a', 'right'), reviews)).toEqual([]);
  });

  it('offers lessons for a similar prediction only', () => {
    const list = [...calls, priced('usd', 'wrong', { asset_id: 'usd' }), make('rbi', 'wrong', { lesson: 'Read the minutes', statement: 'RBI cuts the repo rate in June' })];
    const gold = similarLessons({ kind: 'metal', symbol: 'gold' }, list, assets, reviews);
    expect(gold).toHaveLength(3);
    expect(gold.every((l) => l.call.asset_id === 'gold')).toBe(true);
    expect(gold.flatMap((l) => l.points)).toContain('Watch the dollar');
    expect(similarLessons({ kind: 'crypto', symbol: 'x' }, list, assets, reviews)).toEqual([]);
    expect(similarLessons({ statement: 'The repo rate falls again' }, list, assets, reviews).map((l) => l.call.id)).toEqual(['rbi']);
    expect(similarLessons({ statement: '' }, list, assets, reviews)).toEqual([]);
  });

  it('gives the assistant the review along with the prediction', () => {
    const { records } = buildRecords({ notes: [], links: [], calls: [calls[0]], indicators: [], reviews }, 'mistakes', '2026-04-02');
    expect(records.find((r) => r.alias === 'C1')!.text).toContain('Watch the dollar');
  });
});

type Handler = (req: Request) => Promise<Response>;
let handler: Handler;
let db: Db;
let answer: unknown = {};
let news: { title: string; url: string; content: string; published_date?: string }[] = [];
let searchDown = false;
let sent: { url: string; body: string }[] = [];
const env: Record<string, string> = {};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { handler = h; } });
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  sent.push({ url, body: String(init?.body ?? '') });
  if (url.includes('tavily')) return searchDown ? reply({}, 500) : reply({ results: news });
  return reply({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } });
});

beforeAll(async () => {
  Object.assign(env, { GEMINI_API_KEY: 'k', TAVILY_API_KEY: 'k', SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc' });
  await import('../functions/finance-market/index.ts');
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
  await db.admin(`INSERT INTO resources (user_id, title) VALUES ('${ALICE}', '${CANARY} rates')`);
});

const tables: string[] = [];
let id = '';
beforeEach(async () => {
  for (const t of ['finance_calls', 'finance_ai_usage']) await db.admin(`DELETE FROM ${t}`);
  const spy = (user: string) => {
    const client = testClient(db, user);
    return { ...client, from: (t: string) => { tables.push(t); return client.from(t); } };
  };
  globalThis.__clientFor = (auth) => spy(auth.replace(/^Bearer /, ''));
  globalThis.__serviceClient = () => spy(SERVICE);
  tables.length = 0;
  id = (await db.admin<{ id: string }>(`INSERT INTO finance_calls (user_id, statement, reasoning, confidence, due_date, outcome, created_at)
    VALUES ('${ALICE}', 'Rates fall by March', 'Inflation is 4%', 80, '2026-03-31', 'wrong', '2026-01-05T06:00:00Z') RETURNING id`))[0].id;
  searchDown = false;
  env.TAVILY_API_KEY = 'k';
  news = [
    { title: 'Bank holds rates', url: 'https://news.example/hold', content: 'The bank held rates, citing food prices.', published_date: '2026-02-10' },
    { title: 'Much later', url: 'https://news.example/later', content: 'x', published_date: '2026-11-01' },
  ];
  answer = {
    reasons: [
      { text: 'Food prices may have kept the bank cautious.', result: 1 },
      { text: 'Inflation may have hit 9.7%.', result: 1 },
      { text: 'A made-up source.', result: 9 },
    ],
    right: 'Inflation at 4% was a fair starting point.', wrong: 'It assumed the bank would act on 1 number alone.',
    nextTime: ['Read the last policy statement.', 'Expect a 63% chance.'], mistakes: ['single_reason', 'overconfident'],
  };
  sent = [];
});

async function call(body: unknown, user = ALICE) {
  const res = await handler(new Request('http://fn', { method: 'POST', headers: { Authorization: `Bearer ${user}` }, body: JSON.stringify(body) }));
  return { http: res.status, ...(await res.json()) };
}
const write = (user = ALICE) => call({ action: 'review', call_id: id }, user);
const stored = (user = ALICE) => db.as<Record<string, unknown>>(user, 'SELECT * FROM finance_reviews');

describe('writing a review', () => {
  it('keeps the search’s links and drops unsupported figures, sources and tags', async () => {
    expect((await write()).http).toBe(200);
    const [r] = await stored();
    expect(r.reasons).toEqual([{ text: 'Food prices may have kept the bank cautious.', title: 'Bank holds rates', url: 'https://news.example/hold', published: '2026-02-10' }]);
    expect(r).toMatchObject({ next_time: ['Read the last policy statement.'], mistakes: ['single_reason'], search_note: '' });
    expect(r.wrong_points).toBe(''); // "1" is not a figure in the record or the news
    expect(r.right_points).toMatch(/4%/);
    const search = JSON.parse(sent.find((s) => s.url.includes('tavily'))!.body);
    expect(search).toMatchObject({ start_date: '2026-01-05', end_date: '2026-04-01' });
    expect(sent.map((s) => s.body).join()).not.toContain('news.example/later');
    expect(await db.as(ALICE, 'SELECT * FROM finance_ai_usage')).toHaveLength(1);
  });

  it('still reviews the reasoning when there is no news to cite', async () => {
    searchDown = true;
    await write();
    let [r] = await stored();
    expect(r.reasons).toEqual([]);
    expect(r.search_note).toMatch(/search failed/);
    delete env.TAVILY_API_KEY;
    await write(); // writing again replaces it
    [r] = await stored();
    expect(r.search_note).toMatch(/not set up/);
    expect(await stored()).toHaveLength(1);
  });

  it('only reviews your own hit or missed predictions', async () => {
    expect((await write(BOB)).http).toBe(400);
    await db.admin('UPDATE finance_calls SET outcome = NULL');
    expect((await write()).http).toBe(400);
    await db.admin(`UPDATE finance_calls SET outcome = 'void'`);
    expect((await write()).http).toBe(400);
    expect(sent).toEqual([]);
  });

  it('saves nothing if the whole review is unsupported', async () => {
    answer = { reasons: [], right: 'Up 55%.', wrong: '', nextTime: [], mistakes: [] };
    expect((await write()).http).toBe(422);
    expect(await stored()).toEqual([]);
  });

  it('stays inside Finance, private and unwritable by users', async () => {
    await write();
    expect(tables.filter((t) => !t.startsWith('finance_'))).toEqual([]);
    expect(sent.map((s) => s.body).join()).not.toContain(CANARY);
    expect(await stored(BOB)).toEqual([]);
    await db.as(ALICE, `UPDATE finance_reviews SET right_points = 'I was right'`);
    expect((await stored())[0].right_points).not.toBe('I was right');
    await expect(db.as(ALICE, `INSERT INTO finance_reviews (call_id, user_id, outcome) VALUES ($1, $2, 'right')`, [id, ALICE])).rejects.toThrow();
  });
});
