import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from './db';
import { filterNotes, ripple, scorecard, verdict, type Call, type Link, type Note } from '../../src/lib/financeCore';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';

let db: Db;

beforeAll(async () => {
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
});

beforeEach(async () => {
  await db.admin('DELETE FROM finance_calls');
  await db.admin('DELETE FROM finance_notes');
  await db.admin('DELETE FROM finance_indicators');
});

const one = async (user: string, sql: string, params: unknown[] = []) => (await db.as<{ id: string }>(user, sql, params))[0].id;
const note = (title: string, user = ALICE) => one(user, `INSERT INTO finance_notes (kind, title) VALUES ('concept', $1) RETURNING id`, [title]);
const link = (from: string, to: string, user = ALICE) =>
  db.as(user, `INSERT INTO finance_links (from_id, to_id, effect) VALUES ($1, $2, 'raises')`, [from, to]);
const call = (noteId: string | null = null) =>
  one(ALICE, `INSERT INTO finance_calls (statement, confidence, due_date, note_id) VALUES ('Rates fall', 70, '2027-01-01', $1) RETURNING id`, [noteId]);

describe('finance database', () => {
  it('keeps each user’s content private and unlinkable by others', async () => {
    const mine = await note('Inflation');
    const theirs = await note('Deflation', BOB);
    expect(await db.as(BOB, 'SELECT * FROM finance_notes WHERE id = $1', [mine])).toHaveLength(0);
    await expect(link(theirs, mine, BOB)).rejects.toThrow();
    await expect(db.as(BOB, `INSERT INTO finance_calls (statement, confidence, due_date, note_id) VALUES ('x', 60, '2027-01-01', $1)`, [mine])).rejects.toThrow();
  });

  it('rejects self-links and repeated links', async () => {
    const a = await note('A');
    const b = await note('B');
    await link(a, b);
    await expect(link(a, b)).rejects.toThrow();
    await expect(link(a, a)).rejects.toThrow();
  });

  it('removes a note’s links but keeps its calls', async () => {
    const a = await note('A');
    await link(a, await note('B'));
    await call(a);
    await db.as(ALICE, 'DELETE FROM finance_notes WHERE id = $1', [a]);
    expect(await db.admin('SELECT * FROM finance_links')).toHaveLength(0);
    expect(await db.admin('SELECT note_id FROM finance_calls')).toEqual([{ note_id: null }]);
  });

  it('scores a prediction without letting it be rewritten', async () => {
    const id = await call();
    await db.as(ALICE, `UPDATE finance_calls SET outcome = 'wrong' WHERE id = $1`, [id]);
    expect((await db.as<{ resolved_at: unknown }>(ALICE, 'SELECT resolved_at FROM finance_calls'))[0].resolved_at).not.toBeNull();
    await db.as(ALICE, `UPDATE finance_calls SET lesson = 'Too sure' WHERE id = $1`, [id]);
    await db.as(ALICE, 'UPDATE finance_calls SET outcome = NULL WHERE id = $1', [id]);
    for (const change of ["statement = 'x'", 'confidence = 60', "reasoning = 'after the fact'", "due_date = '2030-01-01'", "created_at = '2020-01-01'"]) {
      await expect(db.as(ALICE, `UPDATE finance_calls SET ${change}`)).rejects.toThrow(/can't be edited/);
    }
    // Not even the server may rewrite what was predicted.
    await expect(db.admin('UPDATE finance_calls SET confidence = 60')).rejects.toThrow(/can't be edited/);
  });

  it('keeps one reading per indicator per date', async () => {
    const id = await one(ALICE, `INSERT INTO finance_indicators (name, unit) VALUES ('CPI', '%') RETURNING id`);
    const save = (value: number) =>
      db.as(ALICE, `INSERT INTO finance_readings (indicator_id, as_of, value) VALUES ($1, '2027-01-01', $2)
        ON CONFLICT (indicator_id, as_of) DO UPDATE SET value = EXCLUDED.value`, [id, value]);
    await save(4);
    await save(5);
    expect(await db.as(ALICE, 'SELECT value FROM finance_readings')).toEqual([{ value: 5 }]);
  });
});

describe('finance logic', () => {
  const l = (from_id: string, to_id: string, effect: Link['effect']): Link => ({ id: from_id + to_id, from_id, to_id, effect });

  it('follows a chain, combining directions and ending loops', () => {
    const links = [l('rates', 'bonds', 'lowers'), l('bonds', 'yields', 'lowers'), l('yields', 'rates', 'affects')];
    const [bonds] = ripple(links, 'rates', 'effects');
    expect(bonds.net).toBe('lowers');
    expect(bonds.children[0]).toMatchObject({ noteId: 'yields', net: 'raises', children: [] });
    expect(ripple(links, 'bonds', 'causes')[0].noteId).toBe('rates');
  });

  it('scores calls and ignores the ones that cannot be judged', () => {
    const c = (confidence: number, outcome: Call['outcome']) => ({ confidence, outcome }) as Call;
    const s = scorecard([c(90, 'right'), c(90, 'wrong'), c(90, 'wrong'), c(70, 'right'), c(70, 'wrong'), c(99, 'void'), c(60, null)]);
    expect(s).toMatchObject({ scored: 5, right: 2, hitRate: 40, avgConfidence: 82 });
    expect(s.brier).toBeCloseTo((0.01 + 0.81 + 0.81 + 0.09 + 0.49) / 5);
    expect(s.buckets.map((b) => [b.label, b.count])).toEqual([['70–79%', 2], ['90–99%', 3]]);
    expect(verdict(s)).toMatch(/Overconfident/);
    expect(verdict(scorecard([]))).toMatch(/5 more predictions/);
  });

  it('searches every word across a note', () => {
    const n = { title: 'Duration', summary: 'Rate sensitivity', topic: 'Markets', source: '', body_text: 'Long bonds swing more', kind: 'concept' } as Note;
    expect(filterNotes([n], { q: 'bonds rate', kind: '', topic: '' })).toHaveLength(1);
    expect(filterNotes([n], { q: 'bonds gold', kind: '', topic: '' })).toHaveLength(0);
    expect(filterNotes([n], { q: '', kind: 'event', topic: '' })).toHaveLength(0);
  });
});
