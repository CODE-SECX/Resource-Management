import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Ban, Eye, Send, X } from 'lucide-react';
import '@fontsource/caveat/400.css';
import '@fontsource/caveat/700.css';
import { KIND_COLOR, SketchDiagram } from '../components/map/SketchDiagram';
import { PageHeader } from '../components/ui/PageHeader';
import { AI_FEATURES, SECTIONS, type Kind, type MapSection } from '../lib/projectMap';
import { cn } from '../utils/cn';

const LEGEND: [Kind, string][] = [
  ['main', 'Main library AI'],
  ['finance', 'Finance AI (separate)'],
  ['model', 'AI model'],
  ['outside', 'Outside service, not AI'],
  ['data', 'Stored data'],
  ['plain', 'No AI'],
];

const BADGE: Record<MapSection['ai'], { text: string; color: string }> = {
  main: { text: 'Uses main AI', color: KIND_COLOR.main },
  finance: { text: 'Uses separate Finance AI', color: KIND_COLOR.finance },
  both: { text: 'Whole project', color: KIND_COLOR.data },
  none: { text: 'No AI', color: KIND_COLOR.plain },
};

const dot = (color: string): CSSProperties => ({ backgroundColor: color });

function Boundary({ icon: Icon, title, items }: { icon: typeof Eye; title: string; items: string[] }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
        <Icon className="h-4 w-4 text-muted-foreground" />
        {title}
      </h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function ProjectMap() {
  const [params, setParams] = useSearchParams();
  const section = SECTIONS.find((s) => s.id === params.get('s')) ?? SECTIONS[0];
  const [selected, setSelected] = useState<string | null>(null);
  const node = section.nodes.find((n) => n.id === selected);
  const badge = BADGE[section.ai];

  useEffect(() => setSelected(null), [section.id]);

  const open = (id: string) => setParams(id === 'overview' ? {} : { s: id });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader title="Project Map" subtitle="How every section fits together, what uses AI, and where the boundaries are." />

      <nav className="mb-5 flex flex-wrap gap-2" aria-label="Map sections">
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => open(s.id)}
            aria-current={s.id === section.id ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
              s.id === section.id
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border bg-card text-muted-foreground hover:text-foreground',
            )}
          >
            <span className="h-2 w-2 rounded-full" style={dot(BADGE[s.ai].color)} />
            {s.name}
          </button>
        ))}
      </nav>

      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="rounded-full border px-2.5 py-0.5 text-xs font-semibold" style={{ borderColor: badge.color, color: badge.color }}>
          {badge.text}
        </span>
        <p className="text-sm text-muted-foreground">{section.summary}</p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-card p-2 sm:p-4">
        <SketchDiagram section={section} selected={selected} onSelect={setSelected} />
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {LEGEND.map(([kind, label]) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={dot(KIND_COLOR[kind])} />
            {label}
          </li>
        ))}
      </ul>

      <div aria-live="polite">
        {node ? (
          <div className="mt-4 rounded-xl border-2 bg-card p-4" style={{ borderColor: KIND_COLOR[node.kind] }}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-semibold text-foreground">{node.title}</h2>
              <button type="button" className="btn-ghost -m-1 p-1" onClick={() => setSelected(null)} aria-label="Close details">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{node.detail}</p>
            {node.files?.map((file) => (
              <code key={file} className="mr-2 mt-2 inline-block break-all rounded bg-muted px-1.5 py-0.5 text-xs">{file}</code>
            ))}
            {node.goto && node.goto !== section.id && (
              <button
                type="button"
                onClick={() => open(node.goto!)}
                className="mt-3 flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                Open the {SECTIONS.find((s) => s.id === node.goto)?.name} map <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">Click any box to see what it does and which files it lives in.</p>
        )}
      </div>

      <div className="mt-6 grid gap-3 md:grid-cols-3">
        <Boundary icon={Eye} title="Can read" items={section.reads} />
        <Boundary icon={Ban} title="Out of bounds" items={section.never} />
        <Boundary icon={Send} title="Sent to the AI" items={section.sentToAi} />
      </div>

      {section.id === 'overview' && (
        <section className="mt-8">
          <h2 className="mb-3 text-lg font-semibold text-foreground">Every place AI is used</h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  {['Feature', 'Runs in', 'Called when'].map((h) => (
                    <th key={h} className="px-4 py-2 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {AI_FEATURES.map((f) => (
                  <tr key={f.feature}>
                    <td className="px-4 py-2">
                      <button type="button" onClick={() => open(f.section)} className="flex items-center gap-2 text-left font-medium text-foreground hover:text-primary">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={dot(BADGE[SECTIONS.find((s) => s.id === f.section)!.ai].color)} />
                        {f.feature}
                      </button>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs text-muted-foreground">{f.runs}</td>
                    <td className="px-4 py-2 text-muted-foreground">{f.when}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
