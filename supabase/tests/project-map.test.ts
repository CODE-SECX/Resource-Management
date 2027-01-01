// Keeps the Project Map page honest as the code changes.
import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_FEATURES, SECTIONS } from '../../src/lib/projectMap';

const nodes = SECTIONS.flatMap((s) => s.nodes);
const ids = SECTIONS.map((s) => s.id);

describe('project map', () => {
  it('mentions every Edge Function', () => {
    const functions = readdirSync('supabase/functions').filter((name) => !name.startsWith('_'));
    const files = nodes.flatMap((n) => n.files ?? []);
    for (const name of functions) expect(files).toContain(`supabase/functions/${name}/index.ts`);
  });

  it('only points at files that exist', () => {
    for (const file of nodes.flatMap((n) => n.files ?? [])) expect(existsSync(file), file).toBe(true);
  });

  it('only links boxes and maps that exist', () => {
    for (const section of SECTIONS) {
      const own = section.nodes.map((n) => n.id);
      expect(new Set(own).size, section.id).toBe(own.length);
      for (const edge of section.edges) expect(own, section.id).toEqual(expect.arrayContaining([edge.from, edge.to]));
    }
    for (const target of [...nodes.flatMap((n) => n.goto ?? []), ...AI_FEATURES.map((f) => f.section)]) {
      expect(ids).toContain(target);
    }
  });
});
