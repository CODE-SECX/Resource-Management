import { useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { RichTextEditor } from '../RichTextEditor';
import { saveNote } from '../../lib/finance';
import { KINDS, TEMPLATES, TOPICS, type Note, type NoteKind } from '../../lib/financeCore';
import { cleanNoteRichText } from '../../lib/richText';
import { cn } from '../../utils/cn';

interface NoteFormProps {
  /** The note being edited, or null to add a new one. */
  note: Note | null;
  /** Topics already in use, offered as suggestions. */
  topics: string[];
  onSaved: (note: Note) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function NoteForm({ note, topics, onSaved, onCancel, onDirtyChange }: NoteFormProps) {
  const [kind, setKind] = useState<NoteKind>(note?.kind ?? 'concept');
  const [title, setTitle] = useState(note?.title ?? '');
  const [summary, setSummary] = useState(note?.summary ?? '');
  const [topic, setTopic] = useState(note?.topic ?? '');
  const [source, setSource] = useState(note?.source ?? '');
  const [happenedOn, setHappenedOn] = useState(note?.happened_on ?? '');
  const [sections, setSections] = useState<Record<string, string>>(note?.sections ?? {});
  const [saving, setSaving] = useState(false);
  const template = TEMPLATES[kind];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    const cleaned = template.sections.map((s) => [s.key, cleanNoteRichText(sections[s.key] ?? '')] as const);
    setSaving(true);
    try {
      const saved = await saveNote(note?.id ?? null, {
        kind,
        title: title.trim(),
        summary: summary.trim(),
        topic: topic.trim(),
        source: source.trim(),
        happened_on: kind === 'event' ? happenedOn || null : null,
        sections: Object.fromEntries(cleaned.filter(([, v]) => v.html).map(([key, v]) => [key, v.html])),
        body_text: cleaned.map(([, v]) => v.text).filter(Boolean).join('\n'),
      });
      toast.success(`Saved “${saved.title}”`);
      onDirtyChange(false);
      onSaved(saved);
    } catch (error) {
      console.error('Error saving finance note:', error);
      toast.error('Failed to save. Your text is still here.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} onInput={() => onDirtyChange(true)} className="space-y-4">
      {/* The kind decides the structure, so it is fixed once saved. */}
      {!note && (
        <div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of note">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={k === kind}
                onClick={() => setKind(k)}
                className={cn(
                  'rounded-full border px-4 py-2 text-sm font-medium',
                  k === kind ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:border-primary/40'
                )}
              >
                {TEMPLATES[k].label}
              </button>
            ))}
          </div>
          <p className="form-hint">{template.hint}</p>
        </div>
      )}
      <div className="form-group">
        <label htmlFor="finance-title" className="form-label">Title (required)</label>
        <input id="finance-title" value={title} onChange={(e) => setTitle(e.target.value)} className="input-primary text-base" maxLength={200} required autoFocus autoComplete="off" />
      </div>
      <div className="form-group">
        <label htmlFor="finance-summary" className="form-label">In one line</label>
        <input id="finance-summary" value={summary} onChange={(e) => setSummary(e.target.value)} className="input-primary" maxLength={500} placeholder="Explain it as you would to a friend" autoComplete="off" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="form-group">
          <label htmlFor="finance-topic" className="form-label">Topic</label>
          <input id="finance-topic" list="finance-topics" value={topic} onChange={(e) => setTopic(e.target.value)} className="input-primary" maxLength={100} autoComplete="off" />
          <datalist id="finance-topics">
            {[...new Set([...topics, ...TOPICS])].map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
        {kind === 'event' && (
          <div className="form-group">
            <label htmlFor="finance-date" className="form-label">When it happened</label>
            <input id="finance-date" type="date" value={happenedOn} onChange={(e) => setHappenedOn(e.target.value)} className="input-primary" />
          </div>
        )}
      </div>
      {template.sections.map((s) => (
        <div key={`${kind}-${s.key}`} className="form-group">
          <span className="form-label">{s.label}</span>
          <RichTextEditor
            label={s.label}
            placeholder={s.prompt}
            value={sections[s.key] ?? ''}
            onChange={(value, from) => {
              setSections((prev) => ({ ...prev, [s.key]: value }));
              if (from === 'user') onDirtyChange(true);
            }}
          />
        </div>
      ))}
      <div className="form-group">
        <label htmlFor="finance-source" className="form-label">Source</label>
        <input id="finance-source" value={source} onChange={(e) => setSource(e.target.value)} className="input-primary" maxLength={500} placeholder="Book, article, link, person" autoComplete="off" />
      </div>
      {!note && <p className="form-hint">To attach PDFs or images, save the note first.</p>}
      <div className="flex justify-end gap-3 pt-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}
