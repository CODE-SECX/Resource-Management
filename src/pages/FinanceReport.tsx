import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { Skeleton } from '../components/ui/Skeleton';
import { useLoad } from '../hooks/useLoad';
import { getReportData, type ReportData } from '../lib/finance';
import { formatDate, isMine, scorecard, STATUS_LABELS, today, verdict, type Call } from '../lib/financeCore';
import { marketError, writeReview } from '../lib/financeReminders';
import { breakdown, checklist, mistakesOf, MISTAKES, repeatedMistakes, reviewOf, SMALL_SAMPLE, story, type Group } from '../lib/financeReport';

function Rates({ title, groups }: { title: string; groups: Group[] }) {
  if (!groups.length) return null;
  const whole = (n: number | null) => (n === null ? '–' : `${Math.round(n)}%`);
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th scope="col" className="w-2/5 py-1 pr-2 font-medium">{title}</th>
            <th scope="col" className="py-1 pr-2 text-right font-medium">Hit rate</th>
            <th scope="col" className="py-1 pr-2 text-right font-medium">Expected</th>
            <th scope="col" className="py-1 text-right font-medium">Sample</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.label} className="border-b border-border/50 align-top">
              <th scope="row" className="py-1.5 pr-2 font-normal">{g.label}</th>
              <td className="py-1.5 pr-2 text-right font-semibold tabular-nums">{whole(g.hitRate)}</td>
              <td className="py-1.5 pr-2 text-right tabular-nums">{whole(g.avgConfidence)}</td>
              <td className="py-1.5 text-right tabular-nums">
                {g.hit} of {g.n}
                {g.n > 0 && g.n < SMALL_SAMPLE && <span className="block text-xs text-muted-foreground">too few to judge</span>}
                {g.unverifiable > 0 && <span className="block text-xs text-muted-foreground">+{g.unverifiable} unverifiable</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Maker({ who, calls, data }: { who: 'you' | 'AI'; calls: Call[]; data: ReportData }) {
  const b = breakdown(calls, data.assets);
  const mistakes = repeatedMistakes(calls, data.reviews ?? []);
  return (
    <section className="card space-y-5 p-5" aria-label={who === 'you' ? 'Your accuracy' : 'AI accuracy'}>
      <h2 className="text-xl">{who === 'you' ? 'Your predictions' : 'AI predictions'}</h2>
      <p className="text-sm font-medium">{verdict(scorecard(calls), who)}</p>
      <Rates title="Overall" groups={[b.overall]} />
      <Rates title="By asset type" groups={b.byKind} />
      <Rates title="By time frame" groups={b.byFrame} />
      <Rates title="By confidence" groups={b.byConfidence} />
      <div className="space-y-2">
        <h3 className="text-base font-semibold">Repeated mistakes</h3>
        {mistakes.length ? (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {mistakes.map((m) => (
              <li key={m.tag}>{m.label}: {m.count} times{m.byAi && <span className="text-muted-foreground"> (AI’s judgement)</span>}</li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No mistake has shown up twice yet.</p>}
      </div>
    </section>
  );
}

function Closed({ call, data, busy, onReview }: { call: Call; data: ReportData; busy: boolean; onReview: () => void }) {
  const review = reviewOf(call, data.reviews ?? []);
  const { expected, happened } = story(call, formatDate);
  const tags = mistakesOf(call, data.reviews ?? []);
  const updates = data.updates.filter((u) => u.call_id === call.id);
  const part = (title: string, body: string) => body && <div><h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4><p className="break-words">{body}</p></div>;
  return (
    <article className="card space-y-3 p-5 text-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          {isMine(call) ? 'Your prediction' : 'AI prediction'} · {STATUS_LABELS[call.outcome!]}
        </p>
        <h3 className="break-words font-serif text-lg font-semibold">{call.statement}</h3>
      </div>
      {part('Expected', expected)}
      {part('What happened', happened)}
      {call.basis && part('Price used', call.basis)}
      {part('Reasoning at the time', call.reasoning || 'None written.')}
      {updates.length > 0 && part('Updates', updates.map((u) => `${formatDate(today(new Date(u.created_at)))}: ${u.body}`).join(' · '))}
      {tags.length > 0 && part('Flags', tags.map((t) => MISTAKES[t].label).join(' · '))}
      {review && (
        <>
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Likely reasons (possible explanations, not proven causes)</h4>
            {review.reasons.length > 0 && (
              <ul className="list-disc space-y-1 pl-5">
                {review.reasons.map((r) => (
                  <li key={r.url + r.text} className="break-words">
                    {r.text}{' '}
                    {/^https?:\/\//i.test(r.url) && <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-primary underline">{r.title}</a>}
                    {r.published && <span className="text-muted-foreground"> ({formatDate(r.published)})</span>}
                  </li>
                ))}
              </ul>
            )}
            {review.search_note && <p className="text-muted-foreground">{review.search_note}</p>}
          </div>
          {part('What held up in the reasoning', review.right_points)}
          {part('What did not', review.wrong_points)}
          {review.next_time.length > 0 && part('Check next time', review.next_time.join(' · '))}
          <p className="text-xs text-muted-foreground">Review written by AI on {formatDate(today(new Date(review.created_at)))}. Information, not financial advice.</p>
        </>
      )}
      {call.outcome !== 'void' && data.reviews && (
        <button type="button" className={review ? 'btn-ghost no-print' : 'btn-secondary no-print'} disabled={busy} onClick={onReview}>
          {review ? 'Write the review again' : 'Write review'}
        </button>
      )}
    </article>
  );
}

export default function FinanceReport() {
  const { data, failed, reload } = useLoad(getReportData);
  const [writing, setWriting] = useState<string | null>(null);

  const closed = (data?.calls ?? []).filter((c) => c.outcome).sort((a, b) => (b.resolved_at ?? '').localeCompare(a.resolved_at ?? ''));
  const mine = (data?.calls ?? []).filter(isMine);
  const byAi = (data?.calls ?? []).filter((c) => !isMine(c));
  const unreviewed = data?.reviews ? closed.filter((c) => c.outcome !== 'void' && !reviewOf(c, data.reviews!)) : [];
  const checks = data ? checklist(mine, data.reviews ?? []) : [];

  // One at a time, stopping at the first failure so a setup problem isn't repeated for each.
  const write = async (calls: Call[]) => {
    try {
      for (const [i, c] of calls.entries()) {
        setWriting(calls.length > 1 ? `Writing review ${i + 1} of ${calls.length}…` : 'Writing the review…');
        await writeReview(c.id);
        reload();
      }
    } catch (error) {
      console.error('Error writing review:', error);
      toast.error(marketError(error, 'Could not write the review.'));
    } finally {
      setWriting(null);
    }
  };

  return (
    <div className="finance-report mx-auto max-w-reading space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link to="/finance?tab=calls" className="btn-ghost -ml-3">
          <ArrowLeft className="h-4 w-4" />
          Predictions
        </Link>
        <div className="flex flex-wrap gap-2">
          {unreviewed.length > 1 && (
            <button type="button" className="btn-secondary" disabled={!!writing} onClick={() => write(unreviewed)}>Write {unreviewed.length} missing reviews</button>
          )}
          <button type="button" className="btn-primary" disabled={!data || !!writing} onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print
          </button>
        </div>
      </div>
      <header>
        <h1 className="font-serif text-3xl font-bold">Accuracy report</h1>
        <p className="text-sm text-muted-foreground">
          As of {formatDate(today())}. A hit rate counts hits out of predictions that were hit or missed. Deleted predictions are not included.
        </p>
      </header>
      {writing && <p role="status" className="no-print text-sm font-medium">{writing}</p>}

      {!data ? (
        failed ? (
          <div role="alert" className="card space-y-3 p-8 text-center text-sm text-muted-foreground">
            <p>Could not load the report. Check your connection and try again.</p>
            <button type="button" className="btn-secondary" onClick={reload}>Try again</button>
          </div>
        ) : <div role="status" aria-label="Loading"><Skeleton height={280} rounded="xl" /></div>
      ) : !closed.length ? (
        <div className="card p-10 text-center text-sm text-muted-foreground">Nothing has closed yet. The report starts with your first hit or miss.</div>
      ) : (
        <>
          {!data.reviews && <p role="alert" className="card p-4 text-sm">Reviews are unavailable. Check that the finance reviews migration has been applied.</p>}
          <Maker who="you" calls={mine} data={data} />
          {byAi.length > 0 && <Maker who="AI" calls={byAi} data={data} />}
          {checks.length > 0 && (
            <section className="card space-y-2 p-5">
              <h2 className="text-xl">Your checklist for next time</h2>
              <ul className="space-y-1.5 text-sm">
                {checks.map((c) => <li key={c} className="flex gap-2"><span aria-hidden="true">☐</span><span>{c}</span></li>)}
              </ul>
            </section>
          )}
          <h2 className="text-xl">Closed predictions ({closed.length})</h2>
          {closed.map((c) => <Closed key={c.id} call={c} data={data} busy={!!writing} onReview={() => write([c])} />)}
        </>
      )}
    </div>
  );
}
