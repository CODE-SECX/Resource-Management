import { useMemo } from 'react';
import { sanitizeHtml, sanitizeNoteHtml } from '../../lib/richText';
import { cn } from '../../utils/cn';

// Stored HTML is sanitized again on the way out, in case it was written some other way.
export function RichHtml({ html, className, full = false }: { html: string; className?: string; full?: boolean }) {
  const clean = useMemo(() => (full ? sanitizeNoteHtml(html) : sanitizeHtml(html)), [html, full]);
  return <div className={cn(full ? 'article-content note-rich' : 'english-rich', className)} dangerouslySetInnerHTML={{ __html: clean }} />;
}
