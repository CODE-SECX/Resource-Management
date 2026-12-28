import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { askFinance, sourcePath, type FinanceReply } from '../../lib/financeAi';
import { AiError } from '../../lib/ai';

interface Turn { question: string; reply?: FinanceReply; error?: string }

// Kept while the app is open, so opening a cited record and coming back doesn't lose the chat.
const chats = new Map<string, Turn[]>();

const EXAMPLES = ['Which predictions are due to be scored?', 'How well calibrated am I?', 'What happens when interest rates go up?'];

export function AskTab() {
  const userId = useAuth().user?.id ?? '';
  const [turns, setTurns] = useState<Turn[]>(() => chats.get(userId) ?? []);
  const [question, setQuestion] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const busy = turns.some((t) => !t.reply && !t.error);

  // The reply is written to the cache even if this tab was closed while waiting.
  const save = (next: Turn[]) => {
    chats.set(userId, next);
    setTurns(next);
  };

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turns]);

  // Pick up a reply that arrived while another tab was showing.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setTurns(chats.get(userId) ?? []), 500);
    return () => clearInterval(timer);
  }, [busy, userId]);

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    const history = turns.flatMap((t) =>
      t.reply?.status === 'answered' ? [{ role: 'user' as const, text: t.question }, { role: 'model' as const, text: t.reply.answer }] : []
    );
    const before = turns;
    setQuestion('');
    save([...before, { question: q }]);
    try {
      save([...before, { question: q, reply: await askFinance(q, history) }]);
    } catch (e) {
      console.error('Finance assistant:', e);
      const error = e instanceof AiError && e.code !== 'ai_unreachable' && e.message !== 'AI request failed'
        ? e.message
        : 'Could not reach the Finance assistant. Check your connection and that the finance-ai function is deployed.';
      save([...before, { question: q, error }]);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(question);
  };

  return (
    <div className="mx-auto max-w-reading space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Answers come only from your Finance notes, predictions and indicators.</p>
        {turns.length > 0 && (
          <button type="button" className="btn-ghost" onClick={() => save([])} disabled={busy}>Clear chat</button>
        )}
      </div>

      {turns.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => <button key={e} type="button" className="btn-secondary" onClick={() => ask(e)}>{e}</button>)}
        </div>
      )}

      <ul className="space-y-4" aria-live="polite">
        {turns.map((t, i) => (
          <li key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[85%] break-words rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground">{t.question}</p>
            <div className="card space-y-3 p-4">
              {t.error ? (
                <p role="alert" className="text-sm text-destructive">{t.error}</p>
              ) : !t.reply ? (
                <p className="text-sm text-muted-foreground">Reading your records…</p>
              ) : (
                <>
                  <p className="whitespace-pre-wrap break-words text-sm">{t.reply.answer}</p>
                  {t.reply.sources.length > 0 && (
                    <div className="space-y-1 border-t border-border pt-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Records used</h3>
                      <ul className="flex flex-wrap gap-2">
                        {t.reply.sources.map((s) => (
                          <li key={`${s.type}-${s.id}`} className="max-w-full">
                            <Link to={sourcePath(s)} className="category-tag max-w-full">
                              <span className="truncate">{s.type[0].toUpperCase() + s.type.slice(1)}: {s.title}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {t.reply.omittedNotes > 0 && (
                    <p className="text-xs text-muted-foreground">{t.reply.omittedNotes} less relevant notes were not read for this answer.</p>
                  )}
                  <p className="text-xs text-muted-foreground">AI-generated information, not financial advice.</p>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div ref={end} />

      <form onSubmit={submit} className="flex gap-2">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} className="input-primary min-w-0 flex-1" maxLength={1000} placeholder="Ask about your finance records" aria-label="Question" />
        <button type="submit" className="btn-primary" disabled={busy || !question.trim()}>Ask</button>
      </form>
    </div>
  );
}
