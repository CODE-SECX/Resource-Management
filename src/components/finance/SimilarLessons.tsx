import { getReportData } from '../../lib/finance';
import { STATUS_LABELS } from '../../lib/financeCore';
import { similarLessons, type Draft } from '../../lib/financeReport';
import { useLoad } from '../../hooks/useLoad';

/** What went wrong or right last time, shown while a similar prediction is being written. */
export function SimilarLessons({ draft }: { draft: Draft }) {
  const { data } = useLoad(getReportData);
  const lessons = data ? similarLessons(draft, data.calls, data.assets, data.reviews ?? []) : [];
  if (!lessons.length) return null;
  return (
    <aside className="space-y-3 rounded-lg border border-warning p-3 text-sm" aria-label="Lessons from similar predictions">
      <p className="font-semibold">Before you save: lessons from similar predictions</p>
      {lessons.map(({ call, points }) => (
        <div key={call.id} className="space-y-1">
          <p className="break-words">
            <span className="font-medium">{STATUS_LABELS[call.outcome!]}</span>
            {call.made_by === 'ai' && ' (AI)'}: {call.statement}
          </p>
          <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
            {points.map((p) => <li key={p} className="break-words">{p}</li>)}
          </ul>
        </div>
      ))}
    </aside>
  );
}
