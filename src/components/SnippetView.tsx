import { ChevronRight, FileCode, Pencil, Share2, Trash2 } from 'lucide-react';
import type { SnippetCategory, SnippetSubcategory } from '../lib/snippetCategories';
import type { Snippet } from '../lib/snippets';
import { CodeBlock } from './CodeBlock';

interface SnippetViewProps {
  snippet: Snippet;
  category?: SnippetCategory;
  subcategory?: SnippetSubcategory;
  /** Has a public link. */
  shared?: boolean;
  onShare: () => void;
  /** Collapse long code after this many lines (omit to show it all). */
  collapseAfter?: number;
  onEdit: () => void;
  onDelete: () => void;
}

// One snippet: where it lives, what it is, and the code itself.
export function SnippetView({ snippet, category, subcategory, collapseAfter, shared, onShare, onEdit, onDelete }: SnippetViewProps) {
  return (
    <article className="card overflow-hidden">
      <header className="flex items-start gap-3 px-4 py-3">
        <FileCode className="mt-0.5 h-5 w-5 text-primary" />
        <div className="min-w-0 flex-1">
          <h3 className="break-all font-mono text-sm font-semibold text-foreground sm:text-base">{snippet.file_name}</h3>
          {category && (
            <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: category.color }} />
              {category.name}
              {subcategory && (
                <>
                  <ChevronRight className="h-3 w-3" />
                  {subcategory.name}
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center">
          <button
            onClick={onShare}
            className={shared ? 'btn-ghost text-primary' : 'btn-ghost'}
            aria-label={shared ? 'Public link (shared)' : 'Share snippet'}
            title={shared ? 'Shared publicly' : 'Share'}
          >
            <Share2 className="h-4 w-4" />
            {shared && <span className="text-xs font-medium">Public</span>}
          </button>
          <button onClick={onEdit} className="btn-ghost" aria-label="Edit snippet" title="Edit">
            <Pencil className="h-4 w-4" />
          </button>
          <button onClick={onDelete} className="btn-ghost hover:text-destructive" aria-label="Delete snippet" title="Delete">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      {(snippet.description || snippet.tags.length > 0) && (
        <div className="space-y-2 px-4 pb-3">
          {snippet.description && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{snippet.description}</p>}
          {snippet.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {snippet.tags.map((t) => (
                <span key={t} className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{t}</span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="px-4 pb-4">
        <CodeBlock code={snippet.code} language={snippet.language} collapseAfter={collapseAfter} />
      </div>
    </article>
  );
}
