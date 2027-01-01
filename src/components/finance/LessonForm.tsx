import { useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { RichTextEditor } from '../RichTextEditor';
import { saveLesson } from '../../lib/finance';
import { LEVELS, TOPICS, type Lesson, type Level } from '../../lib/financeCore';
import { cleanNoteRichText } from '../../lib/richText';

interface LessonFormProps {
  /** The lesson being edited, or null to add a new one. */
  lesson: Lesson | null;
  /** Topics already in use, offered as suggestions. */
  topics: string[];
  onSaved: (lesson: Lesson) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}

export function LessonForm({ lesson, topics, onSaved, onCancel, onDirtyChange }: LessonFormProps) {
  const [title, setTitle] = useState(lesson?.title ?? '');
  const [topic, setTopic] = useState(lesson?.topic ?? '');
  const [level, setLevel] = useState<Level>(lesson?.level ?? 'Beginner');
  const [url, setUrl] = useState(lesson?.url ?? '');
  const [content, setContent] = useState(lesson?.content ?? '');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    const cleaned = cleanNoteRichText(content);
    setSaving(true);
    try {
      const saved = await saveLesson(lesson?.id ?? null, {
        title: title.trim(), topic: topic.trim(), level, url: url.trim(), content: cleaned.html, body_text: cleaned.text,
      });
      onDirtyChange(false);
      toast.success('Saved');
      onSaved(saved);
    } catch (error) {
      console.error('Error saving lesson:', error);
      toast.error('Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} onInput={() => onDirtyChange(true)} className="space-y-4">
      <div className="form-group">
        <label htmlFor="lesson-title" className="form-label">Title (required)</label>
        <input id="lesson-title" value={title} onChange={(e) => setTitle(e.target.value)} className="input-primary text-base" maxLength={200} required autoFocus autoComplete="off" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="form-group">
          <label htmlFor="lesson-topic" className="form-label">Topic</label>
          <input id="lesson-topic" list="lesson-topics" value={topic} onChange={(e) => setTopic(e.target.value)} className="input-primary" maxLength={100} autoComplete="off" />
          <datalist id="lesson-topics">
            {[...new Set([...topics, ...TOPICS])].map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
        <div className="form-group">
          <label htmlFor="lesson-level" className="form-label">Level</label>
          <select id="lesson-level" value={level} onChange={(e) => setLevel(e.target.value as Level)} className="input-primary pr-9">
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="lesson-url" className="form-label">Link</label>
        <input id="lesson-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} className="input-primary" maxLength={2000} placeholder="https://" autoComplete="off" />
      </div>
      <div className="form-group">
        <span className="form-label">What you learned</span>
        <RichTextEditor
          label="What you learned"
          value={content}
          onChange={(value, from) => {
            setContent(value);
            if (from === 'user') onDirtyChange(true);
          }}
        />
      </div>
      {!lesson && <p className="form-hint">Save first, then attach PDFs and images on the next page.</p>}
      <div className="flex justify-end gap-3 pt-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}
