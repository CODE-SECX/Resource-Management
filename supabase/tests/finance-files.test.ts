// The real finance-files function against the real schema (PGlite), with R2 mocked.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type Db } from './db';
import { SERVICE, testClient } from './postgrest';

const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';
type Handler = (req: Request) => Promise<Response>;
let handler: Handler;
let db: Db;
let note: string;
/** What the fake bucket holds, by object key. */
const bucket = new Map<string, string>();
const env: Record<string, string> = {};

vi.stubGlobal('Deno', { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { handler = h; } });
vi.stubGlobal('fetch', async (req: Request) => {
  const key = new URL(req.url).pathname.replace('/files/', '');
  if (req.method === 'DELETE') { bucket.delete(key); return new Response(null, { status: 204 }); }
  const body = bucket.get(key);
  if (body === undefined) return new Response('', { status: 404 });
  const bytes = Uint8Array.from(body, (c) => c.charCodeAt(0));
  return new Response(bytes.slice(0, 12), { status: 206, headers: { 'Content-Range': `bytes 0-11/${bytes.length}` } });
});

const call = async (user: string, body: unknown) => {
  const res = await handler(new Request('http://fn', { method: 'POST', headers: { Authorization: `Bearer ${user}` }, body: JSON.stringify(body) }));
  return { http: res.status, ...(await res.json()) };
};
const PDF = '%PDF-1.7 hello';
const upload = (user: string, extra: Record<string, unknown> = {}) => call(user, { action: 'upload', noteId: note, name: 'report.pdf', size: PDF.length, ...extra });
const rows = () => db.admin<{ id: string; storage_key: string; uploaded: boolean }>('SELECT * FROM finance_files');

beforeAll(async () => {
  Object.assign(env, { SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 's' });
  await import('../functions/finance-files/index.ts');
  db = await createDb();
  await db.admin(`INSERT INTO auth.users (id, email) VALUES ('${ALICE}', 'a@example.com'), ('${BOB}', 'b@example.com')`);
  [{ id: note }] = await db.admin<{ id: string }>(`INSERT INTO finance_notes (user_id, kind, title) VALUES ('${ALICE}', 'concept', 'Gold') RETURNING id`);
  globalThis.__clientFor = (auth) => testClient(db, auth.replace(/^Bearer /, ''));
  globalThis.__serviceClient = () => testClient(db, SERVICE);
});

beforeEach(async () => {
  Object.assign(env, { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'id', R2_SECRET_ACCESS_KEY: 'TOPSECRET', R2_BUCKET: 'files' });
  bucket.clear();
  await db.admin('DELETE FROM finance_files');
});

describe('PDFs on notes', () => {
  it('uploads through a size-bound link, lists only after checking, and opens inline', async () => {
    const out = await upload(ALICE);
    expect(out.http).toBe(200);
    const url = new URL(out.url);
    expect(url.host).toBe('acc.r2.cloudflarestorage.com');
    expect(url.pathname).toMatch(new RegExp(`^/files/finance/${ALICE}/[0-9a-f-]+\\.pdf$`));
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
    expect(out.url).not.toContain('TOPSECRET');
    expect((await rows())[0].uploaded).toBe(false);

    bucket.set((await rows())[0].storage_key, PDF);
    expect((await call(ALICE, { action: 'confirm', fileId: out.fileId })).http).toBe(200);
    expect((await rows())[0].uploaded).toBe(true);

    const view = new URL((await call(ALICE, { action: 'view', fileId: out.fileId })).url);
    expect(view.searchParams.get('response-content-disposition')).toContain('inline');
    expect(view.searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('removes a file that is not really a PDF', async () => {
    const out = await upload(ALICE);
    bucket.set((await rows())[0].storage_key, '<html>'.padEnd(PDF.length));
    expect((await call(ALICE, { action: 'confirm', fileId: out.fileId })).http).toBe(400);
    expect(await rows()).toHaveLength(0);
    expect(bucket.size).toBe(0);
  });

  it('refuses other types, big files, an eleventh file and missing setup', async () => {
    for (const name of ['a.exe', 'a.svg', 'a.html', 'png']) expect((await upload(ALICE, { name })).http).toBe(400);
    expect((await upload(ALICE, { size: 21 * 1024 * 1024 })).http).toBe(400);
    for (let i = 0; i < 10; i++) expect((await upload(ALICE)).http).toBe(200);
    expect((await upload(ALICE)).error).toMatch(/10 files/);
    delete env.R2_BUCKET;
    expect((await upload(ALICE)).http).toBe(503);
  });

  it('keeps users apart', async () => {
    const out = await upload(ALICE);
    expect((await upload(BOB)).http).toBe(404);
    for (const action of ['confirm', 'view', 'delete']) expect((await call(BOB, { action, fileId: out.fileId })).http).toBe(404);
    await call(BOB, { action: 'purge', noteId: note });
    expect(await rows()).toHaveLength(1);
    expect(await db.as(BOB, 'SELECT * FROM finance_files')).toHaveLength(0);
    await expect(db.as(ALICE, `UPDATE finance_files SET storage_key = 'x' RETURNING id`)).resolves.toHaveLength(0);
    await expect(db.as(ALICE, `INSERT INTO finance_files (user_id, note_id, name, size_bytes, storage_key) VALUES ('${ALICE}', '${note}', 'a.pdf', 1, 'k')`)).rejects.toThrow(/row-level security/);
  });

  it('will not lose track of files when a note is deleted', async () => {
    await upload(ALICE);
    bucket.set((await rows())[0].storage_key, PDF);
    await expect(db.as(ALICE, `DELETE FROM finance_notes WHERE id = '${note}'`)).rejects.toThrow(/foreign key/);
    await call(ALICE, { action: 'purge', noteId: note });
    expect(bucket.size).toBe(0);
    await db.as(ALICE, `DELETE FROM finance_notes WHERE id = '${note}'`);
    expect(await db.admin('SELECT * FROM finance_notes')).toHaveLength(0);
  });
});

describe('images and Fundamentals', () => {
  it('accepts each image type, checked against its bytes, and serves it as that type', async () => {
    const [{ id: lessonId }] = await db.as<{ id: string }>(ALICE, `INSERT INTO finance_lessons (title) VALUES ('Charts') RETURNING id`);
    const onLesson = { noteId: undefined, lessonId };
    for (const [name, type, body] of [
      ['a.png', 'image/png', '\x89PNG\r\n\x1a\n0000'],
      ['a.JPG', 'image/jpeg', '\xff\xd8\xff\xe000000000'],
      ['a.gif', 'image/gif', 'GIF89a000000'],
      ['a.webp', 'image/webp', 'RIFF0000WEBPVP8 '],
    ]) {
      const out = await upload(ALICE, { ...onLesson, name, size: body.length });
      expect(out.contentType).toBe(type);
      bucket.set(new URL(out.url).pathname.replace('/files/', ''), body);
      expect((await call(ALICE, { action: 'confirm', fileId: out.fileId })).http).toBe(200);
      const view = new URL((await call(ALICE, { action: 'view', fileId: out.fileId })).url);
      expect(view.searchParams.get('response-content-type')).toBe(type);
    }
    const fake = await upload(ALICE, { ...onLesson, name: 'x.png' });
    bucket.set(new URL(fake.url).pathname.replace('/files/', ''), PDF);
    expect((await call(ALICE, { action: 'confirm', fileId: fake.fileId })).http).toBe(400);
  });

  it('attaches to the user’s own lessons only, and clears the files before a lesson is deleted', async () => {
    const [{ id: lessonId }] = await db.as<{ id: string }>(ALICE, `INSERT INTO finance_lessons (title) VALUES ('Compounding') RETURNING id`);
    const on = (user: string) => call(user, { action: 'upload', lessonId, name: 'a.pdf', size: PDF.length });
    expect((await on(BOB)).http).toBe(404);
    expect(await db.as(BOB, 'SELECT * FROM finance_lessons')).toHaveLength(0);
    expect((await on(ALICE)).http).toBe(200);
    await expect(db.as(ALICE, `DELETE FROM finance_lessons WHERE id = '${lessonId}'`)).rejects.toThrow(/foreign key/);
    await call(ALICE, { action: 'purge', lessonId });
    await db.as(ALICE, `DELETE FROM finance_lessons WHERE id = '${lessonId}'`);
    expect(await rows()).toHaveLength(0);
  });

  it('never lets a file belong to both a note and a lesson, or to neither', async () => {
    await expect(db.admin(`INSERT INTO finance_files (user_id, name, size_bytes, storage_key) VALUES ('${ALICE}', 'a.pdf', 1, 'k')`)).rejects.toThrow(/one_owner/);
  });
});
