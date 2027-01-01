import type { Kind, MapNode, MapSection } from '../../lib/projectMap';

// A small hand-drawn box-and-line renderer. The wobble is seeded from each id, so it never jumps
// between renders.

const WIDTH = 1000;
const COL_X = [30, 385, 740];
const W = 230;
const H = 74;
const TOP = 70;
const ROW = 108;

export const KIND_COLOR: Record<Kind, string> = {
  main: '#7c6cf0',
  finance: '#d9820b',
  model: '#db2777',
  outside: '#0d9488',
  plain: '#64748b',
  data: '#2f7fc1',
};

type Point = [number, number];

function random(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (spread: number) => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5;
    return (((h >>> 0) % 1000) / 1000 - 0.5) * 2 * spread;
  };
}

/** One pen stroke from a to b that bows and misses slightly. */
function stroke([x1, y1]: Point, [x2, y2]: Point, r: (s: number) => number) {
  const mx = (x1 + x2) / 2 + r(2.5);
  const my = (y1 + y2) / 2 + r(2.5);
  return `M${x1 + r(2)} ${y1 + r(2)}Q${mx} ${my} ${x2 + r(2)} ${y2 + r(2)}`;
}

function sketchBox(x: number, y: number, w: number, h: number, seed: string) {
  const r = random(seed);
  const corners: Point[] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return [0, 1].map(() => corners.map((c, i) => stroke(c, corners[(i + 1) % 4], r)).join('')).join('');
}

const place = (n: MapNode) => ({ x: COL_X[n.col], y: TOP + n.row * ROW });

function route(a: MapNode, b: MapNode, bend: boolean) {
  const p = place(a);
  const q = place(b);
  if (a.col === b.col) {
    if (bend) {
      const from: Point = [p.x, p.y + H / 2 + 14];
      const to: Point = [q.x, q.y + H / 2 - 14];
      return { from, c1: [p.x - 65, from[1]] as Point, c2: [q.x - 65, to[1]] as Point, to };
    }
    const down = q.y > p.y;
    const from: Point = [p.x + W / 2, down ? p.y + H : p.y];
    const to: Point = [q.x + W / 2, down ? q.y : q.y + H];
    const mid = (from[1] + to[1]) / 2;
    return { from, c1: [from[0], mid] as Point, c2: [to[0], mid] as Point, to };
  }
  const right = b.col > a.col;
  const from: Point = [right ? p.x + W : p.x, p.y + H / 2];
  const to: Point = [right ? q.x : q.x + W, q.y + H / 2];
  const mid = (from[0] + to[0]) / 2;
  return { from, c1: [mid, from[1]] as Point, c2: [mid, to[1]] as Point, to };
}

const onCurve = (t: number, a: number, b: number, c: number, d: number) =>
  (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;

interface Props {
  section: MapSection;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

export function SketchDiagram({ section, selected, onSelect }: Props) {
  const byId = new Map(section.nodes.map((n) => [n.id, n]));
  const height = TOP + Math.max(...section.nodes.map((n) => n.row)) * ROW + H + 30;
  const linked = new Set(
    section.edges.filter((e) => e.from === selected || e.to === selected).flatMap((e) => [e.from, e.to]),
  );
  if (selected) linked.add(selected);

  // Without its own zones, a map shows the three places things run.
  const columns = [
    { label: 'Your browser', col: 0 },
    { label: 'Your Supabase project', col: 1 },
    { label: 'Outside services', col: 2 },
  ].filter((c) => section.nodes.some((n) => n.col === c.col));

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${height}`}
      className="w-full min-w-[720px] font-hand text-foreground"
      role="group"
      aria-label={`${section.name} diagram`}
      onClick={() => onSelect(null)}
    >
      {section.zones
        ? section.zones.map((z) => {
            const x = COL_X[z.cols[0]] - 18;
            const y = TOP + z.rows[0] * ROW - 38;
            const w = COL_X[z.cols[1]] + W + 18 - x;
            const h = (z.rows[1] - z.rows[0]) * ROW + H + 54;
            return (
              <g key={z.label}>
                <rect x={x} y={y} width={w} height={h} rx={18} fill={KIND_COLOR[z.kind]} fillOpacity={0.06} />
                <path d={sketchBox(x, y, w, h, z.label)} fill="none" stroke={KIND_COLOR[z.kind]} strokeWidth={1.4} strokeDasharray="9 7" />
                <text x={x + 14} y={y + 24} fontSize={21} fontWeight={700} fill={KIND_COLOR[z.kind]}>{z.label}</text>
              </g>
            );
          })
        : columns.map(({ label, col }) => {
            const x = COL_X[col] - 18;
            const w = W + 36;
            const h = height - 26;
            return (
              <g key={label}>
                <path d={sketchBox(x, 14, w, h, label)} fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={1.2} strokeDasharray="9 7" />
                <text x={x + w / 2} y={42} textAnchor="middle" fontSize={22} fontWeight={700} fill="currentColor" opacity={0.6}>{label}</text>
              </g>
            );
          })}

      {section.edges.map((edge) => {
        const a = byId.get(edge.from)!;
        const b = byId.get(edge.to)!;
        const { from, c1, c2, to } = route(a, b, !!edge.bend);
        const r = random(`${edge.from}-${edge.to}`);
        const line = () =>
          `M${from[0]} ${from[1]}C${c1[0] + r(4)} ${c1[1] + r(4)} ${c2[0] + r(4)} ${c2[1] + r(4)} ${to[0]} ${to[1]}`;
        const angle = Math.atan2(to[1] - c2[1], to[0] - c2[0]);
        const head = [-0.45, 0.45]
          .map((d) => `M${to[0]} ${to[1]}L${to[0] - 13 * Math.cos(angle + d)} ${to[1] - 13 * Math.sin(angle + d)}`)
          .join('');
        const t = edge.at ?? 0.5;
        const active = !selected || edge.from === selected || edge.to === selected;
        // An arrow takes the colour of whichever end says most about it.
        const color = KIND_COLOR[a.kind === 'plain' || a.kind === 'data' ? b.kind : a.kind];
        return (
          <g key={`${edge.from}-${edge.to}`} opacity={active ? 1 : 0.15}>
            <path d={line() + line() + head} fill="none" stroke={color} strokeWidth={1.4} strokeLinecap="round" />
            {edge.label && (
              <text
                x={onCurve(t, from[0], c1[0], c2[0], to[0])}
                y={onCurve(t, from[1], c1[1], c2[1], to[1]) + 5}
                textAnchor="middle"
                fontSize={18}
                fill="currentColor"
                stroke="hsl(var(--card))"
                strokeWidth={6}
                paintOrder="stroke"
              >
                {edge.label}
              </text>
            )}
          </g>
        );
      })}

      {section.nodes.map((node) => {
        const { x, y } = place(node);
        const color = KIND_COLOR[node.kind];
        const toggle = () => onSelect(selected === node.id ? null : node.id);
        return (
          <g
            key={node.id}
            role="button"
            tabIndex={0}
            aria-pressed={selected === node.id}
            aria-label={`${node.title}, ${node.sub}`}
            className="cursor-pointer outline-none [&:focus-visible>rect]:fill-opacity-40 [&:hover>rect]:fill-opacity-30"
            opacity={!selected || linked.has(node.id) ? 1 : 0.3}
            onClick={(e) => {
              e.stopPropagation();
              toggle();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggle();
              }
            }}
          >
            <rect x={x} y={y} width={W} height={H} fill="hsl(var(--card))" />
            <rect x={x} y={y} width={W} height={H} fill={color} fillOpacity={selected === node.id ? 0.3 : 0.14} />
            <path d={sketchBox(x, y, W, H, node.id)} fill="none" stroke={color} strokeWidth={selected === node.id ? 2.2 : 1.4} strokeLinecap="round" />
            <text x={x + W / 2} y={y + 33} textAnchor="middle" fontSize={24} fontWeight={700} fill="currentColor">{node.title}</text>
            <text x={x + W / 2} y={y + 57} textAnchor="middle" fontSize={18} fill="currentColor" opacity={0.7}>{node.sub}</text>
          </g>
        );
      })}
    </svg>
  );
}
