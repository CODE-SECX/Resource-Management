import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import { highlightCode } from '../lib/highlight';
import { languageLabel } from '../lib/languages';
import { cn } from '../utils/cn';

interface CodeBlockProps {
  code: string;
  language: string;
  /** Lines shown before "Show all". Omit to always show everything. */
  collapseAfter?: number;
  className?: string;
}

const LINE_HEIGHT_REM = 1.6 * (13 / 16);

// Read-only, syntax-coloured view of stored code. The code is rendered as text, never run.
export function CodeBlock({ code, language, collapseAfter, className }: CodeBlockProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const html = useMemo(() => highlightCode(code, language), [code, language]);
  const lineCount = useMemo(() => code.split('\n').length, [code]);
  const gutter = useMemo(() => Array.from({ length: lineCount }, (_, i) => i + 1).join('\n'), [lineCount]);
  const collapsible = collapseAfter !== undefined && lineCount > collapseAfter + 2;
  const collapsed = collapsible && !expanded;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      toast.success('Code copied');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  return (
    <div className={cn('code-theme overflow-hidden rounded-lg border', className)} style={{ borderColor: 'var(--code-border)' }}>
      <div
        className="flex items-center justify-between gap-3 px-3 py-1.5 text-xs"
        style={{ background: 'var(--code-bar)', color: 'var(--code-gutter)', borderBottom: '1px solid var(--code-border)' }}
      >
        <span className="truncate">
          {languageLabel(language)} · {lineCount} {lineCount === 1 ? 'line' : 'lines'}
        </span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{ color: 'var(--code-fg)' }}
          aria-label="Copy code"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <div
        className="code-surface flex overflow-auto"
        style={{ background: 'var(--code-bg)', maxHeight: collapsed ? `${collapseAfter! * LINE_HEIGHT_REM + 1.5}rem` : '75vh' }}
      >
        <pre
          aria-hidden="true"
          className="sticky left-0 m-0 shrink-0 select-none py-3 pl-3 pr-3 text-right"
          style={{ background: 'var(--code-bg)', color: 'var(--code-gutter)' }}
        >
          {gutter}
        </pre>
        {/* The highlighter escapes the source, so only its own colour <span>s are ever inserted here. */}
        <pre className="m-0 min-w-0 flex-1 py-3 pr-4">
          <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} style={{ background: 'transparent', padding: 0 }} />
        </pre>
      </div>

      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-center gap-1.5 py-1.5 text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          style={{ background: 'var(--code-bar)', color: 'var(--code-fg)', borderTop: '1px solid var(--code-border)' }}
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {expanded ? 'Show less' : `Show all ${lineCount} lines`}
        </button>
      )}
    </div>
  );
}
