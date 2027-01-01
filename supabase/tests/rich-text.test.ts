// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { cleanNoteRichText, cleanRichText, sanitizeHtml, sanitizeNoteHtml } from '../../src/lib/richText';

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

describe('full-editor notes', () => {
  it('keeps everything the full toolbar produces', () => {
    const html =
      '<h2 class="ql-align-center">h</h2><blockquote>q</blockquote><pre data-language="plain">code</pre>' +
      '<p class="ql-indent-1"><s>s</s> <sub>1</sub> <sup>2</sup> <span class="ql-size-large">big</span> ' +
      '<span style="color: rgb(230, 0, 0); background-color: rgb(255, 255, 0);">red</span></p>' +
      '<table><tbody><tr><td data-row="row-1">a</td></tr></tbody></table><img src="data:image/png;base64,AAAA">';
    expect(sanitizeNoteHtml(html)).toBe(html);
  });
  it('still removes anything that could run or restyle the page', () => {
    const out = sanitizeNoteHtml(
      '<p onclick="x()" class="fixed inset-0" style="position:fixed;color:red">a<script>alert(1)</script></p>' +
      '<img src="x" onerror="alert(1)"><a href="javascript:alert(1)">bad</a><iframe></iframe>'
    );
    expect(out).not.toMatch(/script|onerror|onclick|position|fixed|inset|javascript|<iframe/i);
    expect(out).toContain('color: red');
  });
  it('treats an image as content and splits blocks in the plain text', () => {
    expect(cleanNoteRichText('<p><img src="data:image/png;base64,AAAA"></p>').html).toContain('<img');
    expect(cleanNoteRichText('<h1>one</h1><blockquote>two</blockquote><table><tbody><tr><td>a</td><td>b</td></tr></tbody></table>').text).toBe('one\ntwo\na b');
    expect(cleanNoteRichText('<p><br></p>')).toEqual({ html: '', text: '' });
  });
});
