import { useEffect, useMemo, useState } from 'react';
import { Copy, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { buildCommand, editKey, isValue, parseCommand, segmentText, type Edits, type Segment } from '../lib/commandParts';
import { DRAFT_MINUTES, loadDraft, saveDraft } from '../lib/commandDrafts';
import type { Command } from '../lib/commands';
import { Modal } from './Modal';

interface ChangeCommandModalProps {
  item: Command;
  onClose: () => void;
}

// Click a part of the command, type the new value, copy. The saved command is never modified.
export function ChangeCommandModal({ item, onClose }: ChangeCommandModalProps) {
  const segments = useMemo(() => parseCommand(item.command), [item.command]);
  const [edits, setEdits] = useState<Edits>(() => loadDraft(item.id)?.edits ?? {});
  const [selected, setSelected] = useState<Segment | null>(null);

  // One chip per distinct value, so common changes don't need hunting through the command.
  const values = useMemo(() => [...new Map(segments.filter(isValue).map((s) => [editKey(s), s])).values()], [segments]);
  const result = buildCommand(segments, edits);
  const changed = result !== item.command;

  // Forget the values on screen too once the saved draft expires.
  useEffect(() => {
    const expiresAt = loadDraft(item.id)?.expiresAt;
    if (!expiresAt) return;
    const timeout = setTimeout(() => {
      saveDraft(item.id, {});
      setEdits({});
    }, expiresAt - Date.now());
    return () => clearTimeout(timeout);
  }, [item.id, edits]);

  const update = (next: Edits) => {
    saveDraft(item.id, next);
    setEdits(next);
  };

  const change = (segment: Segment, value: string) => {
    const next = { ...edits };
    if (value && value !== segment.text) next[editKey(segment)] = value;
    else delete next[editKey(segment)];
    update(next);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result);
      toast.success('Command copied');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const isSelected = (s: Segment) => !!selected && editKey(s) === editKey(selected);
  const isEdited = (s: Segment) => !!s.label && !!edits[editKey(s)];

  const partClass = (s: Segment) => {
    const base = 'cursor-pointer rounded px-0.5 text-left transition-colors';
    if (isSelected(s)) return `${base} bg-primary text-primary-foreground`;
    if (isEdited(s)) return `${base} bg-success/20 text-success`;
    if (isValue(s)) return `${base} bg-primary/10 text-primary hover:bg-primary/20`;
    return `${base} hover:bg-accent`;
  };

  return (
    <Modal isOpen onClose={onClose} title="Change command" size="xl">
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Click a highlighted part and type the new value. Your saved command stays as it is.
        </p>

        <div className="whitespace-pre-wrap break-all rounded-lg border border-border bg-muted/40 p-4 font-mono text-sm leading-7">
          {segments.map((s, i) =>
            s.label ? (
              <span
                key={i}
                role="button"
                tabIndex={0}
                title={`Change ${s.label.toLowerCase()}`}
                onClick={() => setSelected(s)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(s);
                  }
                }}
                className={partClass(s)}
              >
                {segmentText(s, edits)}
              </span>
            ) : (
              <span key={i}>{s.text}</span>
            )
          )}
        </div>

        {values.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {values.map((s) => (
              <button
                key={editKey(s)}
                type="button"
                onClick={() => setSelected(s)}
                className={`max-w-full truncate rounded-full border px-3 py-1 text-xs transition-colors ${
                  isSelected(s) ? 'border-primary bg-primary/10' : 'border-border hover:bg-accent'
                }`}
              >
                <span className="font-semibold">{s.label}</span>{' '}
                <span className={`font-mono ${isEdited(s) ? 'text-success' : 'text-muted-foreground'}`}>
                  {edits[editKey(s)] || s.text}
                </span>
              </button>
            ))}
          </div>
        )}

        {selected && (
          <div className="form-group">
            <label htmlFor="command-part" className="form-label">
              New {selected.label!.toLowerCase()} <span className="font-normal text-muted-foreground">(was {selected.text})</span>
            </label>
            <input
              id="command-part"
              key={editKey(selected)}
              value={edits[editKey(selected)] ?? ''}
              onChange={(e) => change(selected, e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && setSelected(null)}
              placeholder={selected.text}
              className="input-primary font-mono"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoFocus
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="text-xs text-muted-foreground">
            Changes are remembered in this browser for {DRAFT_MINUTES} minutes.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-ghost"
              disabled={!changed}
              onClick={() => {
                update({});
                setSelected(null);
              }}
            >
              <RotateCcw className="h-4 w-4" />
              Reset
            </button>
            <button type="button" className="btn-primary" onClick={copy}>
              <Copy className="h-4 w-4" />
              {changed ? 'Copy new command' : 'Copy command'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
