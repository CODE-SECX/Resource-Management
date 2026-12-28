// The My English list keeps its whole state in the URL; this reads and writes it.
export type Kind = 'vocabulary' | 'lesson';
export type View = 'cards' | 'table';
export type Sort = 'relevance' | 'az' | 'newest' | 'updated';

export interface ListParams {
  kind: Kind;
  view: View;
  q: string;
  category: string;
  subcategory: string;
  reference: string;
  letter: string; // '', 'a'..'z' or '#'
  sort: Sort;
  page: number;
}

export const DEFAULT_PARAMS: ListParams = {
  kind: 'vocabulary', view: 'cards', q: '', category: '', subcategory: '', reference: '', letter: '', sort: 'relevance', page: 1,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SORTS: Sort[] = ['relevance', 'az', 'newest', 'updated'];

// The URL can hold anything, so every value is checked.
export function parseParams(search: URLSearchParams): ListParams {
  const id = (key: string) => {
    const value = search.get(key) ?? '';
    return UUID.test(value) ? value : '';
  };
  const kind: Kind = search.get('tab') === 'learning' ? 'lesson' : 'vocabulary';
  const letter = search.get('letter') ?? '';
  const sort = search.get('sort') as Sort;
  const page = Number(search.get('page'));
  return {
    kind,
    // The word & meaning table only exists for vocabulary.
    view: kind === 'vocabulary' && search.get('view') === 'table' ? 'table' : 'cards',
    q: (search.get('q') ?? '').slice(0, 200),
    category: id('cat'),
    subcategory: id('sub'),
    reference: id('ref'),
    letter: /^[a-z#]$/.test(letter) ? letter : '',
    sort: SORTS.includes(sort) ? sort : 'relevance',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function toSearchParams(p: ListParams): URLSearchParams {
  const out = new URLSearchParams();
  if (p.kind === 'lesson') out.set('tab', 'learning');
  if (p.view === 'table' && p.kind === 'vocabulary') out.set('view', 'table');
  if (p.q) out.set('q', p.q);
  if (p.category) out.set('cat', p.category);
  if (p.subcategory) out.set('sub', p.subcategory);
  if (p.reference) out.set('ref', p.reference);
  if (p.letter) out.set('letter', p.letter);
  if (p.sort !== 'relevance') out.set('sort', p.sort);
  if (p.page > 1) out.set('page', String(p.page));
  return out;
}

export const isFiltering = (p: ListParams) => Boolean(p.q.trim() || p.category || p.subcategory || p.reference || p.letter);

/** Arguments shared by the english_search and english_letters database functions. */
export const filterArgs = (p: ListParams) => ({
  p_kind: p.kind,
  p_query: p.q,
  p_category: p.category || null,
  p_subcategory: p.subcategory || null,
  p_reference: p.reference || null,
});
