import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type Db } from './db';
import { DEFAULT_PARAMS, parseParams, toSearchParams } from '../../src/lib/englishParams';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';

let db: Db;

beforeAll(async () => {
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
});

beforeEach(async () => {
  await db.admin('DELETE FROM english_entries');
  await db.admin('DELETE FROM english_categories');
  await db.admin('DELETE FROM english_references');
});

type Row = { id: string; title: string; total: number };

const one = async (user: string, sql: string, params: unknown[] = []) => (await db.as<{ id: string }>(user, sql, params))[0].id;

const add = (title: string, extra: Record<string, unknown> = {}, user = ALICE) => {
  const row = { kind: 'vocabulary', title, ...extra };
  const keys = Object.keys(row);
  return one(user, `INSERT INTO english_entries (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`)}) RETURNING id`, Object.values(row));
};
const category = (name: string, user = ALICE) => one(user, 'INSERT INTO english_categories (name) VALUES ($1) RETURNING id', [name]);
const subcategory = (name: string, categoryId: string, user = ALICE) =>
  one(user, 'INSERT INTO english_subcategories (name, category_id) VALUES ($1, $2) RETURNING id', [name, categoryId]);
const reference = (name: string, user = ALICE) => one(user, 'SELECT english_reference_id($1) AS id', [name]);

interface Search {
  kind?: string; q?: string; cat?: string; sub?: string; ref?: string; letter?: string; sort?: string; limit?: number; offset?: number;
}
const search = async (s: Search = {}, user = ALICE) =>
  db.as<Row>(user, 'SELECT * FROM english_search($1, $2, $3, $4, $5, $6, $7, $8, $9)', [
    s.kind ?? 'vocabulary', s.q ?? '', s.cat ?? null, s.sub ?? null, s.ref ?? null,
    s.letter ?? '', s.sort ?? 'relevance', s.limit ?? 30, s.offset ?? 0,
  ]);
const titles = async (s?: Search, user?: string) => (await search(s, user)).map((r) => r.title);
const letters = async (q = '') =>
  (await db.as<{ letter: string }>(ALICE, `SELECT * FROM english_letters('vocabulary', $1)`, [q])).map((r) => r.letter).sort();

describe('search', () => {
  it('ranks word matches above matches in other fields', async () => {
    await add('Frank', { meaning_text: 'Candid and open.' });
    await add('Candidate', { meaning_text: 'A person applying.' });
    await add('Candid', { meaning_text: 'Honest and direct.' });
    await add('Uncandid');
    expect(await titles({ q: 'candid' })).toEqual(['Candid', 'Candidate', 'Uncandid', 'Frank']);
  });

  it('tolerates typos in the word and in longer text', async () => {
    await add('Articulate', { meaning_text: 'Able to express ideas clearly.' });
    await add('Reluctant', { meaning_text: 'Not willing to do something.' });
    await add('Hesitate', { meaning_text: 'To pause because you are unsure.' });
    expect(await titles({ q: 'artculate' })).toEqual(['Articulate']);
    expect(await titles({ q: 'relucant' })).toEqual(['Reluctant']);
    expect(await titles({ q: 'hesitat' })).toEqual(['Hesitate']);
    expect(await titles({ q: 'expres ideas' })).toEqual(['Articulate']);
    expect(await titles({ q: 'zzzzqqq' })).toEqual([]);
  });

  it('searches meaning, context and reference, with stemming', async () => {
    const ref = await reference('Office discussion');
    await add('Alpha', { meaning_text: 'a warm blanket' });
    await add('Bravo', { context_text: 'They were running late' });
    await add('Charlie', { reference_id: ref });
    expect(await titles({ q: 'blanket' })).toEqual(['Alpha']);
    expect(await titles({ q: 'run' })).toEqual(['Bravo']);
    expect(await titles({ q: 'office' })).toEqual(['Charlie']);
  });

  it('treats wildcard characters literally', async () => {
    await add('100% sure');
    await add('1000 times');
    expect(await titles({ q: '100%' })).toContain('100% sure');
    expect(await titles({ q: '%' })).toEqual(['100% sure']);
    expect(await titles({ q: '_' })).toEqual([]);
  });

  it('keeps the two tabs apart', async () => {
    await add('Word');
    await add('Lesson on words', { kind: 'lesson' });
    expect(await titles({ q: 'word' })).toEqual(['Word']);
    expect(await titles({ q: 'word', kind: 'lesson' })).toEqual(['Lesson on words']);
  });
});

describe('filters, sorting and pages', () => {
  it('combines category, subcategory, reference, letter and search', async () => {
    const work = await category('Work');
    const home = await category('Home');
    const meetings = await subcategory('Meetings', work);
    const ref = await reference('Client');
    await add('Agenda', { category_id: work, subcategory_id: meetings, reference_id: ref });
    await add('Action', { category_id: work, subcategory_id: meetings });
    await add('Budget', { category_id: work, reference_id: ref });
    await add('Attic', { category_id: home });
    expect(await titles({ cat: work })).toEqual(['Action', 'Agenda', 'Budget']);
    expect(await titles({ cat: work, letter: 'a' })).toEqual(['Action', 'Agenda']);
    expect(await titles({ sub: meetings, ref })).toEqual(['Agenda']);
    expect(await titles({ cat: work, ref, q: 'budg', letter: 'b' })).toEqual(['Budget']);
    expect(await titles({ cat: home, ref })).toEqual([]);
  });

  it('handles the A-Z bar, including non-letters', async () => {
    for (const title of ['apple', 'Banana', '9 to 5', '"quoted"']) await add(title);
    expect(await letters()).toEqual(['#', 'a', 'b']);
    expect(await letters('ban')).toEqual(['b']);
    expect((await titles({ letter: '#' })).sort()).toEqual(['"quoted"', '9 to 5']);
    expect(await titles({ letter: 'a' })).toEqual(['apple']);
  });

  it('sorts and paginates, reporting the full count', async () => {
    for (const title of ['banana', 'Cherry', 'apple']) await add(title);
    expect(await titles({ sort: 'az' })).toEqual(['apple', 'banana', 'Cherry']);
    expect(await titles({ sort: 'newest' })).toEqual(['apple', 'Cherry', 'banana']);
    await db.as(ALICE, `UPDATE english_entries SET context_text = 'x' WHERE title = 'banana'`);
    expect((await titles({ sort: 'updated' }))[0]).toBe('banana');
    const page = await search({ limit: 2, offset: 2 });
    expect(page.map((r) => r.title)).toEqual(['Cherry']);
    expect(Number(page[0].total)).toBe(3);
  });
});

describe('references and duplicates', () => {
  it('creates a reference once, trimmed and ignoring case', async () => {
    const first = await reference('  Novel   reading ');
    expect(await reference('novel READING')).toBe(first);
    expect(await db.as(ALICE, 'SELECT name FROM english_references')).toEqual([{ name: 'Novel reading' }]);
    expect(await reference('   ')).toBeNull();
    expect(await reference('Novel reading', BOB)).not.toBe(first);
  });

  it('finds an existing word, but not itself or the other tab', async () => {
    const id = await add('Cosy');
    const find = async (kind: string, title: string, exclude: string | null = null) =>
      (await db.as<{ id: string | null }>(ALICE, 'SELECT english_find_duplicate($1, $2, $3) AS id', [kind, title, exclude]))[0].id;
    expect(await find('vocabulary', ' cOSY ')).toBe(id);
    expect(await find('vocabulary', 'Cosy', id)).toBeNull();
    expect(await find('lesson', 'Cosy')).toBeNull();
  });
});

describe('integrity', () => {
  it('blocks deleting anything in use', async () => {
    const work = await category('Work');
    const email = await subcategory('Email', work);
    const ref = await reference('Client');
    await add('Hesitate', { category_id: work, subcategory_id: email, reference_id: ref });
    for (const [table, id] of [['english_categories', work], ['english_subcategories', email], ['english_references', ref]]) {
      await expect(db.as(ALICE, `DELETE FROM ${table} WHERE id = $1`, [id])).rejects.toThrow(/foreign key/);
    }
    await db.as(ALICE, 'DELETE FROM english_entries');
    await db.as(ALICE, 'DELETE FROM english_categories WHERE id = $1', [work]);
    expect(await db.as(ALICE, 'SELECT id FROM english_subcategories')).toEqual([]);
  });

  it('rejects mismatched or invalid data', async () => {
    const work = await category('Work');
    const home = await category('Home');
    const email = await subcategory('Email', work);
    await expect(add('x', { category_id: home, subcategory_id: email })).rejects.toThrow(/foreign key/);
    await expect(add('x', { subcategory_id: email })).rejects.toThrow(/check constraint/);
    await expect(add('x', { kind: 'lesson', meaning_text: 'no' })).rejects.toThrow(/check constraint/);
    await expect(add('   ')).rejects.toThrow(/check constraint/);
    await expect(category('work')).rejects.toThrow(/duplicate key/);
  });
});

describe('row-level security', () => {
  it('hides and protects another user’s rows', async () => {
    const work = await category('Work');
    const sub = await subcategory('Email', work);
    const ref = await reference('Client');
    const entry = await add('Secret', { category_id: work, subcategory_id: sub, reference_id: ref });
    for (const table of ['english_entries', 'english_categories', 'english_subcategories', 'english_references']) {
      expect(await db.as(BOB, `SELECT id FROM ${table}`)).toEqual([]);
      expect(await db.as(BOB, `DELETE FROM ${table} RETURNING id`)).toEqual([]);
    }
    expect(await titles({ q: 'secret' }, BOB)).toEqual([]);
    expect(await db.as(BOB, `SELECT * FROM english_letters('vocabulary')`)).toEqual([]);
    expect((await db.as<{ id: string | null }>(BOB, `SELECT english_find_duplicate('vocabulary', 'Secret') AS id`))[0].id).toBeNull();
    expect(await db.as(BOB, `UPDATE english_entries SET title = 'hacked' WHERE id = $1 RETURNING id`, [entry])).toEqual([]);
  });

  it('stops a user writing as, or pointing at, another user', async () => {
    const work = await category('Work');
    const ref = await reference('Client');
    await expect(add('x', { user_id: ALICE }, BOB)).rejects.toThrow(/row-level security/);
    await expect(add('x', { category_id: work }, BOB)).rejects.toThrow(/foreign key/);
    await expect(add('x', { reference_id: ref }, BOB)).rejects.toThrow(/foreign key/);
    await expect(subcategory('x', work, BOB)).rejects.toThrow(/foreign key/);
  });
});

describe('separation from the main library', () => {
  it('adds nothing to the main tables or the AI index', async () => {
    const count = async (table: string) => (await db.admin<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`))[0].n;
    const main = ['categories', 'subcategories', 'tags', 'resources', 'learning', 'content_embeddings'];
    const before = await Promise.all(main.map(count));
    const work = await category('Work');
    await subcategory('Email', work);
    await add('Private word', { category_id: work, reference_id: await reference('Client') });
    expect(await Promise.all(main.map(count))).toEqual(before);
  });
});

describe('URL state', () => {
  it('round-trips and ignores junk', () => {
    const p = { ...DEFAULT_PARAMS, view: 'table' as const, q: 'a b', category: ALICE, letter: '#', sort: 'newest' as const, page: 3 };
    expect(parseParams(toSearchParams(p))).toEqual(p);
    expect(parseParams(new URLSearchParams('cat=1&letter=ab&sort=x&page=-2'))).toEqual(DEFAULT_PARAMS);
    expect(parseParams(new URLSearchParams('tab=learning&view=table')).view).toBe('cards');
    expect(toSearchParams(DEFAULT_PARAMS).toString()).toBe('');
  });
});
