import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  addCategory,
  deleteCategory,
  updateCategory,
  type CategoryTable,
  type SnippetCategory,
  type SnippetSubcategory,
} from '../lib/snippetCategories';
import { Modal } from './Modal';

type Run = (action: () => Promise<void>) => Promise<boolean>;

const COLORS = ['#6366f1', '#0d9488', '#d97706', '#db2777', '#2563eb', '#16a34a', '#dc2626', '#7c3aed'];

function AddRow({ label, onAdd }: { label: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim() && (await onAdd(name.trim()))) setName('');
  };
  return (
    <form onSubmit={submit} className="flex gap-2">
      <input value={name} onChange={(e) => setName(e.target.value)} className="input-primary" placeholder={label} aria-label={label} maxLength={100} />
      <button type="submit" className="btn-secondary" disabled={!name.trim()}>
        <Plus className="h-4 w-4" />
        Add
      </button>
    </form>
  );
}

interface RowProps {
  table: CategoryTable;
  item: { id: string; name: string; color?: string };
  run: Run;
  warning: string;
}

function Row({ table, item, run, warning }: RowProps) {
  const [draft, setDraft] = useState<string | null>(null);

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    const name = draft?.trim();
    if (!name || name === item.name || (await run(() => updateCategory(table, item.id, { name })))) setDraft(null);
  };

  if (draft !== null) {
    return (
      <form onSubmit={rename} className="flex items-center gap-1">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} className="input-primary" aria-label={`New name for ${item.name}`} maxLength={100} autoFocus />
        <button type="submit" className="btn-ghost" aria-label="Save name"><Check className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost" onClick={() => setDraft(null)} aria-label="Cancel rename"><X className="h-4 w-4" /></button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {item.color !== undefined && (
        <input
          type="color"
          defaultValue={item.color}
          // Saved when the picker is closed, not on every drag step.
          onBlur={(e) => e.target.value !== item.color && run(() => updateCategory(table, item.id, { color: e.target.value }))}
          aria-label={`Color of ${item.name}`}
          className="h-6 w-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
        />
      )}
      <span className="min-w-0 flex-1 break-words text-sm">{item.name}</span>
      <button type="button" className="btn-ghost" onClick={() => setDraft(item.name)} aria-label={`Rename ${item.name}`}>
        <Pencil className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="btn-ghost hover:text-destructive"
        onClick={() => confirm(`Delete “${item.name}”? ${warning}`) && run(() => deleteCategory(table, item.id))}
        aria-label={`Delete ${item.name}`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

interface ManageCodeCategoriesProps {
  categories: SnippetCategory[];
  subcategories: SnippetSubcategory[];
  onChanged: () => Promise<unknown>;
  onClose: () => void;
}

export function ManageCodeCategories({ categories, subcategories, onChanged, onClose }: ManageCodeCategoriesProps) {
  const run: Run = async (action) => {
    try {
      await action();
      await onChanged();
      return true;
    } catch (error) {
      console.error('Category change failed:', error);
      toast.error((error as { code?: string }).code === '23505' ? 'That name is already used' : 'Could not save the change');
      return false;
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Manage code categories" size="lg">
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">These belong to Code only. They are separate from your library taxonomy.</p>
        <AddRow
          label="New category"
          onAdd={(name) => run(() => addCategory('snippet_categories', { name, color: COLORS[categories.length % COLORS.length] }))}
        />
        {categories.map((c) => (
          <div key={c.id} className="space-y-2 rounded-lg border border-border p-3">
            <Row table="snippet_categories" item={c} run={run} warning="Its sub-categories are deleted too. Files are kept, without a category." />
            <div className="space-y-2 border-l-2 border-border pl-4">
              {subcategories.filter((s) => s.category_id === c.id).map((s) => (
                <Row key={s.id} table="snippet_subcategories" item={s} run={run} warning="Files are kept in the category." />
              ))}
              <AddRow label={`New sub-category in ${c.name}`} onAdd={(name) => run(() => addCategory('snippet_subcategories', { name, category_id: c.id }))} />
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
