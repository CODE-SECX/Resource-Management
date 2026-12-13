import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, Pencil, Plus, Search, SlidersHorizontal, Terminal, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { type Command, type CommandInput, createCommand, deleteCommand, getCommands, updateCommand } from '../lib/commands';
import { loadDraft, saveDraft } from '../lib/commandDrafts';
import { useAuth } from '../contexts/AuthContext';
import { ChangeCommandModal } from '../components/ChangeCommandModal';
import { Modal } from '../components/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { Skeleton } from '../components/ui/Skeleton';

const EMPTY: CommandInput = { command: '', description: '' };

// Wraps every occurrence of any search word in <mark>.
function Highlight({ text, words }: { text: string; words: string[] }) {
  if (words.length === 0) return <>{text}</>;
  const pattern = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  // With one capture group, split() puts the matches at the odd positions.
  return (
    <>
      {text.split(new RegExp(`(${pattern})`, 'gi')).map((part, i) =>
        i % 2 ? (
          <mark key={i} className="rounded-sm bg-warning/30 text-foreground">{part}</mark>
        ) : (
          part
        )
      )}
    </>
  );
}

export function Commands() {
  const { user } = useAuth();
  const [commands, setCommands] = useState<Command[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [changing, setChanging] = useState<Command | null>(null);
  // null: form closed. An id: editing that command. 'new': adding one.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<CommandInput>(EMPTY);
  const [saving, setSaving] = useState(false);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    getCommands()
      .then(setCommands)
      .catch((error) => {
        console.error('Error loading commands:', error);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => {
    if (!copiedId) return;
    const timeout = setTimeout(() => setCopiedId(null), 1500);
    return () => clearTimeout(timeout);
  }, [copiedId]);

  // A command matches when every word appears in the command or its description.
  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const visible = useMemo(
    () =>
      commands.filter((c) => {
        const haystack = `${c.command}\n${c.description}`.toLowerCase();
        return words.every((w) => haystack.includes(w));
      }),
    [commands, words]
  );

  const copy = async (item: Command) => {
    try {
      await navigator.clipboard.writeText(item.command);
      setCopiedId(item.id);
      toast.success('Command copied');
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  const openForm = (item?: Command) => {
    setEditing(item ? item.id : 'new');
    setForm(item ? { command: item.command, description: item.description } : EMPTY);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const input = { command: form.command.trim(), description: form.description.trim() };
    if (!editing || !input.command) return;
    setSaving(true);
    try {
      if (editing === 'new') {
        const created = await createCommand(input);
        setCommands((prev) => [created, ...prev]);
      } else {
        const updated = await updateCommand(editing, input);
        setCommands((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      }
      setEditing(null);
      toast.success('Command saved');
    } catch (error) {
      console.error('Error saving command:', error);
      toast.error('Failed to save command');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: Command) => {
    if (!confirm('Are you sure you want to delete this command?')) return;
    try {
      await deleteCommand(item.id);
      saveDraft(item.id, {});
      setCommands((prev) => prev.filter((c) => c.id !== item.id));
      toast.success('Command deleted');
    } catch (error) {
      console.error('Error deleting command:', error);
      toast.error('Failed to delete command');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commands"
        subtitle="Keep the commands you reuse, search them and copy them in one click"
        className="mb-0"
        actions={
          <button onClick={() => openForm()} className="btn-primary" disabled={loading || loadFailed}>
            <Plus className="h-4 w-4" />
            Add command
          </button>
        }
      />

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search commands and descriptions…"
          aria-label="Search commands"
          className="input-primary py-3 pl-10"
          autoFocus
        />
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} height={64} rounded="xl" />
          ))}
        </div>
      ) : loadFailed ? (
        <div className="card p-8 text-center text-sm text-muted-foreground">
          Could not load your commands. Check your connection and that the commands migration has been applied, then reload.
        </div>
      ) : visible.length === 0 ? (
        <div className="card p-10 text-center">
          <Terminal className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {commands.length === 0 ? 'No commands yet. Add your first one.' : `No commands match “${query.trim()}”.`}
          </p>
        </div>
      ) : (
        <ul className="card divide-y divide-border">
          {visible.map((item) => (
            <li key={item.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-sm text-foreground">
                  <Highlight text={item.command} words={words} />
                </pre>
                {item.description && (
                  <p className="mt-1 break-words text-xs text-muted-foreground">
                    <Highlight text={item.description} words={words} />
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center">
                <button onClick={() => copy(item)} className="btn-ghost" aria-label="Copy command" title="Copy">
                  {copiedId === item.id ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                </button>
                <button
                  onClick={() => setChanging(item)}
                  className={`btn-ghost ${loadDraft(item.id) ? 'text-success' : ''}`}
                  aria-label="Change command"
                  title={loadDraft(item.id) ? 'Change command (has recent changes)' : 'Change command'}
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
                <button onClick={() => openForm(item)} className="btn-ghost" aria-label="Edit command" title="Edit">
                  <Pencil className="h-4 w-4" />
                </button>
                <button onClick={() => remove(item)} className="btn-ghost hover:text-destructive" aria-label="Delete command" title="Delete">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {changing && <ChangeCommandModal item={changing} onClose={() => setChanging(null)} />}

      <Modal isOpen={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add command' : 'Edit command'} size="lg">
        <form onSubmit={save} className="space-y-4">
          <div className="form-group">
            <label htmlFor="command-text" className="form-label">Command</label>
            <textarea
              id="command-text"
              value={form.command}
              onChange={(e) => setForm({ ...form, command: e.target.value })}
              className="input-primary font-mono"
              rows={4}
              placeholder="docker ps -a"
              spellCheck={false}
              autoCapitalize="off"
              autoFocus
              required
            />
          </div>
          <div className="form-group">
            <label htmlFor="command-description" className="form-label">Description (optional)</label>
            <input
              id="command-description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="input-primary"
              placeholder="List all containers"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setEditing(null)} className="btn-ghost">Cancel</button>
            <button type="submit" className="btn-primary" disabled={saving || !form.command.trim()}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
