import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './db';

const MIGRATION = '20270103_add_snippet_categories_and_sharing.sql';
const ANN = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';

let db: Db;
const one = async <T = Record<string, unknown>>(user: string, sql: string, params?: unknown[]) => (await db.as<T>(user, sql, params))[0];
const anon = async (token: string) => {
  await db.exec('SET ROLE anon');
  try {
    return (await db.query('SELECT * FROM get_shared_snippet($1)', [token])).rows;
  } finally {
    await db.exec('RESET ROLE');
  }
};

beforeAll(async () => {
  db = await createDb({ before: MIGRATION });
  await db.admin(`INSERT INTO auth.users (id) VALUES ('${ANN}'), ('${BOB}')`);
  const cat = async (name: string) =>
    (await one<{ id: string }>(ANN, `INSERT INTO categories (user_id, name, color) VALUES ('${ANN}', $1, '#123456') RETURNING id`, [name])).id;
  const ops = await cat('Ops');
  const twin = await cat('ops ');
  await cat('Unused');
  const sub = (await one<{ id: string }>(ANN, `INSERT INTO subcategories (user_id, category_id, name) VALUES ('${ANN}', '${ops}', 'Docker') RETURNING id`)).id;
  await db.as(ANN, `INSERT INTO snippets (file_name, code, category_id, subcategory_id, updated_at) VALUES
    ('a.sh', 'x', '${ops}', '${sub}', '2020-01-01'), ('b.sh', 'x', '${twin}', NULL, '2020-01-01'), ('c.sh', 'x', NULL, '${sub}', '2020-01-01')`);
  const sql = readFileSync(`supabase/migrations/${MIGRATION}`, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // safe to run twice
  await db.exec('GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated');
});

describe('code categories', () => {
  it('copies only the folders in use, merging same names, without touching "updated"', async () => {
    const cats = await db.as(ANN, 'SELECT name, color FROM snippet_categories');
    expect(cats).toHaveLength(1);
    expect(cats[0]).toMatchObject({ color: '#123456' });
    const files = await db.as(ANN, `SELECT s.file_name, c.id AS category, sc.name AS sub, extract(year FROM s.updated_at)::int AS year
      FROM snippets s LEFT JOIN snippet_categories c ON c.id = s.category_id
      LEFT JOIN snippet_subcategories sc ON sc.id = s.subcategory_id ORDER BY 1`);
    expect(files.map((f) => [f.sub, Boolean(f.category), f.year])).toEqual([['Docker', true, 2020], [null, true, 2020], ['Docker', true, 2020]]);
  });

  it('keeps the main taxonomy separate and owners apart', async () => {
    const main = await one<{ n: number }>(ANN, 'SELECT count(*)::int AS n FROM categories');
    expect(main.n).toBe(3);
    const mine = await one<{ id: string }>(ANN, 'SELECT id FROM snippet_categories');
    await expect(db.as(BOB, `INSERT INTO snippets (file_name, code, category_id) VALUES ('x', 'x', '${mine.id}')`)).rejects.toThrow();
  });

  it('keeps files when a category is deleted', async () => {
    await db.as(ANN, 'DELETE FROM snippet_categories');
    const left = await db.as(ANN, 'SELECT category_id, subcategory_id FROM snippets');
    expect(left).toHaveLength(3);
    expect(left.every((s) => s.category_id === null && s.subcategory_id === null)).toBe(true);
  });
});

describe('public links', () => {
  it('shows one file to a visitor, and nothing after it is switched off', async () => {
    const file = await one<{ id: string }>(ANN, `SELECT id FROM snippets WHERE file_name = 'a.sh'`);
    const { token } = await one<{ token: string }>(ANN, `INSERT INTO snippet_shares (snippet_id) VALUES ('${file.id}') RETURNING token`);
    expect(await anon(token)).toMatchObject([{ file_name: 'a.sh', code: 'x' }]);
    expect(await anon('wrong')).toEqual([]);
    expect(await db.as(BOB, 'SELECT * FROM snippet_shares')).toEqual([]);
    await db.as(ANN, 'DELETE FROM snippet_shares');
    expect(await anon(token)).toEqual([]);
  });

  it('cannot be created for someone else’s file', async () => {
    const file = await one<{ id: string }>(ANN, `SELECT id FROM snippets WHERE file_name = 'a.sh'`);
    await expect(db.as(BOB, `INSERT INTO snippet_shares (snippet_id) VALUES ('${file.id}')`)).rejects.toThrow();
  });
});
