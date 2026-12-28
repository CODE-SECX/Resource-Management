import { useState, type FormEvent } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '../Modal';
import { addTerm, deleteTerm, renameTerm, termErrorMessage, type Named, type Taxonomy, type TaxonomyTable } from '../../lib/english';

type Run = (action: () => Promise<void>, fallback: string) => Promise<boolean>;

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

function Term({ table, term, run }: { table: TaxonomyTable; term: Named; run: Run }) {
  const [draft, setDraft] = useState<string | null>(null);

  const rename = async (e: FormEvent) => {
    e.preventDefault();
    const name = draft?.trim();
    if (!name || name === term.name || (await run(() => renameTerm(table, term.id, name), 'Failed to rename'))) setDraft(null);
  };

  if (draft !== null) {
    return (
      <form onSubmit={rename} className="flex items-center gap-1">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} className="input-primary" aria-label={`New name for ${term.name}`} autoFocus />
        <button type="submit" className="btn-ghost" aria-label="Save name"><Check className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost" onClick={() => setDraft(null)} aria-label="Cancel rename"><X className="h-4 w-4" /></button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-1">
      <span className="min-w-0 flex-1 break-words text-sm">{term.name}</span>
      <button type="button" className="btn-ghost" onClick={() => setDraft(term.name)} aria-label={`Rename ${term.name}`}>
        <Pencil className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="btn-ghost hover:text-destructive"
        onClick={() => confirm(`Delete “${term.name}”?`) && run(() => deleteTerm(table, term.id), 'Failed to delete')}
        aria-label={`Delete ${term.name}`}
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}

interface ManageTermsModalProps {
  taxonomy: Taxonomy;
  onChanged: () => Promise<unknown>;
  onClose: () => void;
}

export function ManageTermsModal({ taxonomy, onChanged, onClose }: ManageTermsModalProps) {
  const run: Run = async (action, fallback) => {
    try {
      await action();
      await onChanged();
      return true;
    } catch (error) {
      console.error(fallback, error);
      toast.error(termErrorMessage(error, fallback));
      return false;
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Manage categories and references" size="lg">
      <div className="space-y-6">
        <p className="text-sm text-muted-foreground">
          These belong to My English only and are shared by both tabs. Anything in use can't be deleted.
        </p>
        <section className="space-y-3">
          <h4 className="text-sm font-semibold">Categories</h4>
          <AddRow label="New category" onAdd={(name) => run(() => addTerm('english_categories', { name }), 'Failed to add')} />
          {taxonomy.categories.map((c) => (
            <div key={c.id} className="space-y-2 rounded-lg border border-border p-3">
              <Term table="english_categories" term={c} run={run} />
              <div className="space-y-2 border-l-2 border-border pl-4">
                {taxonomy.subcategories.filter((s) => s.category_id === c.id).map((s) => (
                  <Term key={s.id} table="english_subcategories" term={s} run={run} />
                ))}
                <AddRow
                  label={`New subcategory in ${c.name}`}
                  onAdd={(name) => run(() => addTerm('english_subcategories', { name, category_id: c.id }), 'Failed to add')}
                />
              </div>
            </div>
          ))}
        </section>
        <section className="space-y-3">
          <h4 className="text-sm font-semibold">References</h4>
          <AddRow label="New reference" onAdd={(name) => run(() => addTerm('english_references', { name }), 'Failed to add')} />
          {taxonomy.references.map((r) => (
            <Term key={r.id} table="english_references" term={r} run={run} />
          ))}
        </section>
      </div>
    </Modal>
  );
}
