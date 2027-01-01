// PDFs and images on Finance notes and Fundamentals lessons, kept in a private Cloudflare R2 bucket. The browser uploads and opens files
// through short-lived links made here, so the R2 keys never leave the server.
//
// Secrets: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.

import { corsHeaders, errorResponse, json, serviceClient, userClient } from '../_shared/http.ts';
import { HttpError } from '../_shared/gemini.ts';
import { financeOnly, ownedBy, type FinanceDb, type OwnerDb } from '../_shared/financeDb.ts';
import { r2 } from '../_shared/r2.ts';
import { extensionOf, fileType, MAX_FILE_BYTES, MAX_FILES } from '../_shared/financeCore.ts';

type Body = Record<string, unknown>;
type FileRow = { id: string; name: string; size_bytes: number; storage_key: string; uploaded: boolean; created_at: string };
const COLUMNS = 'id, name, size_bytes, storage_key, uploaded, created_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const idFrom = (v: unknown) => {
  const id = String(v ?? '');
  if (!UUID.test(id)) throw new HttpError(400, 'Unknown file or entry');
  return id;
};

/** What a file hangs off: a note or a lesson. */
function ownerOf(body: Body) {
  const lesson = body.lessonId !== undefined;
  return { column: lesson ? 'lesson_id' : 'note_id', table: lesson ? 'finance_lessons' : 'finance_notes', id: idFrom(lesson ? body.lessonId : body.noteId) };
}

/** Whether the bytes are what the file's extension says they are. */
function matches(type: string, bytes: Uint8Array) {
  const text = String.fromCharCode(...bytes);
  switch (type) {
    case 'application/pdf': return text.startsWith('%PDF-');
    case 'image/png': return text.startsWith('\x89PNG');
    case 'image/jpeg': return text.startsWith('\xFF\xD8\xFF');
    case 'image/gif': return text.startsWith('GIF8');
    case 'image/webp': return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP';
    default: return false;
  }
}

async function rows<T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error;
  return data as T[];
}

/** The caller's own file, or 404. */
async function find(db: OwnerDb, fileId: unknown) {
  const [file] = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq('id', idFrom(fileId)));
  if (!file) throw new HttpError(404, 'That file no longer exists');
  return file;
}

async function drop(db: OwnerDb, file: FileRow) {
  await r2().remove(file.storage_key);
  const { error } = await db.from('finance_files').delete().eq('id', file.id);
  if (error) throw error;
}

async function upload(db: OwnerDb, caller: FinanceDb, body: Body) {
  const owner = ownerOf(body);
  const name = String(body.name ?? '').replace(/[\u0000-\u001f\u007f/\\]/g, '').trim().slice(-200);
  const size = Number(body.size);
  const type = fileType(name);
  if (!type) throw new HttpError(400, 'Only PDFs and images (PNG, JPG, GIF, WebP) can be attached');
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, 'That file is empty');
  if (size > MAX_FILE_BYTES) throw new HttpError(400, `A file can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  // Read as the caller, so RLS decides whether the note or lesson is theirs.
  const found = await rows(caller.from(owner.table).select('id').eq('id', owner.id));
  if (!found.length) throw new HttpError(404, 'That entry no longer exists');

  const store = r2();
  const existing = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq(owner.column, owner.id));
  // Uploads that never finished would otherwise count against the limit for good.
  const abandoned = existing.filter((f) => !f.uploaded && Date.now() - new Date(f.created_at).getTime() > 3_600_000);
  for (const f of abandoned) await drop(db, f);
  if (existing.length - abandoned.length >= MAX_FILES) throw new HttpError(400, `An entry can hold ${MAX_FILES} files`);

  const key = `finance/${db.userId}/${crypto.randomUUID()}.${extensionOf(name)}`;
  const { error } = await db.from('finance_files').insert({ [owner.column]: owner.id, name, size_bytes: size, storage_key: key });
  if (error) throw error;
  const [file] = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq('storage_key', key));
  // The type and size are part of the signature, so the link cannot be used for anything else.
  const url = await store.link('PUT', key, 600, { 'Content-Type': type, 'Content-Length': String(size) });
  return { fileId: file.id, url, contentType: type };
}

/** Lists the file only once the bucket holds what was promised. */
async function confirm(db: OwnerDb, body: Body) {
  const file = await find(db, body.fileId);
  const stored = await r2().peek(file.storage_key);
  if (!stored) throw new HttpError(400, 'The upload did not arrive. Try again.');
  if (!matches(fileType(file.storage_key)!, stored.start) || stored.size !== file.size_bytes) {
    await drop(db, file);
    throw new HttpError(400, 'That file is not the PDF or image its name says');
  }
  const { error } = await db.from('finance_files').update({ uploaded: true }).eq('id', file.id);
  if (error) throw error;
  return { ok: true };
}

async function view(db: OwnerDb, body: Body) {
  const file = await find(db, body.fileId);
  const url = await r2().link('GET', file.storage_key, 300, {}, {
    'response-content-type': fileType(file.storage_key)!,
    'response-content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g, '%27')}`,
  });
  return { url };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const { db: caller, userId } = await userClient(req);
    const db = ownedBy(serviceClient(), userId);
    const body: Body = await req.json().catch(() => ({}));
    switch (body.action) {
      case 'upload':
        return json(await upload(db, financeOnly(caller), body));
      case 'confirm':
        return json(await confirm(db, body));
      case 'view':
        return json(await view(db, body));
      case 'delete':
        await drop(db, await find(db, body.fileId));
        return json({ ok: true });
      case 'purge': {
        // Before a note or lesson is deleted.
        const owner = ownerOf(body);
        const files = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq(owner.column, owner.id));
        for (const f of files) await drop(db, f);
        return json({ ok: true });
      }
      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (err) {
    return errorResponse(err);
  }
});
