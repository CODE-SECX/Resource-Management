import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatDate, formatValue, type Reading } from '../../lib/financeCore';

const W = 600;
const H = 160;
const PAD = 8;

const time = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** One series over time. Readings must be in date order. Points are spaced by date, not by position. */
export function LineChart({ readings, unit, label }: { readings: Reading[]; unit: string; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const values = readings.map((r) => r.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const start = time(readings[0].as_of);
  const span = time(readings[readings.length - 1].as_of) - start;
  // Positions as percentages, so dots and tooltip stay round and crisp at any width.
  const points = readings.map((r) => ({
    x: span ? ((time(r.as_of) - start) / span) * 100 : 50,
    y: max === min ? 50 : (PAD + (1 - (r.value - min) / (max - min)) * (H - 2 * PAD)) * (100 / H),
  }));
  const shown = active !== null && active < readings.length ? active : null;

  const dot = points[shown ?? points.length - 1]; // the latest reading, unless one is being inspected

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * 100;
    setActive(points.reduce((best, p, i) => (Math.abs(p.x - x) < Math.abs(points[best].x - x) ? i : best), 0));
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    setActive((i) => Math.min(readings.length - 1, Math.max(0, (i ?? readings.length - 1) + step)));
  };

  return (
    <figure aria-label={label}>
      <div className="flex gap-2">
        <div className="flex h-40 flex-col justify-between text-right text-xs tabular-nums text-muted-foreground">
          <span>{formatValue(max, '')}</span>
          {max !== min && <span>{formatValue(min, '')}</span>}
        </div>
        <div
          className="relative h-40 min-w-0 flex-1 touch-pan-y border-b border-border"
          tabIndex={0}
          role="img"
          aria-label={`${label}: ${readings.length} readings. Use arrow keys to step through them.`}
          onPointerMove={onMove}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKey}
          onBlur={() => setActive(null)}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true">
            <polyline
              points={points.map((p) => `${(p.x * W) / 100},${(p.y * H) / 100}`).join(' ')}
              fill="none"
              stroke="hsl(var(--primary))"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card" style={{ left: `${dot.x}%`, top: `${dot.y}%` }} />
          {shown !== null && (
            <>
              <span className="pointer-events-none absolute inset-y-0 w-px bg-border" style={{ left: `${points[shown].x}%` }} />
              <span
                role="status"
                className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs shadow-dropdown"
                style={{ left: `${points[shown].x}%`, transform: `translate(-${points[shown].x}%, -100%)` }}
              >
                <strong>{formatValue(readings[shown].value, unit)}</strong> · {formatDate(readings[shown].as_of)}
              </span>
            </>
          )}
        </div>
      </div>
      <figcaption className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>{formatDate(readings[0].as_of)}</span>
        {readings.length > 1 && <span>{formatDate(readings[readings.length - 1].as_of)}</span>}
      </figcaption>
    </figure>
  );
}
