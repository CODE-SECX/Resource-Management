import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { RichTextEditor } from '../RichTextEditor';
import { findDuplicate, saveEntry, type Entry, type Taxonomy } from '../../lib/english';
import type { Kind } from '../../lib/englishParams';
import { cleanRichText } from '../../lib/richText';

interface EntryFormProps {
  kind: Kind;
  /** The entry being edited, or null to add a new one. */
  entry: Entry | null;
  taxonomy: Taxonomy;
  /** `addAnother` is true when the form should stay open for the next entry. */
  onSaved: (entry: Entry, addAnother: boolean) => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function EntryForm({ kind, entry, taxonomy, onSaved, onCancel, onDirtyChange }: EntryFormProps) {
  const [title, setTitle] = useState(entry?.title ?? '');
  const [meaning, setMeaning] = useState(entry?.meaning_html ?? '');
  const [context, setContext] = useState(entry?.context_html ?? '');
  const [reference, setReference] = useState(() => taxonomy.references.find((r) => r.id === entry?.reference_id)?.name ?? '');
  const [categoryId, setCategoryId] = useState(entry?.category_id ?? '');
  const [subcategoryId, setSubcategoryId] = useState(entry?.subcategory_id ?? '');
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Changing it remounts the editors, which is how they are emptied for the next entry.
  const [round, setRound] = useState(0);
  const titleRef = useRef<HTMLInputElement>(null);

  const noun = kind === 'vocabulary' ? 'word' : 'title';

  useEffect(() => {
    const value = title.trim();
    setDuplicateId(null);
    if (!value) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      findDuplicate(kind, value, entry?.id)
        .then((id) => !cancelled && setDuplicateId(id))
        .catch((error) => console.error('Error checking for duplicates:', error));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kind, title, entry?.id, round]);

  const submit = async (addAnother: boolean) => {
    if (!title.trim() || saving) return;
    const m = cleanRichText(kind === 'vocabulary' ? meaning : '');
    const c = cleanRichText(context);
    setSaving(true);
    try {
      const saved = await saveEntry(entry?.id ?? null, {
        kind,
        title: title.trim(),
        meaning_html: m.html,
        meaning_text: m.text,
        context_html: c.html,
        context_text: c.text,
        reference,
        category_id: categoryId || null,
        subcategory_id: subcategoryId || null,
      });
      toast.success(`Saved “${saved.title}”`);
      onDirtyChange?.(false);
      if (addAnother) {
        // Category, subcategory and reference stay, as the next word usually shares them.
        setTitle('');
        setMeaning('');
        setContext('');
        setRound((n) => n + 1);
        titleRef.current?.focus();
      }
      onSaved(saved, addAnother);
    } catch (error) {
      console.error('Error saving entry:', error);
      toast.error('Failed to save. Your text is still here.');
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(false);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit(e.shiftKey && !entry);
    }
  };

  const subOptions = taxonomy.subcategories.filter((s) => s.category_id === categoryId);

  return (
    <form onSubmit={onSubmit} onKeyDown={onKeyDown} onInput={() => onDirtyChange?.(true)} className="space-y-4">
      <div className="form-group">
        <label htmlFor="english-title" className="form-label">{kind === 'vocabulary' ? 'Word' : 'Title'} (required)</label>
        <input
          id="english-title"
          ref={titleRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="input-primary text-base"
          maxLength={200}
          autoComplete="off"
          autoFocus
          required
          aria-describedby="english-duplicate"
        />
        <p id="english-duplicate" role="status" className="text-sm text-muted-foreground empty:hidden">
          {duplicateId && (
            <>
              This {noun} already exists.{' '}
              <Link to={`/my-english/${duplicateId}`} className="font-medium text-primary underline">Open it</Link>
            </>
          )}
        </p>
      </div>

      {kind === 'vocabulary' && (
        <div className="form-group">
          <span className="form-label">Meaning</span>
          <RichTextEditor key={`m${round}`} variant="basic" label="Meaning" value={meaning} onChange={(v, source) => { setMeaning(v); if (source === 'user') onDirtyChange?.(true); }} placeholder="What it means" />
        </div>
      )}

      <div className="form-group">
        <span className="form-label">Context</span>
        <RichTextEditor key={`c${round}`} variant="basic" label="Context" value={context} onChange={(v, source) => { setContext(v); if (source === 'user') onDirtyChange?.(true); }} placeholder={kind === 'vocabulary' ? 'Where you saw it, example sentences' : 'Notes for this lesson'} />
      </div>

      <div className="form-group">
        <label htmlFor="english-reference" className="form-label">Reference</label>
        <input
          id="english-reference"
          list="english-reference-options"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          className="input-primary"
          maxLength={200}
          autoComplete="off"
          placeholder="Book, person, show… type a new one or pick an existing one"
        />
        <datalist id="english-reference-options">
          {taxonomy.references.map((r) => (
            <option key={r.id} value={r.name} />
          ))}
        </datalist>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="form-group">
          <label htmlFor="english-category" className="form-label">Category</label>
          <select
            id="english-category"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setSubcategoryId('');
            }}
            className="input-primary"
          >
            <option value="">No category</option>
            {taxonomy.categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="english-subcategory" className="form-label">Subcategory</label>
          <select
            id="english-subcategory"
            value={subcategoryId}
            onChange={(e) => setSubcategoryId(e.target.value)}
            className="input-primary disabled:opacity-60"
            disabled={!categoryId}
          >
            <option value="">{categoryId ? 'No subcategory' : 'Pick a category first'}</option>
            {subOptions.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <span className="w-full text-xs text-muted-foreground">
          Ctrl+Enter saves{!entry && ', Ctrl+Shift+Enter saves and adds another'}
        </span>
        <button type="button" onClick={onCancel} className="btn-ghost">Cancel</button>
        {!entry && (
          <button type="button" onClick={() => submit(true)} className="btn-secondary" disabled={saving || !title.trim()}>
            Save and add another
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={saving || !title.trim()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
