// What the Project Map page draws. Update this when a section, Edge Function or AI feature changes;
// supabase/tests/project-map.test.ts catches missing functions, dead file paths and broken lines.

/** main = AI over the library, finance = the walled-off Finance AI, model = Gemini itself. */
export type Kind = 'main' | 'finance' | 'model' | 'outside' | 'plain' | 'data';

export interface MapNode {
  id: string;
  /** Column: 0 your browser, 1 your Supabase project, 2 outside services. */
  col: 0 | 1 | 2;
  row: number;
  kind: Kind;
  title: string;
  sub: string;
  detail: string;
  files?: string[];
  /** Opens another map from the detail panel. */
  goto?: string;
}

export interface MapEdge {
  from: string;
  to: string;
  label?: string;
  /** Route around the side, for boxes in one column that aren't next to each other. */
  bend?: boolean;
  /** Where along the line the label sits, 0 to 1. */
  at?: number;
}

export interface MapZone {
  label: string;
  kind: Kind;
  cols: [number, number];
  rows: [number, number];
}

export interface MapSection {
  id: string;
  name: string;
  ai: 'main' | 'finance' | 'both' | 'none';
  summary: string;
  nodes: MapNode[];
  edges: MapEdge[];
  zones?: MapZone[];
  reads: string[];
  never: string[];
  sentToAi: string[];
}

const gemini = (row: number, detail: string): MapNode => ({
  id: 'gemini', col: 2, row, kind: 'model', title: 'Google Gemini', sub: 'the AI model', detail,
  files: ['supabase/functions/_shared/gemini.ts'],
});

const GEMINI_SHARED =
  'One client and one API key (GEMINI_API_KEY) serve every AI feature. The key stays on the server and never reaches the browser.';

export const SECTIONS: MapSection[] = [
  {
    id: 'overview',
    name: 'Overview',
    ai: 'both',
    summary: 'Two separate AI areas share one model. Everything in the bottom boundary works without AI. Click a box to open it.',
    zones: [
      { label: 'AI · main library', kind: 'main', cols: [0, 1], rows: [0, 1] },
      { label: 'AI · Finance only, walled off', kind: 'finance', cols: [0, 1], rows: [2.5, 2.5] },
      { label: 'No AI at all', kind: 'plain', cols: [0, 2], rows: [4, 4] },
    ],
    nodes: [
      { id: 'library', col: 0, row: 0, kind: 'main', title: 'Resources & Learning', sub: '+ AI Assistant', goto: 'library', detail: 'Your saved items. They are indexed for search by meaning, and the AI Assistant answers from them.' },
      { id: 'organise', col: 0, row: 1, kind: 'main', title: 'Library Organizer', sub: 'admins only', goto: 'organizer', detail: 'AI suggests how to tidy categories and tags. You approve before anything changes.' },
      { id: 'aiFn', col: 1, row: 0, kind: 'main', title: 'ai', sub: 'index · search · ask', goto: 'assistant', detail: 'Edge Function behind the AI Assistant and indexing.', files: ['supabase/functions/ai/index.ts'] },
      { id: 'inspector', col: 1, row: 1, kind: 'main', title: 'taxonomy-inspector', sub: 'suggests, never applies', goto: 'organizer', detail: 'Edge Function that inspects your taxonomy and items.', files: ['supabase/functions/taxonomy-inspector/index.ts'] },
      { id: 'finance', col: 0, row: 2.5, kind: 'finance', title: 'Finance', sub: 'its own assistant', goto: 'finance', detail: 'Notes, predictions and reminders. Its AI reads only Finance data, and the main AI never reads Finance.' },
      { id: 'financeFn', col: 1, row: 2.5, kind: 'finance', title: '4 finance functions', sub: 'ai · market · daily · files', goto: 'later', detail: 'finance-ai, finance-market and finance-daily. finance-files keeps attached PDFs and images in Cloudflare R2 and uses no AI.', files: ['supabase/functions/finance-ai/index.ts', 'supabase/functions/finance-market/index.ts', 'supabase/functions/finance-daily/index.ts', 'supabase/functions/finance-files/index.ts'] },
      gemini(0.8, GEMINI_SHARED),
      { id: 'sources', col: 2, row: 2.5, kind: 'outside', title: 'News & prices', sub: 'Tavily, price sources', detail: 'Not AI. Web news search and daily prices, used only by Finance.' },
      { id: 'tools', col: 0, row: 4, kind: 'plain', title: 'Notes · Commands · Code', sub: 'stored and shown only', goto: 'tools', detail: 'Plain storage. Code is never executed.' },
      { id: 'english', col: 1, row: 4, kind: 'plain', title: 'My English', sub: 'a world of its own', goto: 'english', detail: 'Its own categories and search. Never appears in AI features.' },
      { id: 'basics', col: 2, row: 4, kind: 'plain', title: 'Taxonomy · Dashboard', sub: '+ Favourites', goto: 'organise', detail: 'Manual organising and overview pages.' },
    ],
    edges: [
      { from: 'library', to: 'aiFn' },
      { from: 'organise', to: 'inspector' },
      { from: 'aiFn', to: 'gemini' },
      { from: 'inspector', to: 'gemini' },
      { from: 'finance', to: 'financeFn' },
      { from: 'financeFn', to: 'gemini', label: 'same model', at: 0.55 },
      { from: 'financeFn', to: 'sources' },
    ],
    reads: ['Main AI: Resources, Learning and their categories and tags', 'Finance AI: finance_* tables only'],
    never: ['Main AI never reads Finance or My English', 'Finance AI never reads any other section', 'Neither AI reads Notes, Commands or Code'],
    sentToAi: ['Only what each feature needs. Open a section to see exactly what.'],
  },
  {
    id: 'library',
    name: 'Resources & Learning',
    ai: 'main',
    summary: 'Saving an item also indexes it, so it can be found by meaning. The ordinary search bar and lists use no AI.',
    nodes: [
      { id: 'pages', col: 0, row: 0, kind: 'plain', title: 'Lists & editor', sub: 'add, edit, search bar', detail: 'Rich-text items with categories and tags. The top search bar matches words only.', files: ['src/pages/Resources.tsx', 'src/pages/Learning.tsx'] },
      { id: 'related', col: 0, row: 1.2, kind: 'main', title: 'Related content', sub: 'under every item', detail: 'Compares stored vectors in the database. It calls the AI only if the item was never indexed.', files: ['src/components/RelatedContent.tsx'] },
      { id: 'share', col: 0, row: 2.4, kind: 'plain', title: 'Public share page', sub: 'no sign-in needed', detail: 'Anyone with the link can read that one item.', files: ['src/pages/PublicResource.tsx', 'src/pages/PublicLearning.tsx'] },
      { id: 'aiFn', col: 1, row: 0, kind: 'main', title: 'ai function', sub: 'action: index', detail: 'Turns changed items into vectors. Unchanged items are skipped. Runs with your sign-in, so row-level security applies.', files: ['supabase/functions/ai/index.ts'], goto: 'assistant' },
      { id: 'vectors', col: 1, row: 1.2, kind: 'data', title: 'content_embeddings', sub: 'one vector per item', detail: 'The search-by-meaning index. Deleting an item removes its vector.' },
      { id: 'items', col: 1, row: 2.4, kind: 'data', title: 'resources · learning', sub: '+ taxonomy, share_tokens', detail: 'Your content, private to you.' },
      gemini(0, 'Receives item text and returns a vector: a list of numbers describing its meaning.'),
    ],
    edges: [
      { from: 'pages', to: 'aiFn', label: 'after save' },
      { from: 'aiFn', to: 'gemini', label: 'item text' },
      { from: 'aiFn', to: 'vectors', label: 'stores' },
      { from: 'related', to: 'vectors', label: 'compare', at: 0.25 },
      { from: 'pages', to: 'items', label: 'save, read', at: 0.72 },
      { from: 'share', to: 'items', label: 'by link' },
    ],
    reads: ['Your resources and learning items', 'Their category, subcategory and tag names'],
    never: ['Finance, My English, Notes, Commands, Code'],
    sentToAi: ['Title, skill level, category and tag names, URL and text of a changed item'],
  },
  {
    id: 'assistant',
    name: 'AI Assistant',
    ai: 'main',
    summary: 'Ask and Search call the AI. Duplicate detection only compares vectors already stored.',
    nodes: [
      { id: 'ask', col: 0, row: 0, kind: 'main', title: 'Ask', sub: 'answers with sources', detail: 'Answers only from your own items and links to them.', files: ['src/pages/AiAssistant.tsx'] },
      { id: 'search', col: 0, row: 1.1, kind: 'main', title: 'Search', sub: 'meaning + exact titles', detail: 'Semantic search plus title matches.', files: ['src/lib/ai.ts'] },
      { id: 'dupes', col: 0, row: 2.4, kind: 'plain', title: 'Duplicate items', sub: 'no AI call', detail: 'A database function finds vectors that are almost identical.' },
      { id: 'aiFn', col: 1, row: 0.55, kind: 'main', title: 'ai function', sub: 'ask · search', detail: 'Finds the closest items, then for Ask sends the best 8 to Gemini. No write to your content.', files: ['supabase/functions/ai/index.ts'] },
      { id: 'vectors', col: 1, row: 2.4, kind: 'data', title: 'content_embeddings', sub: 'search index', detail: 'Built from your items. "Sync index" catches anything missed.' },
      { id: 'items', col: 1, row: 3.6, kind: 'data', title: 'resources · learning', sub: 'your content', detail: 'The only content the main AI can see.', goto: 'library' },
      gemini(0.55, 'Embeds the question, then writes an answer from the items it is given.'),
    ],
    edges: [
      { from: 'ask', to: 'aiFn' },
      { from: 'search', to: 'aiFn' },
      { from: 'aiFn', to: 'gemini', label: 'question' },
      { from: 'aiFn', to: 'vectors', label: 'find closest' },
      { from: 'dupes', to: 'vectors', label: 'compare' },
      { from: 'items', to: 'vectors', label: 'indexed into' },
    ],
    reads: ['Resources and learning items only'],
    never: ['Outside knowledge is not allowed in answers', 'Finance, My English and other sections'],
    sentToAi: ['Your question and the last 6 chat turns', 'Title, URL, tags and up to 1,500 characters of the 8 closest items'],
  },
  {
    id: 'organizer',
    name: 'Library Organizer',
    ai: 'main',
    summary: 'The AI only writes suggestions. Your library changes when you approve and apply them, and you can undo.',
    nodes: [
      { id: 'page', col: 0, row: 0, kind: 'main', title: 'Start inspection', sub: 'admins only', detail: 'Full or only new and changed items.', files: ['src/pages/LibraryOrganizer.tsx'] },
      { id: 'review', col: 0, row: 1.5, kind: 'plain', title: 'Review & apply', sub: 'you decide', detail: 'Approve or reject each suggestion, apply, and undo.', files: ['src/lib/taxonomyInspector.ts'] },
      { id: 'fn', col: 1, row: 0, kind: 'main', title: 'taxonomy-inspector', sub: 'background, resumable', detail: 'Works in chunks and saves progress. Invalid suggestions are thrown away.', files: ['supabase/functions/taxonomy-inspector/index.ts'] },
      { id: 'proposals', col: 1, row: 1.5, kind: 'data', title: 'taxonomy_proposals', sub: 'suggestions only', detail: 'Rejected suggestions are remembered and not repeated.' },
      { id: 'library', col: 1, row: 3, kind: 'data', title: 'Your library', sub: 'taxonomy + items', detail: 'Changed only by the database apply function, never by the AI.' },
      gemini(0, 'Sees your taxonomy and items under short aliases and returns proposals.'),
    ],
    edges: [
      { from: 'page', to: 'fn', label: 'start' },
      { from: 'fn', to: 'gemini', label: 'items' },
      { from: 'fn', to: 'proposals', label: 'writes' },
      { from: 'review', to: 'proposals', label: 'approve' },
      { from: 'review', to: 'library', label: 'apply / undo' },
    ],
    reads: ['Categories, subcategories, tags', 'Resources and learning items'],
    never: ['The AI cannot change your library', 'Finance, My English and other sections'],
    sentToAi: ['Taxonomy names', 'Title, URL, current labels and part of the text of each item inspected'],
  },
  {
    id: 'finance',
    name: 'Finance AI',
    ai: 'finance',
    summary: 'A separate assistant. Its AI code can open only finance_* tables, which the server enforces.',
    nodes: [
      { id: 'ask', col: 0, row: 0, kind: 'finance', title: 'Ask tab', sub: 'your Finance data only', detail: 'Lists the records used. An answer with a figure that is not in your records is withheld.', files: ['src/components/finance/AskTab.tsx'] },
      { id: 'draft', col: 0, row: 1.1, kind: 'finance', title: 'Add with AI', sub: 'drafts, you confirm', detail: 'Turns your words into draft entries. Nothing is saved until you confirm.', files: ['src/components/finance/AddWithAiTab.tsx'] },
      { id: 'predict', col: 0, row: 2.2, kind: 'finance', title: 'Predictions', sub: 'yours or the AI’s', detail: 'Your own predictions need no AI. An AI prediction asks for a confidence and reasoning.', files: ['src/components/finance/CallsTab.tsx'] },
      { id: 'reviewUi', col: 0, row: 3.3, kind: 'finance', title: 'Write review', sub: 'why it hit or missed', detail: 'Likely reasons from news of that period. Possible explanations, not proven causes.', files: ['src/pages/FinanceReport.tsx'] },
      { id: 'notes', col: 0, row: 4.5, kind: 'plain', title: 'Notes & indicators', sub: 'no AI', detail: 'Notes, cause-and-effect links and readings are saved straight to the database.', files: ['src/lib/finance.ts'] },
      { id: 'finAi', col: 1, row: 0.55, kind: 'finance', title: 'finance-ai', sub: 'ask · draft', detail: 'Read-only on your entries. It logs usage for the daily limit (100 by default).', files: ['supabase/functions/finance-ai/index.ts', 'supabase/functions/_shared/financeDb.ts'] },
      { id: 'market', col: 1, row: 2.75, kind: 'finance', title: 'finance-market', sub: 'predict · review', detail: 'Fetches prices and saves predictions and reviews. Its AI steps get the Finance-only handle.', files: ['supabase/functions/finance-market/index.ts'] },
      { id: 'tables', col: 1, row: 4.5, kind: 'data', title: 'finance_* tables', sub: 'nothing else', detail: 'Notes, links, predictions, indicators, reminders, prices, reviews and usage.' },
      gemini(1.3, 'Answers, drafts, estimates and reviews.'),
      { id: 'prices', col: 2, row: 2.75, kind: 'outside', title: 'Price sources', sub: 'mfapi · CoinGecko …', detail: 'mfapi.in, Frankfurter, CoinGecko and metals.dev. No stocks. Not AI.', files: ['supabase/functions/_shared/financeMarket.ts'] },
      { id: 'tavily', col: 2, row: 3.9, kind: 'outside', title: 'Tavily', sub: 'news search', detail: 'Finds news for the period of a closed prediction. Not your data.' },
    ],
    edges: [
      { from: 'ask', to: 'finAi' },
      { from: 'draft', to: 'finAi' },
      { from: 'predict', to: 'market' },
      { from: 'reviewUi', to: 'market' },
      { from: 'finAi', to: 'gemini' },
      { from: 'market', to: 'gemini' },
      { from: 'market', to: 'prices' },
      { from: 'market', to: 'tavily' },
      { from: 'finAi', to: 'tables', label: 'reads', bend: true, at: 0.75 },
      { from: 'market', to: 'tables', label: 'saves' },
      { from: 'notes', to: 'tables' },
    ],
    reads: ['finance_* tables only'],
    never: ['Resources, Learning, My English or any other section', 'Never saves a draft without your confirmation'],
    sentToAi: ['Ask: your question and the relevant Finance records', 'Add with AI: your text and existing notes, links, indicators', 'AI prediction: the claim, your data and price history', 'Review: the prediction, your updates and news results'],
  },
  {
    id: 'later',
    name: 'Finance reminders',
    ai: 'finance',
    summary: 'Later reminders and open predictions are checked daily, even with the app closed. Only news events use AI.',
    nodes: [
      { id: 'timer', col: 1, row: 0, kind: 'plain', title: 'Daily timer', sub: '23:30 IST · pg_cron', detail: 'Calls finance-daily with a secret, not a user sign-in.' },
      { id: 'daily', col: 1, row: 1.1, kind: 'finance', title: 'finance-daily', sub: 'checks everyone’s', detail: 'Uses the server key, limited to one user’s rows at a time.', files: ['supabase/functions/finance-daily/index.ts', 'supabase/functions/_shared/financeCheck.ts'] },
      { id: 'market', col: 1, row: 2.3, kind: 'finance', title: 'finance-market', sub: 'create · check now', detail: 'The same checks, run when you ask. Uses the server key, limited to your rows.', files: ['supabase/functions/finance-market/index.ts'] },
      { id: 'tables', col: 1, row: 3.6, kind: 'data', title: 'finance_* tables', sub: 'reminders, prices', detail: 'Results appear under Ready for you.' },
      { id: 'laterUi', col: 0, row: 2.3, kind: 'plain', title: 'Later tab', sub: 'date, price, %, event', detail: 'Things to buy or look at when something happens.', files: ['src/components/finance/LaterTab.tsx'] },
      { id: 'ready', col: 0, row: 3.6, kind: 'plain', title: 'Ready for you', sub: 'triggered items', detail: 'An event match waits for you to confirm it.', files: ['src/components/finance/ReadyList.tsx'] },
      { id: 'prices', col: 2, row: 0.3, kind: 'outside', title: 'Price sources', sub: 'not AI', detail: 'Date, price and % triggers are plain arithmetic.' },
      { id: 'tavily', col: 2, row: 1.5, kind: 'outside', title: 'Tavily', sub: 'news search', detail: 'Searches news for the event you described.' },
      gemini(2.7, 'Judges whether a news result says the event has already happened.'),
    ],
    edges: [
      { from: 'timer', to: 'daily' },
      { from: 'laterUi', to: 'market' },
      { from: 'daily', to: 'prices' },
      { from: 'daily', to: 'tavily' },
      { from: 'daily', to: 'gemini', label: 'events only', at: 0.6 },
      { from: 'daily', to: 'tables', bend: true },
      { from: 'market', to: 'tables' },
      { from: 'ready', to: 'tables' },
    ],
    reads: ['Waiting reminders, open predictions, stored prices'],
    never: ['Anything outside Finance'],
    sentToAi: ['The event you described and the news results. Nothing else.'],
  },
  {
    id: 'english',
    name: 'My English',
    ai: 'none',
    summary: 'A self-contained section with its own categories, subcategories, references and search.',
    nodes: [
      { id: 'page', col: 0, row: 0, kind: 'plain', title: 'Words & lessons', sub: 'search, filters, A-Z', detail: 'Typo-tolerant search done by the database, not by AI.', files: ['src/pages/MyEnglish.tsx'] },
      { id: 'entry', col: 0, row: 1.2, kind: 'plain', title: 'One entry', sub: 'read and edit', detail: 'Word, meaning and lesson text.', files: ['src/pages/MyEnglishEntry.tsx'] },
      { id: 'search', col: 1, row: 0, kind: 'data', title: 'english_search', sub: 'database function', detail: 'Search and letter index run inside Postgres.' },
      { id: 'tables', col: 1, row: 1.2, kind: 'data', title: 'english_* tables', sub: 'own taxonomy', detail: 'Not shared with the main library.' },
    ],
    edges: [
      { from: 'page', to: 'search' },
      { from: 'entry', to: 'tables' },
      { from: 'search', to: 'tables' },
    ],
    reads: ['english_* tables only'],
    never: ['Main search, dashboard and AI features never show this content'],
    sentToAi: ['Nothing'],
  },
  {
    id: 'tools',
    name: 'Notes, Commands, Code',
    ai: 'none',
    summary: 'Plain storage and copy tools. None of them use the library taxonomy; Code has its own categories.',
    nodes: [
      { id: 'notes', col: 0, row: 0, kind: 'plain', title: 'Notes', sub: 'sticky notes', detail: 'Quick notes.', files: ['src/pages/StickyNotes.tsx'] },
      { id: 'commands', col: 0, row: 1.1, kind: 'plain', title: 'Commands', sub: 'copy, swap IP / user', detail: 'Change swaps values without altering the saved command.', files: ['src/pages/Commands.tsx'] },
      { id: 'code', col: 0, row: 2.2, kind: 'plain', title: 'Code', sub: 'files and folders', detail: 'Stored and displayed as text, never executed.', files: ['src/pages/Snippets.tsx'] },
      { id: 'shared', col: 0, row: 3.4, kind: 'plain', title: 'Public file link', sub: 'no sign-in needed', detail: 'Only the one file whose link you hold. Links cannot be listed, and you can switch them off.', files: ['src/pages/PublicSnippet.tsx', 'src/lib/snippetSharing.ts'] },
      { id: 'tNotes', col: 1, row: 0, kind: 'data', title: 'sticky_notes', sub: 'private to you', detail: 'Notes table.' },
      { id: 'tCommands', col: 1, row: 1.1, kind: 'data', title: 'commands', sub: 'private to you', detail: 'Commands table.' },
      { id: 'tCode', col: 1, row: 2.2, kind: 'data', title: 'snippets', sub: 'private to you', detail: 'Code files table.' },
      { id: 'folders', col: 1, row: 3.4, kind: 'data', title: 'snippet_categories', sub: 'Code’s own', detail: 'Categories and sub-categories managed on the Code page. Separate from the library taxonomy.', files: ['src/lib/snippetCategories.ts'] },
    ],
    edges: [
      { from: 'notes', to: 'tNotes' },
      { from: 'commands', to: 'tCommands' },
      { from: 'code', to: 'tCode' },
      { from: 'tCode', to: 'folders', label: 'filed under' },
      { from: 'shared', to: 'tCode', label: 'one file' },
    ],
    reads: ['Each reads only its own tables', 'A public link returns one file’s name, description and code'],
    never: ['No AI feature reads them'],
    sentToAi: ['Nothing'],
  },
  {
    id: 'organise',
    name: 'Taxonomy & Dashboard',
    ai: 'none',
    summary: 'Manual organising and overview pages over Resources and Learning.',
    nodes: [
      { id: 'dash', col: 0, row: 0, kind: 'plain', title: 'Dashboard', sub: 'recent and counts', detail: 'Overview of resources and learning.', files: ['src/pages/Dashboard.tsx'] },
      { id: 'fav', col: 0, row: 1.1, kind: 'plain', title: 'Favourites', sub: 'starred items', detail: 'Starred resources and learning.', files: ['src/pages/Favourites.tsx'] },
      { id: 'tax', col: 0, row: 2.4, kind: 'plain', title: 'Taxonomy', sub: 'drag and drop', detail: 'Categories, subcategories and tags, edited by hand.', files: ['src/pages/Taxonomy.tsx'] },
      { id: 'items', col: 1, row: 0.55, kind: 'data', title: 'resources · learning', sub: 'your content', detail: 'The main library.', goto: 'library' },
      { id: 'terms', col: 1, row: 2.4, kind: 'data', title: 'categories · tags', sub: 'used by the library', detail: 'Used by Resources and Learning. The Library Organizer suggests changes here.', goto: 'organizer' },
    ],
    edges: [
      { from: 'dash', to: 'items' },
      { from: 'fav', to: 'items' },
      { from: 'tax', to: 'terms' },
      { from: 'terms', to: 'items', label: 'labels' },
    ],
    reads: ['Resources, learning, categories, subcategories, tags'],
    never: ['No AI on these pages'],
    sentToAi: ['Nothing'],
  },
];

export const AI_FEATURES: { feature: string; section: string; runs: string; when: string }[] = [
  { feature: 'Indexing for search by meaning', section: 'library', runs: 'ai', when: 'You save an item, or press Sync index' },
  { feature: 'Ask and Search', section: 'assistant', runs: 'ai', when: 'You ask or search' },
  { feature: 'Library Organizer', section: 'organizer', runs: 'taxonomy-inspector', when: 'An admin starts an inspection' },
  { feature: 'Finance Ask and Add with AI', section: 'finance', runs: 'finance-ai', when: 'You ask or draft' },
  { feature: 'AI predictions and reviews', section: 'finance', runs: 'finance-market', when: 'You request one' },
  { feature: 'News event reminders', section: 'later', runs: 'finance-daily / finance-market', when: 'Daily, or on Check now' },
];
