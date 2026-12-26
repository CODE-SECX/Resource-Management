import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Category, Subcategory, Tag } from '../lib/supabase';
import { AUTO, LANGUAGES, inferLanguage } from '../lib/languages';
import { normalizeTags, type Snippet, type SnippetInput } from '../lib/snippets';
import { CodeEditor } from './CodeEditor';
import { Modal } from './Modal';

interface SnippetFormModalProps {
  /** The snippet being edited, or null to add a new one. */
  snippet: Snippet | null;
  categories: Category[];
  subcategories: Subcategory[];
  tagOptions: Tag[];
  onSave: (input: SnippetInput) => Promise<unknown>;
  onClose: () => void;
}

const MAX_SUGGESTIONS = 12;

// Mounted only while open, so every open starts from the snippet it is given.
export function SnippetFormModal({ snippet, categories, subcategories, tagOptions, onSave, onClose }: SnippetFormModalProps) {
  const [fileName, setFileName] = useState(snippet?.file_name ?? '');
  const [language, setLanguage] = useState(snippet?.language ?? AUTO);
  // Once the language is picked by hand, typing the file name stops changing it.
  const [languagePicked, setLanguagePicked] = useState(Boolean(snippet));
  const [description, setDescription] = useState(snippet?.description ?? '');
  const [code, setCode] = useState(snippet?.code ?? '');
  const [categoryId, setCategoryId] = useState(snippet?.category_id ?? '');
  const [subcategoryId, setSubcategoryId] = useState(snippet?.subcategory_id ?? '');
  const [tags, setTags] = useState<string[]>(snippet?.tags ?? []);
  const [tagDraft, setTagDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const subOptions = useMemo(() => subcategories.filter((s) => s.category_id === categoryId), [subcategories, categoryId]);

  // Tags from the taxonomy that fit the chosen folder come first, so they're a click away.
  const suggestions = useMemo(() => {
    const taken = new Set(tags.map((t) => t.toLowerCase()));
    const subIds = new Set(subOptions.map((s) => s.id));
    const rank = (t: Tag) =>
      t.subcategory_id && t.subcategory_id === subcategoryId ? 0
      : t.category_id && t.category_id === categoryId ? 1
      : t.subcategory_id && subIds.has(t.subcategory_id) ? 2
      : 3;
    const seen = new Set<string>();
    return [...tagOptions]
      .sort((a, b) => rank(a) - rank(b))
      .filter((t) => {
        const key = t.name.toLowerCase();
        if (taken.has(key) || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_SUGGESTIONS);
  }, [tagOptions, tags, categoryId, subcategoryId, subOptions]);

  const changeFileName = (value: string) => {
    setFileName(value);
    if (!languagePicked) setLanguage(inferLanguage(value) ?? AUTO);
  };

  const changeCategory = (value: string) => {
    setCategoryId(value);
    if (!subcategories.some((s) => s.id === subcategoryId && s.category_id === value)) setSubcategoryId('');
  };

  const addTags = (raw: string) => {
    const next = normalizeTags([...tags, ...raw.split(',')]);
    setTags(next);
    setTagDraft('');
  };

  const onTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && tagDraft.trim()) {
      e.preventDefault();
      addTags(tagDraft);
    } else if (e.key === 'Backspace' && !tagDraft && tags.length) {
      setTags(tags.slice(0, -1));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = fileName.trim();
    const body = code.replace(/\s+$/, '');
    if (!name || !body.trim()) return;
    setSaving(true);
    try {
      await onSave({
        file_name: name,
        description: description.trim(),
        code: body,
        language,
        category_id: categoryId || null,
        subcategory_id: subcategoryId || null,
        tags: normalizeTags([...tags, ...tagDraft.split(',')]),
      });
      toast.success('Snippet saved');
      onClose();
    } catch {
      // The caller already showed the error; keep the form open so nothing typed is lost.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={snippet ? 'Edit snippet' : 'Add snippet'} size="xl">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
          <div className="form-group">
            <label htmlFor="snippet-name" className="form-label">File name</label>
            <input
              id="snippet-name"
              value={fileName}
              onChange={(e) => changeFileName(e.target.value)}
              className="input-primary font-mono"
              placeholder="docker-compose.yml"
              maxLength={200}
              autoComplete="off"
              autoFocus
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="snippet-language" className="form-label">Language</label>
            <select
              id="snippet-language"
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setLanguagePicked(true);
              }}
              className="input-primary"
            >
              <option value={AUTO}>Auto-detect</option>
              {LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-group">
          <label htmlFor="snippet-description" className="form-label">Description (optional)</label>
          <textarea
            id="snippet-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="input-primary"
            rows={2}
            placeholder="What it does and when to use it"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="form-group">
            <label htmlFor="snippet-category" className="form-label">Category</label>
            <select id="snippet-category" value={categoryId} onChange={(e) => changeCategory(e.target.value)} className="input-primary">
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="snippet-subcategory" className="form-label">Sub-category</label>
            <select
              id="snippet-subcategory"
              value={subcategoryId}
              onChange={(e) => setSubcategoryId(e.target.value)}
              className="input-primary disabled:opacity-60"
              disabled={!categoryId}
            >
              <option value="">{categoryId ? 'No sub-category' : 'Pick a category first'}</option>
              {subOptions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-group">
          <label htmlFor="snippet-tags" className="form-label">Tags</label>
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-input bg-card px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/40">
            {tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                {t}
                <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`} className="hover:text-destructive">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <input
              id="snippet-tags"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={onTagKeyDown}
              onBlur={() => tagDraft.trim() && addTags(tagDraft)}
              className="min-w-[10rem] flex-1 border-0 bg-transparent p-1 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0"
              placeholder={tags.length ? 'Add another…' : 'Type a tag, press Enter'}
              autoComplete="off"
            />
          </div>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs text-muted-foreground">From your taxonomy:</span>
              {suggestions.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTags(normalizeTags([...tags, t.name]))}
                  className="rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  + {t.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="form-group">
          <label htmlFor="snippet-code" className="form-label">Code</label>
          <CodeEditor id="snippet-code" value={code} language={language} onChange={setCode} placeholder="Paste or type your code here…" />
          <p className="form-hint">
            Tab indents, Shift+Tab outdents (press Esc first to move focus away). Code is only stored and displayed, it is never run.
          </p>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn-ghost">Cancel</button>
          <button type="submit" className="btn-primary" disabled={saving || !fileName.trim() || !code.trim()}>
            {saving ? 'Saving…' : 'Save snippet'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
