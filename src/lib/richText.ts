// Sanitizing for stored rich text. Applied both when saving and when displaying.
// The default set suits My English's basic editor; the Note variants suit the full editor (Finance notes).
import DOMPurify from 'dompurify';

const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ol', 'ul', 'li', 'a'];
// data-list is how Quill marks bullet items in its own markup.
const ALLOWED_ATTR = ['href', 'data-list', 'target', 'rel'];

const NOTE_TAGS = [
  ...ALLOWED_TAGS,
  'h1', 'h2', 'h3', 's', 'blockquote', 'pre', 'code', 'div', 'span', 'sub', 'sup', 'img',
  'table', 'colgroup', 'col', 'tbody', 'thead', 'tr', 'th', 'td',
];
const NOTE_ATTR = [...ALLOWED_ATTR, 'class', 'style', 'src', 'alt', 'width', 'height', 'data-row', 'data-language', 'colspan', 'rowspan'];

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    // Only the editor's own classes and text colours, so pasted markup cannot restyle the app.
    const classes = node.getAttribute('class');
    if (classes !== null) {
      node.setAttribute('class', classes.split(/\s+/).filter((c) => c.startsWith('ql-')).join(' '));
    }
    if (node.hasAttribute('style')) {
      const { color, backgroundColor } = (node as HTMLElement).style;
      const kept = [color && `color: ${color};`, backgroundColor && `background-color: ${backgroundColor};`].filter(Boolean);
      if (kept.length) node.setAttribute('style', kept.join(' '));
      else node.removeAttribute('style');
    }
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

/** The plain-text copy of some rich text, one line per block. */
export function htmlToText(html: string): string {
  const spaced = html.replace(/<\/(p|li|ol|ul|h[1-6]|blockquote|pre|div|tr)>|<br\s*\/?>/gi, '$&\n').replace(/<\/t[dh]>/gi, '$& ');
  const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '';
  return text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

export function sanitizeHtml(html: string): string {
  hook();
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ADD_ATTR: ['data-list'] });
}

export function sanitizeNoteHtml(html: string): string {
  hook();
  return DOMPurify.sanitize(html, { ALLOWED_TAGS: NOTE_TAGS, ALLOWED_ATTR: NOTE_ATTR, ALLOW_DATA_ATTR: false });
}

/** What gets stored: clean HTML and its plain text. An "empty" editor value is stored as ''. */
export function cleanRichText(html: string): { html: string; text: string } {
  const clean = sanitizeHtml(html);
  const text = htmlToText(clean);
  return text ? { html: clean, text } : { html: '', text: '' };
}

/** Like cleanRichText for the full editor, where an image or an empty table is content too. */
export function cleanNoteRichText(html: string): { html: string; text: string } {
  const clean = sanitizeNoteHtml(html);
  const text = htmlToText(clean);
  return text || /<(img|table)\b/i.test(clean) ? { html: clean, text } : { html: '', text: '' };
}
