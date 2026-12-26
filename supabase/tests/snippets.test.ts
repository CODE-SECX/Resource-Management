import { describe, expect, it } from 'vitest';
import { highlightCode } from '../../src/lib/highlight';
import { inferLanguage } from '../../src/lib/languages';
import { matchesWords, normalizeTags, searchWords, type Snippet } from '../../src/lib/snippets';

describe('inferLanguage', () => {
  it('uses the extension', () => {
    expect(inferLanguage('deploy.sh')).toBe('bash');
    expect(inferLanguage('docker-compose.YML')).toBe('yaml');
    expect(inferLanguage('src/app/main.tsx')).toBe('typescript');
  });
  it('knows files that have no extension', () => {
    expect(inferLanguage('Dockerfile')).toBe('dockerfile');
    expect(inferLanguage('Dockerfile.prod')).toBe('dockerfile');
    expect(inferLanguage('nginx.conf')).toBe('nginx');
    expect(inferLanguage('.bashrc')).toBe('bash');
  });
  it('returns null when it cannot tell', () => {
    expect(inferLanguage('')).toBeNull();
    expect(inferLanguage('notes')).toBeNull();
    expect(inferLanguage('archive.xyz')).toBeNull();
  });
});

describe('highlightCode', () => {
  const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  it.each(['html', 'javascript', 'bash', 'plaintext', 'auto', 'not-a-language'])('never lets code become markup (%s)', (lang) => {
    const html = highlightCode(hostile, lang);
    expect(html).not.toMatch(/<(img|script)/i);
    expect(html).toContain('&lt;');
  });
  it('colours known languages and keeps every character', () => {
    const html = highlightCode('def f():\n    return "hi"', 'python');
    expect(html).toContain('hljs-keyword');
    expect(html.replace(/<[^>]+>/g, '')).toBe('def f():\n    return &quot;hi&quot;');
  });
});

describe('tags and search', () => {
  it('normalizes tags', () => {
    expect(normalizeTags([' Docker ', 'docker', '', 'k8s  prod'])).toEqual(['Docker', 'k8s prod']);
  });
  it('matches every word across name, tags, folders and code', () => {
    const s = { file_name: 'backup.sh', description: '', tags: ['cron'], code: 'tar -czf out.tgz /data' } as Snippet;
    expect(matchesWords(s, searchWords('backup cron')), 'name+tag').toBe(true);
    expect(matchesWords(s, searchWords('czf ops'), ['Ops']), 'code+folder').toBe(true);
    expect(matchesWords(s, searchWords('backup missing'))).toBe(false);
  });
});
