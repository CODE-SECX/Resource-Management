// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanRichText, sanitizeHtml } from '../../src/lib/richText';

describe('rich text', () => {
  it('keeps the supported formatting', () => {
    const html = '<p><strong>b</strong> <em>i</em> <u>u</u></p><ul><li>one</li></ul><ol><li>two</li></ol>';
    expect(sanitizeHtml(html)).toBe(html);
  });
  it('removes anything that could run or restyle the page', () => {
    const out = sanitizeHtml(
      '<p onclick="x()" style="position:fixed">a<script>alert(1)</script><img src=x onerror=alert(1)></p><a href="javascript:alert(1)">bad</a><iframe></iframe>'
    );
    expect(out).not.toMatch(/script|onerror|onclick|style|javascript|<img|<iframe/i);
  });
  it('makes links open safely', () => {
    expect(sanitizeHtml('<a href="https://example.com">x</a>')).toContain('rel="noopener noreferrer"');
  });
  it('keeps a plain-text copy, and stores an empty editor as nothing', () => {
    expect(cleanRichText('<p>one&nbsp;two</p><ul><li>three</li><li>four</li></ul>').text).toBe('one two\nthree\nfour');
    expect(cleanRichText('<p><br></p>')).toEqual({ html: '', text: '' });
  });
});
