// PDFs on Finance notes. The finance-files function makes the links; the bytes go straight to R2.
import { callAi } from './ai';
import { supabase } from './supabase';

export interface NoteFile {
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

export async function getNoteFiles(noteId: string): Promise<NoteFile[]> {
  const { data, error } = await supabase
    .from('finance_files').select('id, name, size_bytes').eq('note_id', noteId).eq('uploaded', true).order('created_at');
  if (error) throw error;
  return data as NoteFile[];
}

export async function uploadPdf(noteId: string, file: File) {
  const { fileId, url } = await call<{ fileId: string; url: string }>({ action: 'upload', noteId, name: file.name, size: file.size });
  const res = await fetch(url, { method: 'PUT', body: file, headers: { 'Content-Type': 'application/pdf' } }).catch(() => null);
  if (!res?.ok) {
    await call({ action: 'delete', fileId }).catch(() => {});
    throw new Error(res ? 'File storage refused the upload' : 'The upload was blocked. Check your connection and the bucket’s CORS rule.');
  }
  await call({ action: 'confirm', fileId });
}

export const pdfLink = (fileId: string) => call<{ url: string }>({ action: 'view', fileId }).then((r) => r.url);
export const deletePdf = (fileId: string) => call({ action: 'delete', fileId });

/** Removes a note's files from storage, which has to happen before the note can be deleted. */
export async function purgeNoteFiles(noteId: string) {
  // An error here means there is no files table yet, so there is nothing to remove.
  const { data } = await supabase.from('finance_files').select('id').eq('note_id', noteId).limit(1);
  if (data?.length) await call({ action: 'purge', noteId });
}
