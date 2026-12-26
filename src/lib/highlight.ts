// Turns code into coloured HTML for display. highlight.js only reads the text and escapes it:
// it has no way to run code, and nothing here evaluates what is stored.
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import graphql from 'highlight.js/lib/languages/graphql';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import lua from 'highlight.js/lib/languages/lua';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import nginx from 'highlight.js/lib/languages/nginx';
import perl from 'highlight.js/lib/languages/perl';
import php from 'highlight.js/lib/languages/php';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { AUTO } from './languages';

const GRAMMARS = {
  bash, c, cpp, csharp, css, diff, dockerfile, go, graphql, ini, java, javascript, json, kotlin, lua,
  makefile, markdown, nginx, perl, php, powershell, python, ruby, rust, scss, sql, swift, typescript, xml, yaml,
};
for (const [name, grammar] of Object.entries(GRAMMARS)) hljs.registerLanguage(name, grammar);

// Our language id -> highlight.js grammar name, where they differ.
const GRAMMAR_FOR: Record<string, string> = { html: 'xml' };
const AUTO_SUBSET = Object.keys(GRAMMARS);
// Guessing the language is slower than highlighting a known one, so only do it for modest sizes.
const AUTO_LIMIT = 20_000;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

/** Safe HTML for `code`: every character of the source is escaped, tags are only the colour spans. */
export function highlightCode(code: string, language: string): string {
  try {
    if (language === AUTO) {
      return code.length <= AUTO_LIMIT ? hljs.highlightAuto(code, AUTO_SUBSET).value : escapeHtml(code);
    }
    const grammar = GRAMMAR_FOR[language] ?? language;
    if (hljs.getLanguage(grammar)) return hljs.highlight(code, { language: grammar, ignoreIllegals: true }).value;
  } catch {
    // Fall through to plain text if the highlighter chokes on odd input.
  }
  return escapeHtml(code);
}
