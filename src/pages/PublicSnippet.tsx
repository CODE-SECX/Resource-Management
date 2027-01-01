import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertCircle, Download, FileCode } from 'lucide-react';
import { CodeBlock } from '../components/CodeBlock';
import { getSharedSnippet, type SharedSnippet } from '../lib/snippetSharing';

// What a visitor sees at /share/code/:token. The code is shown as text, never run.
export default function PublicSnippet() {
  const { token = '' } = useParams<{ token: string }>();
  // undefined: loading. null: no such link.
  const [snippet, setSnippet] = useState<SharedSnippet | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getSharedSnippet(token)
      .then((found) => !cancelled && setSnippet(found))
      .catch((error) => {
        console.error('Error loading shared code:', error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([snippet!.code], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = snippet!.file_name;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!snippet) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 text-center">
        {snippet === undefined && !failed ? (
          <div className="loading-spinner h-8 w-8" role="status" aria-label="Loading" />
        ) : (
          <div>
            <AlertCircle className="mx-auto mb-3 h-12 w-12 text-destructive" />
            <h1 className="text-xl font-bold text-foreground">{failed ? 'Could not load the file' : 'Link not found'}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {failed ? 'Check your connection and reload.' : 'This link is wrong or is no longer shared.'}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-4xl space-y-4 px-4 py-8">
      <header className="flex flex-wrap items-start gap-3">
        <FileCode className="mt-1 h-6 w-6 text-primary" />
        <div className="min-w-0 flex-1">
          <h1 className="break-all font-mono text-lg font-semibold text-foreground">{snippet.file_name}</h1>
          <p className="text-xs text-muted-foreground">Updated {new Date(snippet.updated_at).toLocaleDateString()}</p>
        </div>
        <button type="button" onClick={download} className="btn-secondary">
          <Download className="h-4 w-4" />
          Download
        </button>
      </header>
      {snippet.description && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{snippet.description}</p>}
      <CodeBlock code={snippet.code} language={snippet.language} />
    </main>
  );
}
