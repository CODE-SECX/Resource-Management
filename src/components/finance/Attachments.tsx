import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { useLoad } from '../../hooks/useLoad';
import { fileType, FILE_TYPES, MAX_FILE_BYTES } from '../../lib/financeCore';
import { deleteFile, fileLink, getFiles, uploadFile, type FileOwner, type StoredFile } from '../../lib/financeFiles';

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const isImage = (name: string) => fileType(name)?.startsWith('image/') ?? false;
const ACCEPT = [...new Set([...Object.values(FILE_TYPES), ...Object.keys(FILE_TYPES).map((e) => `.${e}`)])].join(',');

/** A small preview of an uploaded image, or an icon while it loads or if it can't. */
function Thumbnail({ file }: { file: StoredFile }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let cancelled = false;
    fileLink(file.id).then((next) => { if (!cancelled) setUrl(next); }).catch((error) => console.warn('Preview not loaded', error));
    return () => { cancelled = true; };
  }, [file.id]);
  return url
    ? <img src={url} alt="" className="h-12 w-12 shrink-0 rounded-md border border-border object-cover" />
    : <ImageIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />;
}

export function Attachments({ owner }: { owner: FileOwner }) {
  const noteId = 'noteId' in owner ? owner.noteId : undefined;
  const lessonId = 'lessonId' in owner ? owner.lessonId : undefined;
  const load = useCallback(() => getFiles(noteId ? { noteId } : { lessonId: lessonId! }), [noteId, lessonId]);
  const { data, failed, reload } = useLoad(load);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    setBusy(true);
    for (const file of files) {
      try {
        if (!fileType(file.name)) throw new Error('Only PDFs and images (PNG, JPG, GIF, WebP) can be attached');
        if (file.size > MAX_FILE_BYTES) throw new Error(`A file can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB`);
        await uploadFile(owner, file);
        toast.success(`Added ${file.name}`);
      } catch (error) {
        console.error('Error uploading file:', error);
        toast.error(`${file.name}: ${(error as Error).message}`);
      }
    }
    setBusy(false);
    reload();
  };

  const open = async (file: StoredFile) => {
    // Opened during the click, or the browser would block it as a pop-up.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await fileLink(file.id);
      if (tab) tab.location.replace(url);
      else window.location.assign(url);
    } catch (error) {
      tab?.close();
      console.error('Error opening file:', error);
      toast.error((error as Error).message);
    }
  };

  const remove = async (file: StoredFile) => {
    if (!confirm(`Delete “${file.name}”? This cannot be undone.`)) return;
    try {
      await deleteFile(file.id);
      reload();
    } catch (error) {
      console.error('Error deleting file:', error);
      toast.error((error as Error).message);
    }
  };

  return (
    <section className="card space-y-3 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg">PDFs and images</h2>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" />
          {busy ? 'Uploading…' : 'Add files'}
        </button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) void add(files);
          }}
        />
      </div>
      {failed && <p role="alert" className="text-sm text-muted-foreground">Could not load the files. Check your connection and reload.</p>}
      {data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing attached yet. Add a report, a chart or a screenshot to keep it here.</p>}
      {data && data.length > 0 && (
        <ul className="space-y-1">
          {data.map((file) => (
            <li key={file.id} className="flex items-center gap-2 text-sm">
              {isImage(file.name) ? <Thumbnail file={file} /> : <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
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
