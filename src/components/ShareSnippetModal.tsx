import { useState } from 'react';
import { Copy, ExternalLink, Link2, Link2Off } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Snippet } from '../lib/snippets';
import { shareUrl } from '../lib/snippetSharing';
import { Modal } from './Modal';

interface ShareSnippetModalProps {
  snippet: Snippet;
  /** The file's link token, if it is shared. */
  token?: string;
  onShare: () => Promise<unknown>;
  onUnshare: () => Promise<unknown>;
  onClose: () => void;
}

export function ShareSnippetModal({ snippet, token, onShare, onUnshare, onClose }: ShareSnippetModalProps) {
  const [busy, setBusy] = useState(false);
  const url = token ? shareUrl(token) : '';

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      console.error(failure, error);
      toast.error(failure);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy. Select the link and copy it.');
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Share ${snippet.file_name}`}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Anyone with the link can read this file’s name, description and code, without signing in. Later edits show up too.
          Check it for passwords and keys first.
        </p>
        {token ? (
          <>
            <input readOnly value={url} onFocus={(e) => e.target.select()} className="input-primary font-mono text-xs" aria-label="Public link" />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost hover:text-destructive" disabled={busy} onClick={() => run(onUnshare, 'Could not stop sharing')}>
                <Link2Off className="h-4 w-4" />
                Stop sharing
              </button>
              <a href={url} target="_blank" rel="noopener noreferrer" className="btn-secondary">
                <ExternalLink className="h-4 w-4" />
                Open
              </a>
              <button type="button" className="btn-primary" onClick={copy}>
                <Copy className="h-4 w-4" />
                Copy link
              </button>
            </div>
          </>
        ) : (
          <div className="flex justify-end">
            <button type="button" className="btn-primary" disabled={busy} onClick={() => run(onShare, 'Could not create the link')}>
              <Link2 className="h-4 w-4" />
              {busy ? 'Creating…' : 'Create public link'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
