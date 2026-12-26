import { useLayoutEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import { highlightCode } from '../lib/highlight';

interface CodeEditorProps {
  value: string;
  language: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
}

const INDENT = '  ';
const lineStart = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1;

// A plain textarea laid over a highlighted copy of its own text, so typing looks like an editor.
// Text only: nothing typed here is ever evaluated.
export function CodeEditor({ value, language, onChange, id, placeholder }: CodeEditorProps) {
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLPreElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  // Tab indents while the editor is focused. Escape hands Tab back to the page for keyboard users.
  const trapTab = useRef(true);

  // A trailing newline would collapse in <pre>, hiding the last empty line the caret sits on.
  const html = useMemo(() => highlightCode(value, language) + '\n', [value, language]);

  useLayoutEffect(() => {
    if (pendingSelection.current && areaRef.current) {
      areaRef.current.setSelectionRange(...pendingSelection.current);
      pendingSelection.current = null;
    }
  });

  const edit = (next: string, start: number, end = start) => {
    pendingSelection.current = [start, end];
    onChange(next);
  };

  const syncScroll = () => {
    const area = areaRef.current;
    const back = backdropRef.current;
    if (area && back) {
      back.scrollTop = area.scrollTop;
      back.scrollLeft = area.scrollLeft;
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const area = e.currentTarget;
    const { selectionStart: start, selectionEnd: end } = area;

    if (e.key === 'Escape' && trapTab.current) {
      // First Escape only releases Tab; it must not also close the dialog around the editor.
      trapTab.current = false;
      e.nativeEvent.stopPropagation();
      return;
    }
    if (e.key !== 'Escape') trapTab.current = true;

    if (e.key === 'Tab' && trapTab.current) {
      e.preventDefault();
      const multiLine = value.slice(start, end).includes('\n');
      if (!multiLine && !e.shiftKey) {
        edit(value.slice(0, start) + INDENT + value.slice(end), start + INDENT.length);
        return;
      }
      // Indent or outdent every selected line.
      const from = lineStart(value, start);
      const block = value.slice(from, end);
      const lines = block.split('\n');
      const changed = e.shiftKey
        ? lines.map((l) => (l.startsWith(INDENT) ? l.slice(INDENT.length) : l.replace(/^ ?/, '')))
        : lines.map((l) => INDENT + l);
      const next = value.slice(0, from) + changed.join('\n') + value.slice(end);
      const delta = changed.join('\n').length - block.length;
      const firstDelta = changed[0].length - lines[0].length;
      edit(next, Math.max(from, start + firstDelta), end + delta);
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Keep the indentation of the current line, and add one level after an opening bracket.
      e.preventDefault();
      const line = value.slice(lineStart(value, start), start);
      const indent = line.match(/^[ \t]*/)![0];
      const extra = /[{[(:]\s*$/.test(line) ? INDENT : '';
      const insert = '\n' + indent + extra;
      edit(value.slice(0, start) + insert + value.slice(end), start + insert.length);
    }
  };

  const text = 'code-surface whitespace-pre p-3 pb-10';
  return (
    <div
      className="code-theme relative h-72 min-h-[10rem] resize-y overflow-hidden rounded-lg border focus-within:ring-2 focus-within:ring-ring/40"
      style={{ borderColor: 'var(--code-border)', background: 'var(--code-bg)' }}
    >
      <pre ref={backdropRef} aria-hidden="true" className={`${text} pointer-events-none absolute inset-0 m-0 overflow-hidden`}>
        <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} style={{ background: 'transparent', padding: 0 }} />
      </pre>
      <textarea
        ref={areaRef}
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={syncScroll}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        wrap="off"
        className={`${text} absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent outline-none placeholder:[-webkit-text-fill-color:var(--code-gutter)] focus-visible:ring-0 focus-visible:ring-offset-0`}
        style={{ color: 'transparent', caretColor: 'var(--code-fg)', WebkitTextFillColor: 'transparent' }}
      />
    </div>
  );
}
