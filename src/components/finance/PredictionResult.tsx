import { formatDate, type Call } from '../../lib/financeCore';

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 4 })}`;

/** Where a price prediction stands. Every figure was worked out by the server from fetched prices. */
export function PredictionResult({ call }: { call: Call }) {
  const closest = call.closest_price != null && call.closest_date && (
    <>{call.outcome ? 'Closest' : 'Closest so far'}: {inr(call.closest_price)} on {formatDate(call.closest_date)}, {call.progress! < 0 ? 'still on the wrong side of the start' : `${Math.round(call.progress!)}% of the way`}.</>
  );
  return (
    <div className="space-y-1 text-sm">
      <p>
        From {inr(call.start_price!)} on {formatDate(call.start_date!)} to {inr(call.target_price!)} ({call.percent! > 0 ? '+' : ''}{call.percent}%)
      </p>
      {call.outcome === 'right' && (
        <p className="font-medium text-success">Reached {inr(call.result_price!)} on {formatDate(call.result_date!)}.</p>
      )}
      {call.outcome !== 'right' && closest && <p>{closest}</p>}
      {call.outcome === 'wrong' && call.result_price != null && (
        <p>Last price before the deadline: {inr(call.result_price)} on {formatDate(call.result_date!)}.</p>
      )}
      {call.check_note && <p role="status" className="text-xs font-medium text-destructive">{call.check_note}</p>}
      <p className="text-xs text-muted-foreground">Price used: {call.basis}</p>
    </div>
  );
}
