// Languages a snippet can be tagged with. Pure data, so it can be used anywhere without loading the highlighter.
export interface LanguageDef {
  id: string;
  label: string;
  extensions: string[];
  /** Whole file names that identify the language (no extension to go by). */
  filenames?: string[];
}

export const AUTO = 'auto';
export const PLAIN = 'plaintext';

export const LANGUAGES: LanguageDef[] = [
  { id: PLAIN, label: 'Plain text', extensions: ['txt', 'log', 'text'] },
  { id: 'bash', label: 'Shell / Bash', extensions: ['sh', 'bash', 'zsh'], filenames: ['.bashrc', '.zshrc', '.profile', '.bash_profile'] },
  { id: 'powershell', label: 'PowerShell', extensions: ['ps1', 'psm1', 'psd1'] },
  { id: 'python', label: 'Python', extensions: ['py', 'pyw'] },
  { id: 'javascript', label: 'JavaScript', extensions: ['js', 'mjs', 'cjs', 'jsx'] },
  { id: 'typescript', label: 'TypeScript', extensions: ['ts', 'tsx', 'mts', 'cts'] },
  { id: 'json', label: 'JSON', extensions: ['json', 'jsonc', 'json5'] },
  { id: 'yaml', label: 'YAML', extensions: ['yml', 'yaml'] },
  { id: 'sql', label: 'SQL', extensions: ['sql'] },
  { id: 'html', label: 'HTML / XML', extensions: ['html', 'htm', 'xml', 'svg', 'xhtml'] },
  { id: 'css', label: 'CSS', extensions: ['css'] },
  { id: 'scss', label: 'SCSS', extensions: ['scss', 'sass'] },
  { id: 'go', label: 'Go', extensions: ['go'] },
  { id: 'rust', label: 'Rust', extensions: ['rs'] },
  { id: 'java', label: 'Java', extensions: ['java'] },
  { id: 'kotlin', label: 'Kotlin', extensions: ['kt', 'kts'] },
  { id: 'c', label: 'C', extensions: ['c', 'h'] },
  { id: 'cpp', label: 'C++', extensions: ['cpp', 'cc', 'cxx', 'hpp', 'hh'] },
  { id: 'csharp', label: 'C#', extensions: ['cs'] },
  { id: 'php', label: 'PHP', extensions: ['php'] },
  { id: 'ruby', label: 'Ruby', extensions: ['rb'], filenames: ['gemfile', 'rakefile'] },
  { id: 'swift', label: 'Swift', extensions: ['swift'] },
  { id: 'lua', label: 'Lua', extensions: ['lua'] },
  { id: 'perl', label: 'Perl', extensions: ['pl', 'pm'] },
  { id: 'dockerfile', label: 'Dockerfile', extensions: ['dockerfile'], filenames: ['dockerfile'] },
  { id: 'ini', label: 'INI / TOML', extensions: ['ini', 'toml', 'conf', 'cfg', 'env'], filenames: ['.env'] },
  { id: 'nginx', label: 'Nginx', extensions: [], filenames: ['nginx.conf'] },
  { id: 'makefile', label: 'Makefile', extensions: ['mk'], filenames: ['makefile'] },
  { id: 'markdown', label: 'Markdown', extensions: ['md', 'markdown'] },
  { id: 'graphql', label: 'GraphQL', extensions: ['graphql', 'gql'] },
  { id: 'diff', label: 'Diff / Patch', extensions: ['diff', 'patch'] },
];

const byId = new Map(LANGUAGES.map((l) => [l.id, l]));

export const languageLabel = (id: string) => (id === AUTO ? 'Auto' : byId.get(id)?.label ?? id);

/** Guess the language from a file name, or null when nothing matches. */
export function inferLanguage(fileName: string): string | null {
  const name = fileName.trim().toLowerCase().split(/[\\/]/).pop() ?? '';
  if (!name) return null;
  for (const lang of LANGUAGES) {
    if (lang.filenames?.includes(name)) return lang.id;
  }
  if (name.startsWith('dockerfile')) return 'dockerfile';
  const dot = name.lastIndexOf('.');
  if (dot === -1) return null;
  const ext = name.slice(dot + 1);
  return LANGUAGES.find((l) => l.extensions.includes(ext))?.id ?? null;
}
