import { useState, type FormEvent, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { AiError } from '../../lib/ai';
import {
  createCall, createIndicator, createLink, deleteCall, deleteIndicator, deleteLink, deleteNote, deleteReading, saveNote, saveReading, type NoteInput,
} from '../../lib/finance';
import { today, TEMPLATES, type Effect, type Indicator, type Link, type Note } from '../../lib/financeCore';
import {
  checkLink, draftEntries, MAX_INPUT_CHARS, missingForPrediction, missingForReading, missingForReminder, similarNotes,
  type Draft, type DraftAddition, type DraftLink, type DraftNote, type DraftPrediction, type DraftReading, type DraftReminder,
} from '../../lib/financeDraft';
import { createPrediction, createReminder, deleteReminder, marketError } from '../../lib/financeReminders';
import { cleanNoteRichText, cleanRichText } from '../../lib/richText';
import { cn } from '../../utils/cn';
import { AssetPicker } from './AssetPicker';

/** A draft card: ticked means it will be saved. */
type Card<T> = T & { id: number; on: boolean };
type NewNote = Card<DraftNote & { useExisting: string }>;
interface Cards {
  notes: NewNote[];
  additions: Card<DraftAddition>[];
  links: Card<DraftLink>[];
  readings: Card<DraftReading>[];
  predictions: Card<DraftPrediction>[];
  reminders: Card<DraftReminder>[];
}
const EMPTY: Cards = { notes: [], additions: [], links: [], readings: [], predictions: [], reminders: [] };

interface Props {
  notes: Note[];
  links: Link[];
  indicators: Indicator[];
  onChanged: () => void;
}

const paragraph = (text: string) => cleanRichText(`<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`);
const VERBS: Record<Effect, string> = { raises: 'pushes up', lowers: 'pushes down', affects: 'affects' };
const number = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function DraftCard({ on, onToggle, title, badge, blocked, missing, children }: {
  on: boolean; onToggle: (on: boolean) => void; title: ReactNode; badge: string; blocked?: string; missing?: string[]; children?: ReactNode;
}) {
  return (
    <li className={cn('card space-y-3 p-4', !!missing?.length && on && 'border-warning')}>
      <label className="flex items-start gap-3">
        <input type="checkbox" checked={on && !blocked} disabled={!!blocked} onChange={(e) => onToggle(e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold uppercase tracking-wide text-primary">{badge}</span>
          <span className="block break-words font-medium">{title}</span>
        </span>
      </label>
      {blocked && <p className="text-sm font-medium text-destructive">{blocked}</p>}
      {on && !blocked && !!missing?.length && <p role="status" className="text-sm font-medium text-destructive">Still needed: {missing.join(', ')}</p>}
      {!blocked && children}
    </li>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export function AddWithAiTab({ notes, links, indicators, onChanged }: Props) {
  const [text, setText] = useState('');
  const [cards, setCards] = useState<Cards>(EMPTY);
  const [messages, setMessages] = useState<{ questions: string[]; warnings: string[] } | null>(null);
  const [busy, setBusy] = useState<'draft' | 'save' | 'undo' | null>(null);
  const [saved, setSaved] = useState<{ label: string; undo: () => Promise<unknown> }[]>([]);
  const now = today();

  const load = (draft: Draft) => {
    let id = 0;
    const card = <T,>(item: T, on = true): Card<T> => ({ ...item, id: ++id, on });
    const all = [...links.map((l) => ({ from: l.from_id, to: l.to_id, effect: l.effect }))];
    setCards({
      notes: draft.notes.map((n) => card({ ...n, useExisting: '' })),
      additions: draft.additions.map((a) => card(a)),
      // Ticked only if your text says it, and nothing you already have disagrees.
      links: draft.links.map((l) => card(l, !!l.quote && !checkLink(l, all, (x) => x).conflict)),
      readings: draft.readings.map((r) => card(r)),
      predictions: draft.predictions.map((p) => card(p)),
      reminders: draft.reminders.map((r) => card(r)),
    });
    setMessages({ questions: draft.questions, warnings: draft.warnings });
  };

  const make = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('draft');
    setSaved([]);
    try {
      load(await draftEntries(text));
    } catch (error) {
      console.error('Error drafting:', error);
      toast.error(error instanceof AiError && error.message !== 'AI request failed' ? error.message : 'Could not draft. Check that the finance-ai function is deployed.');
    } finally {
      setBusy(null);
    }
  };

  const change = <K extends keyof Cards>(kind: K, id: number, values: Partial<Cards[K][number]>) =>
    setCards((c) => ({ ...c, [kind]: c[kind].map((x) => (x.id === id ? { ...x, ...values } : x)) }));

  const draftNote = (key: string) => cards.notes.find((n) => n.key === key);
  /** The note a link end stands for: an existing note's id, or a draft that will be created. */
  const resolve = (ref: string) => draftNote(ref)?.useExisting || ref;
  const name = (ref: string) => notes.find((n) => n.id === resolve(ref))?.title ?? draftNote(ref)?.title ?? 'a note';

  // Each link is checked against your links and the ticked drafts above it.
  const edges = links.map((l) => ({ from: l.from_id, to: l.to_id, effect: l.effect }));
  const checked = cards.links.map((l) => {
    const edge = { from: resolve(l.from), to: resolve(l.to), effect: l.effect };
    const unticked = [l.from, l.to].map(draftNote).find((n) => n && !n.useExisting && !n.on);
    const check = unticked ? { blocked: `Tick the note “${unticked.title}” to link it.` } : checkLink(edge, edges, name);
    if (l.on && !check.blocked) edges.push(edge);
    return { card: l, check };
  });

  const ready = {
    notes: cards.notes.filter((n) => n.on && !n.useExisting && n.title.trim()),
    additions: cards.additions.filter((a) => a.on && a.text.trim()),
    links: checked.filter((l) => l.card.on && !l.check.blocked).map((l) => l.card),
    readings: cards.readings.filter((r) => r.on),
    predictions: cards.predictions.filter((p) => p.on),
    reminders: cards.reminders.filter((r) => r.on),
  };
  const total = Object.values(ready).reduce((sum, list) => sum + list.length, 0);
  const incomplete = ready.readings.some((r) => missingForReading(r, now).length)
    || ready.predictions.some((p) => missingForPrediction(p, now).length)
    || ready.reminders.some((r) => missingForReminder(r, now).length);

  const save = async () => {
    setBusy('save');
    const done: typeof saved = [];
    const stored = new Set<number>();
    const ids = new Map<string, string>(); // draft key -> saved note id
    const noteId = (ref: string) => ids.get(ref) ?? (draftNote(ref) ? draftNote(ref)!.useExisting || null : ref);
    const current = new Map(notes.map((n) => [n.id, n]));
    let failed = '';
    const step = async (id: number, label: string, run: () => Promise<() => Promise<unknown>>) => {
      try {
        done.push({ label, undo: await run() });
        stored.add(id);
      } catch (error) {
        console.error(`Could not save ${label}:`, error);
        failed ||= `${label}: ${marketError(error, 'could not be saved.')}`;
      }
    };

    for (const n of ready.notes) {
      await step(n.id, `Note “${n.title}”`, async () => {
        const parts = TEMPLATES[n.kind].sections.filter((s) => n.sections[s.key]?.trim()).map((s) => [s.key, paragraph(n.sections[s.key])] as const);
        const note = await saveNote(null, {
          kind: n.kind, title: n.title.trim(), summary: n.summary.trim(), topic: n.topic.trim(), source: 'Added with AI from my own text',
          happened_on: n.kind === 'event' ? n.happened_on : null,
          sections: Object.fromEntries(parts.map(([key, v]) => [key, v.html])),
          body_text: parts.map(([, v]) => v.text).join('\n'),
        });
        ids.set(n.key, note.id);
        return () => deleteNote(note.id);
      });
    }
    for (const a of ready.additions) {
      const note = current.get(a.noteId);
      if (!note) continue;
      await step(a.id, `Addition to “${note.title}”`, async () => {
        const { id, created_at: _c, updated_at: _u, ...before } = note;
        const added = paragraph(a.text);
        const next: NoteInput = a.field === 'summary'
          ? { ...before, summary: a.text.trim().slice(0, 500) }
          : { ...before, sections: { ...before.sections, [a.field]: (before.sections[a.field] ?? '') + added.html }, body_text: [before.body_text, added.text].filter(Boolean).join('\n') };
        current.set(id, await saveNote(id, next));
        return () => saveNote(id, before);
      });
    }
    for (const l of ready.links) {
      const from_id = noteId(l.from);
      const to_id = noteId(l.to);
      const label = `Link “${name(l.from)}” → “${name(l.to)}”`;
      if (!from_id || !to_id) { failed ||= `${label}: its note was not saved.`; continue; }
      await step(l.id, label, async () => {
        const id = await createLink({ from_id, to_id, effect: l.effect });
        return () => deleteLink(id);
      });
    }
    const made = new Map<string, string>(); // indicator name -> id, so two readings share one
    for (const r of ready.readings) {
      await step(r.id, `Reading for “${r.name}”`, async () => {
        let id = r.indicatorId ?? made.get(r.name.toLowerCase());
        const created = !id;
        if (!id) {
          id = await createIndicator(r.name.trim(), r.unit.trim());
          made.set(r.name.toLowerCase(), id);
        }
        const previous = indicators.find((i) => i.id === id)?.readings.find((x) => x.as_of === r.as_of);
        await saveReading(id, { as_of: r.as_of!, value: r.value! });
        const indicatorId = id;
        return () => (created ? deleteIndicator(indicatorId) : previous ? saveReading(indicatorId, { as_of: previous.as_of, value: previous.value }) : deleteReading(indicatorId, r.as_of!));
      });
    }
    for (const p of ready.predictions) {
      await step(p.id, `Prediction “${p.statement || p.asset || p.symbol}”`, async () => {
        const note_id = p.noteRef ? noteId(p.noteRef) : null;
        const id = p.mode === 'text'
          ? await createCall({ statement: p.statement.trim(), reasoning: p.reasoning.trim(), confidence: p.confidence!, due_date: p.due_date!, note_id })
          : (await createPrediction({
            kind: p.kind, symbol: p.symbol, target_type: p.targetType, due_date: p.due_date!, note_id, made_by: 'me', confidence: p.confidence!, reasoning: p.reasoning.trim(),
            ...(p.targetType === 'percent' ? { percent: p.target! } : { target_price: p.target! }),
          })).id;
        return () => deleteCall(id);
      });
    }
    for (const r of ready.reminders) {
      await step(r.id, `Reminder “${r.title}”`, async () => {
        const priced = r.trigger === 'price' || r.trigger === 'percent';
        const { id } = await createReminder({
          title: r.title.trim(), note: r.note.trim(), trigger_type: r.trigger,
          ...(r.trigger === 'date' && { trigger_date: r.date! }),
          ...(r.trigger === 'event' && { event_text: r.event.trim() }),
          ...(priced && { kind: r.kind, symbol: r.symbol }),
          ...(r.trigger === 'price' && { target_price: r.target! }),
          ...(r.trigger === 'percent' && { percent: r.target! }),
        });
        return () => deleteReminder(id);
      });
    }

    // What was saved leaves the list; anything that failed stays so it can be fixed and tried again.
    setCards((c) => Object.fromEntries(Object.entries(c).map(([kind, list]) => [
      kind,
      (list as Card<object>[]).filter((x) => !stored.has(x.id)),
    ])) as unknown as Cards);
    // Links kept after a failure must point at the notes that now exist.
    setCards((c) => ({ ...c, links: c.links.map((l) => ({ ...l, from: ids.get(l.from) ?? l.from, to: ids.get(l.to) ?? l.to })) }));
    setSaved(done);
    setBusy(null);
    if (failed) toast.error(failed);
    else toast.success(`Saved ${done.length} ${done.length === 1 ? 'entry' : 'entries'}`);
    onChanged();
  };

  const undo = async () => {
    setBusy('undo');
    const left: typeof saved = [];
    // Newest first, so links go before the notes they join.
    for (const item of [...saved].reverse()) {
      try {
        await item.undo();
      } catch (error) {
        console.error(`Could not undo ${item.label}:`, error);
        left.unshift(item);
      }
    }
    setSaved(left);
    setBusy(null);
    if (left.length) toast.error(`Could not remove: ${left.map((x) => x.label).join(', ')}`);
    else toast.success('Removed');
    onChanged();
  };

  const count = Object.values(cards).reduce((sum, list) => sum + list.length, 0);
  const input = 'input-primary';

  return (
    <div className="mx-auto max-w-reading space-y-4">
      <form onSubmit={make} className="card space-y-3 p-5">
        <h2 className="text-lg">Add with AI</h2>
        <p className="text-sm text-muted-foreground">Write what you learned, noticed or expect, in your own words. You’ll see drafts to check before anything is saved.</p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={input}
          rows={5}
          maxLength={MAX_INPUT_CHARS}
          required
          aria-label="Your text"
          placeholder="Gold gets volatile when the stock market slows, because investors look for safety. I think gold will rise 3% in the next month, I’m 60% sure."
        />
        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={!!busy || text.trim().length < 10}>
            <Sparkles className="h-4 w-4" />
            {busy === 'draft' ? 'Drafting…' : count ? 'Draft again' : 'Draft entries'}
          </button>
        </div>
      </form>

      {saved.length > 0 && (
        <section className="card space-y-2 p-5 text-sm" aria-label="Saved">
          <h2 className="text-lg">Saved</h2>
          <ul className="list-disc pl-5">{saved.map((s, i) => <li key={i} className="break-words">{s.label}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" disabled={!!busy} onClick={undo}>{busy === 'undo' ? 'Removing…' : 'Undo these'}</button>
            <RouterLink to="/finance" className="btn-ghost">See notes</RouterLink>
          </div>
        </section>
      )}

      {messages && messages.questions.length > 0 && count > 0 && (
        <section className="card space-y-1 p-4 text-sm">
          <p className="font-semibold">The AI needs to know</p>
          <ul className="list-disc pl-5">{messages.questions.map((q) => <li key={q}>{q}</li>)}</ul>
          <p className="text-muted-foreground">Fill in the cards below, or add the answers to your text and draft again.</p>
        </section>
      )}
      {messages?.warnings.map((w) => <p key={w} className="text-sm text-muted-foreground">{w}</p>)}
      {messages && !count && !saved.length && (
        <div className="card p-6 text-sm text-muted-foreground">
          Nothing new to add from that. It may already be in your notes, or there was too little to go on.
          {messages.questions.length > 0 && <ul className="mt-2 list-disc pl-5">{messages.questions.map((q) => <li key={q}>{q}</li>)}</ul>}
        </div>
      )}

      {count > 0 && (
        <>
          <ul className="space-y-3">
            {cards.notes.map((n) => {
              const similar = similarNotes(n.title, notes);
              return (
                <DraftCard key={n.id} badge={`New ${TEMPLATES[n.kind].label.toLowerCase()} note`} title={n.title} on={n.on} onToggle={(on) => change('notes', n.id, { on })}>
                  {similar.length > 0 && (
                    <Field label="You already have something similar. Which is it?">
                      <select className={input} value={n.useExisting} onChange={(e) => change('notes', n.id, { useExisting: e.target.value })}>
                        <option value="">A new note, “{n.title}”</option>
                        {similar.map((s) => <option key={s.id} value={s.id}>The same as “{s.title}” (don’t create)</option>)}
                      </select>
                    </Field>
                  )}
                  {!n.useExisting && (
                    <>
                      <Field label="Title"><input className={input} value={n.title} maxLength={200} onChange={(e) => change('notes', n.id, { title: e.target.value })} /></Field>
                      <Field label="In one line"><input className={input} value={n.summary} maxLength={500} onChange={(e) => change('notes', n.id, { summary: e.target.value })} /></Field>
                      {TEMPLATES[n.kind].sections.filter((s) => s.key in n.sections).map((s) => (
                        <Field key={s.key} label={s.label}>
                          <textarea className={input} rows={2} value={n.sections[s.key]} onChange={(e) => change('notes', n.id, { sections: { ...n.sections, [s.key]: e.target.value } })} />
                        </Field>
                      ))}
                    </>
                  )}
                </DraftCard>
              );
            })}
            {cards.additions.map((a) => {
              const note = notes.find((x) => x.id === a.noteId);
              const section = note && TEMPLATES[note.kind].sections.find((s) => s.key === a.field);
              const old = note ? (section ? note.sections[a.field] ?? '' : note.summary) : '';
              return (
                <DraftCard key={a.id} badge="Add to an existing note" title={`${note?.title ?? 'Note'}: ${section?.label ?? 'In one line'}`} on={a.on} onToggle={(on) => change('additions', a.id, { on })}>
                  <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">Now: {cleanNoteRichText(old).text || 'empty'}</p>
                  <Field label="Will be added after it"><textarea className={input} rows={2} value={a.text} onChange={(e) => change('additions', a.id, { text: e.target.value })} /></Field>
                </DraftCard>
              );
            })}
            {checked.map(({ card: l, check }) => (
              <DraftCard key={l.id} badge={l.quote ? 'Cause and effect' : 'Cause and effect · AI suggestion'} title={`${name(l.from)} ${VERBS[l.effect]} ${name(l.to)}`} on={l.on} blocked={check.blocked} onToggle={(on) => change('links', l.id, { on })}>
                <p className="text-sm text-muted-foreground">{l.quote ? <>From your text: “{l.quote}”</> : 'Your text does not say this. Tick it only if you believe it.'}</p>
                {check.conflict && <p className="text-sm font-medium text-destructive">{check.conflict}</p>}
                {check.loop && <p className="text-sm font-medium">{check.loop}</p>}
                <Field label="Effect">
                  <select className={cn(input, 'w-auto pr-9')} value={l.effect} onChange={(e) => change('links', l.id, { effect: e.target.value as Effect })}>
                    {(Object.keys(VERBS) as Effect[]).map((v) => <option key={v} value={v}>{VERBS[v]}</option>)}
                  </select>
                </Field>
              </DraftCard>
            ))}
            {cards.readings.map((r) => (
              <DraftCard key={r.id} badge={r.indicatorId ? 'Indicator reading' : 'New indicator and reading'} title={`${r.name}${r.unit ? ` (${r.unit})` : ''}`} on={r.on} missing={missingForReading(r, now)} onToggle={(on) => change('readings', r.id, { on })}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Value"><input type="number" step="any" className={input} defaultValue={r.value ?? ''} onChange={(e) => change('readings', r.id, { value: number(e.target.value) })} /></Field>
                  <Field label="As of"><input type="date" max={now} className={input} value={r.as_of ?? ''} onChange={(e) => change('readings', r.id, { as_of: e.target.value || null })} /></Field>
                </div>
                {indicators.find((i) => i.id === r.indicatorId)?.readings.some((x) => x.as_of === r.as_of) && <p className="text-sm font-medium">This replaces the value already saved for that date.</p>}
              </DraftCard>
            ))}
            {cards.predictions.map((p) => (
              <DraftCard key={p.id} badge={p.mode === 'price' ? 'Price prediction' : 'Prediction'} title={p.statement} on={p.on} missing={missingForPrediction(p, now)} onToggle={(on) => change('predictions', p.id, { on })}>
                {p.mode === 'text' ? (
                  <Field label="What will happen"><input className={input} maxLength={500} value={p.statement} onChange={(e) => change('predictions', p.id, { statement: e.target.value })} /></Field>
                ) : (
                  <>
                    <AssetPicker value={{ kind: p.kind, symbol: p.symbol }} initialQuery={p.asset} onChange={(a) => change('predictions', p.id, a)} />
                    <div className="flex flex-wrap items-center gap-2">
                      <select className={cn(input, 'w-auto pr-9')} aria-label="Kind of target" value={p.targetType} onChange={(e) => change('predictions', p.id, { targetType: e.target.value as 'percent' | 'price' })}>
                        <option value="percent">Will change by %</option>
                        <option value="price">Will reach price ₹</option>
                      </select>
                      <input type="number" step="any" className={cn(input, 'w-40')} aria-label="Target" defaultValue={p.target ?? ''} onChange={(e) => change('predictions', p.id, { target: number(e.target.value) })} />
                    </div>
                  </>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Deadline"><input type="date" min={now} className={input} value={p.due_date ?? ''} onChange={(e) => change('predictions', p.id, { due_date: e.target.value || null })} /></Field>
                  <Field label="How sure (%)"><input type="number" min={1} max={99} step={1} className={input} defaultValue={p.confidence ?? ''} onChange={(e) => change('predictions', p.id, { confidence: e.target.value ? Math.round(Number(e.target.value)) : null })} /></Field>
                </div>
                <Field label="Why"><textarea className={input} rows={2} value={p.reasoning} onChange={(e) => change('predictions', p.id, { reasoning: e.target.value })} /></Field>
                <p className="text-xs text-muted-foreground">Once saved, a prediction can’t be edited.</p>
              </DraftCard>
            ))}
            {cards.reminders.map((r) => (
              <DraftCard key={r.id} badge="Pick up later" title={r.title} on={r.on} missing={missingForReminder(r, now)} onToggle={(on) => change('reminders', r.id, { on })}>
                <Field label="Note"><input className={input} value={r.note} maxLength={2000} onChange={(e) => change('reminders', r.id, { note: e.target.value })} /></Field>
                <Field label="Remind me">
                  <select className={input} value={r.trigger} onChange={(e) => change('reminders', r.id, { trigger: e.target.value as DraftReminder['trigger'] })}>
                    <option value="none">No reminder, just save it</option>
                    <option value="date">On a date</option>
                    <option value="price">At a price</option>
                    <option value="percent">On a % change</option>
                    <option value="event">When something happens</option>
                  </select>
                </Field>
                {r.trigger === 'date' && <Field label="Date"><input type="date" min={now} className={input} value={r.date ?? ''} onChange={(e) => change('reminders', r.id, { date: e.target.value || null })} /></Field>}
                {r.trigger === 'event' && <Field label="Event"><input className={input} maxLength={300} value={r.event} onChange={(e) => change('reminders', r.id, { event: e.target.value })} /></Field>}
                {(r.trigger === 'price' || r.trigger === 'percent') && (
                  <>
                    <AssetPicker value={{ kind: r.kind, symbol: r.symbol }} initialQuery={r.asset} onChange={(a) => change('reminders', r.id, a)} />
                    <Field label={r.trigger === 'price' ? 'Target price in ₹' : 'Percent change (-10 for a fall)'}>
                      <input type="number" step="any" className={input} defaultValue={r.target ?? ''} onChange={(e) => change('reminders', r.id, { target: number(e.target.value) })} />
                    </Field>
                  </>
                )}
              </DraftCard>
            ))}
          </ul>
          <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-muted-foreground">{incomplete ? 'Fill in what is needed, or untick those cards.' : 'Check the wording: the AI can misread you.'}</p>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => { setCards(EMPTY); setMessages(null); }}>Discard</button>
              <button type="button" className="btn-primary" disabled={!!busy || !total || incomplete} onClick={save}>{busy === 'save' ? 'Saving…' : `Save ${total} selected`}</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
