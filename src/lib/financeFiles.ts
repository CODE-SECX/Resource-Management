// PDFs and images on Finance notes and lessons. The finance-files function makes the links; the bytes go straight to R2.
import { callAi } from './ai';
import { supabase } from './supabase';

export interface StoredFile {
  id: string;
  name: string;
  size_bytes: number;
}

const FALLBACK = 'Could not reach file storage. Check that the finance-files function is deployed.';

async function call<T = unknown>(body: Record<string, unknown>): Promise<T> {
  try {
    return await callAi<T>(body, 'finance-files');
  } catch (error) {
    const message = (error as Error).message;
    throw new Error(message === 'AI request failed' ? FALLBACK : message);
  }
}

/** What a file hangs off: a note or a Fundamentals lesson. */
export type FileOwner = { noteId: string } | { lessonId: string };
const column = (owner: FileOwner): [string, string] => ('noteId' in owner ? ['note_id', owner.noteId] : ['lesson_id', owner.lessonId]);

export async function getFiles(owner: FileOwner): Promise<StoredFile[]> {
  const { data, error } = await supabase
    .from('finance_files').select('id, name, size_bytes').eq(...column(owner)).eq('uploaded', true).order('created_at');
  if (error) throw error;
  return data as StoredFile[];
}

export async function uploadFile(owner: FileOwner, file: File) {
  const { fileId, url, contentType } = await call<{ fileId: string; url: string; contentType: string }>(
    { action: 'upload', ...owner, name: file.name, size: file.size });
  const res = await fetch(url, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } }).catch(() => null);
  if (!res?.ok) {
    await call({ action: 'delete', fileId }).catch(() => {});
    throw new Error(res ? 'File storage refused the upload' : 'The upload was blocked. Check your connection and the bucket’s CORS rule.');
  }
  await call({ action: 'confirm', fileId });
}

export const fileLink = (fileId: string) => call<{ url: string }>({ action: 'view', fileId }).then((r) => r.url);
export const deleteFile = (fileId: string) => call({ action: 'delete', fileId });

/** Removes an entry's files from storage, which has to happen before the entry can be deleted. */
export async function purgeFiles(owner: FileOwner) {
  // An error here means there is no files table yet, so there is nothing to remove.
  const { data } = await supabase.from('finance_files').select('id').eq(...column(owner)).limit(1);
  if (data?.length) await call({ action: 'purge', ...owner });
}
