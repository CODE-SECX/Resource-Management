import { useMemo } from 'react';
import { sanitizeHtml } from '../../lib/richText';
import { cn } from '../../utils/cn';

// Stored HTML is sanitized again on the way out, in case it was written some other way.
export function RichHtml({ html, className }: { html: string; className?: string }) {
  const clean = useMemo(() => sanitizeHtml(html), [html]);
  return <div className={cn('english-rich', className)} dangerouslySetInnerHTML={{ __html: clean }} />;
}
