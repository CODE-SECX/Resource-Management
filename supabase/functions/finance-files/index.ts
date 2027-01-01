// PDFs on Finance notes, kept in a private Cloudflare R2 bucket. The browser uploads and opens files
// through short-lived links made here, so the R2 keys never leave the server.
//
// Secrets: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET.

import { corsHeaders, errorResponse, json, serviceClient, userClient } from '../_shared/http.ts';
import { HttpError } from '../_shared/gemini.ts';
import { financeOnly, ownedBy, type FinanceDb, type OwnerDb } from '../_shared/financeDb.ts';
import { r2 } from '../_shared/r2.ts';
import { MAX_FILES_PER_NOTE, MAX_PDF_BYTES } from '../_shared/financeCore.ts';

type Body = Record<string, unknown>;
type FileRow = { id: string; name: string; size_bytes: number; storage_key: string; uploaded: boolean; created_at: string };
const COLUMNS = 'id, name, size_bytes, storage_key, uploaded, created_at';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const idFrom = (v: unknown) => {
  const id = String(v ?? '');
  if (!UUID.test(id)) throw new HttpError(400, 'Unknown file or note');
  return id;
};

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
  const noteId = idFrom(body.noteId);
  const name = String(body.name ?? '').replace(/[\u0000-\u001f\u007f/\\]/g, '').trim().slice(-200);
  const size = Number(body.size);
  if (!/\.pdf$/i.test(name)) throw new HttpError(400, 'Only PDF files can be attached');
  if (!Number.isInteger(size) || size <= 0) throw new HttpError(400, 'That file is empty');
  if (size > MAX_PDF_BYTES) throw new HttpError(400, `A PDF can be at most ${MAX_PDF_BYTES / 1024 / 1024} MB`);
  // Read as the caller, so RLS decides whether the note is theirs.
  const notes = await rows(caller.from('finance_notes').select('id').eq('id', noteId));
  if (!notes.length) throw new HttpError(404, 'That note no longer exists');

  const store = r2();
  const existing = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq('note_id', noteId));
  // Uploads that never finished would otherwise count against the note for good.
  const abandoned = existing.filter((f) => !f.uploaded && Date.now() - new Date(f.created_at).getTime() > 3_600_000);
  for (const f of abandoned) await drop(db, f);
  if (existing.length - abandoned.length >= MAX_FILES_PER_NOTE) throw new HttpError(400, `A note can hold ${MAX_FILES_PER_NOTE} PDFs`);

  const key = `finance/${db.userId}/${crypto.randomUUID()}.pdf`;
  const { error } = await db.from('finance_files').insert({ note_id: noteId, name, size_bytes: size, storage_key: key });
  if (error) throw error;
  const [file] = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq('storage_key', key));
  // The size is part of the signature, so the link cannot be used for a bigger file.
  const url = await store.link('PUT', key, 600, { 'Content-Type': 'application/pdf', 'Content-Length': String(size) });
  return { fileId: file.id, url };
}

/** Lists the file only once the bucket holds what was promised. */
async function confirm(db: OwnerDb, body: Body) {
  const file = await find(db, body.fileId);
  const stored = await r2().peek(file.storage_key);
  if (!stored) throw new HttpError(400, 'The upload did not arrive. Try again.');
  if (stored.start !== '%PDF-' || stored.size !== file.size_bytes) {
    await drop(db, file);
    throw new HttpError(400, 'That file is not a PDF');
  }
  const { error } = await db.from('finance_files').update({ uploaded: true }).eq('id', file.id);
  if (error) throw error;
  return { ok: true };
}

async function view(db: OwnerDb, body: Body) {
  const file = await find(db, body.fileId);
  const url = await r2().link('GET', file.storage_key, 300, {}, {
    'response-content-type': 'application/pdf',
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
        // Before a note is deleted.
        const files = await rows<FileRow>(db.from('finance_files').select(COLUMNS).eq('note_id', idFrom(body.noteId)));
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
