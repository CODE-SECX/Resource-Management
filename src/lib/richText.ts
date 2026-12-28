// Sanitizing for My English rich text. Applied both when saving and when displaying.
import DOMPurify from 'dompurify';

const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ol', 'ul', 'li', 'a'];
// data-list is how Quill marks bullet items in its own markup.
const ALLOWED_ATTR = ['href', 'data-list', 'target', 'rel'];

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

/** The plain-text copy of some rich text, one line per block. */
export function htmlToText(html: string): string {
  const spaced = html.replace(/<\/(p|li|ol|ul)>|<br\s*\/?>/gi, '$&\n');
  const text = new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '';
  return text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

export function sanitizeHtml(html: string): string {
  hook();
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, ALLOW_DATA_ATTR: false, ADD_ATTR: ['data-list'] });
}

/** What gets stored: clean HTML and its plain text. An "empty" editor value is stored as ''. */
export function cleanRichText(html: string): { html: string; text: string } {
  const clean = sanitizeHtml(html);
  const text = htmlToText(clean);
  return text ? { html: clean, text } : { html: '', text: '' };
}
