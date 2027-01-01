import { useSearchParams } from 'react-router-dom';
import { AddWithAiTab } from '../components/finance/AddWithAiTab';
import { AskTab } from '../components/finance/AskTab';
import { CallsTab } from '../components/finance/CallsTab';
import { FundamentalsTab } from '../components/finance/FundamentalsTab';
import { IndicatorsTab } from '../components/finance/IndicatorsTab';
import { LaterTab } from '../components/finance/LaterTab';
import { NotesTab } from '../components/finance/NotesTab';
import { ReadyList } from '../components/finance/ReadyList';
import { Skeleton } from '../components/ui/Skeleton';
import { useLoad } from '../hooks/useLoad';
import { getCalls, getCallUpdates, getIndicators, getLinks, getNotes } from '../lib/finance';
import { isDue } from '../lib/financeCore';
import { getReminderData } from '../lib/financeReminders';
import { cn } from '../utils/cn';

const load = async () => {
  const [notes, links, calls, updates, indicators] = await Promise.all([getNotes(), getLinks(), getCalls(), getCallUpdates(), getIndicators()]);
  return { notes, links, calls, updates, indicators };
};

const TABS = [['notes', 'Notes'], ['fundamentals', 'Fundamentals'], ['calls', 'Predictions'], ['indicators', 'Indicators'], ['later', 'Later'], ['ask', 'Ask'], ['add', 'Add with AI']] as const;

export default function Finance() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([key]) => key === params.get('tab'))?.[0] ?? 'notes';
  const { data, failed, reload } = useLoad(load);
  // Loaded separately, so the rest of Finance still works if reminders can't be.
  const later = useLoad(getReminderData);
  // A price check can change both reminders and predictions.
  const reloadAll = () => { reload(); later.reload(); };
  const due = data?.calls.filter((c) => isDue(c)).length ?? 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-bold sm:text-4xl">Finance</h1>
        <p className="mt-1 text-sm text-muted-foreground">How money and economies work, what causes what, and what you think happens next.</p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Finance sections">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => setParams(key === 'notes' ? {} : { tab: key })}
            className={cn(
              'rounded-full border px-4 py-2 text-sm font-medium transition-colors',
              tab === key ? 'border-foreground bg-foreground text-background' : 'border-border bg-card hover:border-primary/40'
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {due > 0 && tab !== 'calls' && (
        <button type="button" onClick={() => setParams({ tab: 'calls' })} className="card card-hover w-full border-warning p-4 text-left text-sm font-medium">
          {due === 1 ? '1 prediction is' : `${due} predictions are`} ready to be scored. Were you right?
        </button>
      )}

      <ReadyList reminders={later.data?.reminders ?? []} predictions={data?.calls ?? []} onChanged={reloadAll} />

      {tab === 'fundamentals' ? (
        <FundamentalsTab />
      ) : tab === 'later' ? (
        later.data ? (
          <LaterTab data={later.data} onChanged={reloadAll} />
        ) : later.failed ? (
          <div role="alert" className="card space-y-3 p-8 text-center text-sm text-muted-foreground">
            <p>Could not load your reminders. Check your connection and that the reminders migration has been applied.</p>
            <button type="button" className="btn-secondary" onClick={later.reload}>Try again</button>
          </div>
        ) : (
          <div role="status" aria-label="Loading"><Skeleton height={240} rounded="xl" /></div>
        )
      ) : !data ? (
        failed ? (
          <div role="alert" className="card space-y-3 p-8 text-center text-sm text-muted-foreground">
            <p>Could not load Finance. Check your connection and that the Finance migration has been applied.</p>
            <button type="button" className="btn-secondary" onClick={reload}>Try again</button>
          </div>
        ) : (
          <div role="status" aria-label="Loading"><Skeleton height={240} rounded="xl" /></div>
        )
      ) : tab === 'notes' ? (
        <NotesTab notes={data.notes} links={data.links} />
      ) : tab === 'calls' ? (
        <CallsTab calls={data.calls} updates={data.updates} notes={data.notes} onChanged={reloadAll} />
      ) : tab === 'indicators' ? (
        <IndicatorsTab indicators={data.indicators} onChanged={reload} />
      ) : tab === 'add' ? (
        <AddWithAiTab notes={data.notes} links={data.links} indicators={data.indicators} onChanged={reloadAll} />
      ) : (
        <AskTab />
      )}
    </div>
  );
}
