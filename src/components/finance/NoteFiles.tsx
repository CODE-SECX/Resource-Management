import { useCallback, useRef, useState } from 'react';
import { ExternalLink, FileText, Trash2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { useLoad } from '../../hooks/useLoad';
import { MAX_PDF_BYTES } from '../../lib/financeCore';
import { deletePdf, getNoteFiles, pdfLink, uploadPdf, type NoteFile } from '../../lib/financeFiles';

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function NoteFiles({ noteId }: { noteId: string }) {
  const load = useCallback(() => getNoteFiles(noteId), [noteId]);
  const { data, failed, reload } = useLoad(load);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    setBusy(true);
    for (const file of files) {
      try {
        if (!/\.pdf$/i.test(file.name)) throw new Error('Only PDF files can be attached');
        if (file.size > MAX_PDF_BYTES) throw new Error(`A PDF can be at most ${MAX_PDF_BYTES / 1024 / 1024} MB`);
        await uploadPdf(noteId, file);
        toast.success(`Added ${file.name}`);
      } catch (error) {
        console.error('Error uploading PDF:', error);
        toast.error(`${file.name}: ${(error as Error).message}`);
      }
    }
    setBusy(false);
    reload();
  };

  const open = async (file: NoteFile) => {
    // Opened during the click, or the browser would block it as a pop-up.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await pdfLink(file.id);
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch (error) {
      tab?.close();
      console.error('Error opening PDF:', error);
      toast.error((error as Error).message);
    }
  };

  const remove = async (file: NoteFile) => {
    if (!confirm(`Delete “${file.name}”? This cannot be undone.`)) return;
    try {
      await deletePdf(file.id);
      reload();
    } catch (error) {
      console.error('Error deleting PDF:', error);
      toast.error((error as Error).message);
    }
  };

  return (
    <section className="card space-y-3 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg">PDFs</h2>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" />
          {busy ? 'Uploading…' : 'Add PDF'}
        </button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) void add(files);
          }}
        />
      </div>
      {failed && <p role="alert" className="text-sm text-muted-foreground">Could not load the PDFs. Check your connection and reload.</p>}
      {data?.length === 0 && <p className="text-sm text-muted-foreground">No PDFs yet. Attach a report or a statement to keep it with this note.</p>}
      {data && data.length > 0 && (
        <ul className="space-y-1">
          {data.map((file) => (
            <li key={file.id} className="flex items-center gap-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <button type="button" className="flex min-w-0 items-center gap-2 text-left font-medium hover:text-primary" onClick={() => open(file)} title="Open in a new tab">
                <span className="min-w-0 break-all">{file.name}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
              <span className="shrink-0 text-xs text-muted-foreground">{size(file.size_bytes)}</span>
              <button type="button" className="btn-ghost ml-auto px-2 py-1 hover:text-destructive" aria-label={`Delete ${file.name}`} title="Delete" onClick={() => remove(file)}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
