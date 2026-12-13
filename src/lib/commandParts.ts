// Splits a shell command into parts, so single values (IP, user, password…) can be swapped
// without hand-editing. Runs entirely in the browser: commands often contain passwords.
//
// Invariant: joining every segment's `text` gives back the original command exactly.

export interface Segment {
  text: string;
  /** What the part is ("IP", "Password"…). Absent: quotes, spaces and flag prefixes, which aren't editable. */
  label?: string;
  /** The quote the part sits inside, which decides how a replacement is escaped. */
  quote?: "'" | '"';
}

/** Replacements, keyed by `editKey`, so a repeated value (the same IP twice) changes everywhere. */
export type Edits = Record<string, string>;

export const editKey = (s: Segment) => `${s.label}\u0000${s.text}`;

/** Labels for the command name and switches; every other label is a value. */
export const isValue = (s: Segment) => !!s.label && s.label !== 'Command' && s.label !== 'Option';

const WORD = /(\s+)|((?:'[^']*'|"(?:\\.|[^"\\])*"|\\[\s\S]|[^\s'"\\])+|['"\\])/g;
const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g;
// /v:value, --name=value, -name=value, NAME=value
const PREFIX = /^(\/[\w-]+:|--?[\w-]+[=:]|[A-Za-z_]\w*=)([\s\S]+)$/;
const FLAG = /^(--?[A-Za-z?][\w-]*|\/[A-Za-z?][\w-]*|\+[\w-]+|-)$/;
const URL_PARTS = /^([a-z][\w+.-]*:\/\/)(?:([^/@:]+)(?::([^/@]*))?@)?([^/:?#]+)(?::(\d+))?([\s\S]*)$/i;
// [domain/]user[:password]@host[:rest], as used by ssh, scp and impacket
const LOGIN = /^(?:([\w.-]+)\/)?([\w.$-]+)(?::([\s\S]*))?@([\w.-]+)(?::([\s\S]*))?$/;

const isIp = (text: string) => text.match(IPV4)?.[0] === text;

function labelFor(flag: string, value: string): string | undefined {
  const name = flag.replace(/^[-/+]+|[=:]+$/g, '');
  const digits = /^[\d,-]+$/.test(value);
  if (/^[./~]/.test(value)) return 'Path';
  if (name === 'v' && flag.startsWith('/')) return 'Host';
  if (name === 'p' || name === 'P') return digits ? 'Port' : 'Password';
  if (/^(pass|password|passwd|pwd)$/i.test(name)) return 'Password';
  if (/^(u|U|user|username)$/.test(name) || /_USER$|^USER/.test(name)) return 'Username';
  if (/PASS|PWD|SECRET|TOKEN/.test(name)) return 'Password';
  if (name === 'd' || /^domain$/i.test(name)) return 'Domain';
  if (name === 'H' && /^[a-f\d:]{32,}$/i.test(value)) return 'Hash';
  if (/^(h|host|hostname|server|target|computername|rhosts?|lhost|dc-ip|ip)$/i.test(name)) return 'Host';
  if (/^(port|rport|lport)$/i.test(name)) return 'Port';
  return undefined;
}

// A value with no more specific meaning: pull out any IP addresses (and their ports) inside it.
function splitIps(text: string, label: string, quote: Segment['quote']): Segment[] {
  if (label === 'Password') return [{ text, label, quote }];
  const out: Segment[] = [];
  // Leftovers that are only punctuation stay fixed.
  const rest = (piece: string) => {
    if (piece) out.push(/[A-Za-z\d]/.test(piece) ? { text: piece, label, quote } : { text: piece });
  };
  let last = 0;
  for (const match of text.matchAll(IPV4)) {
    rest(text.slice(last, match.index));
    out.push({ text: match[0], label: 'IP', quote });
    last = match.index! + match[0].length;
    const port = /^:(\d{1,5})(?!\d)/.exec(text.slice(last));
    if (port) {
      out.push({ text: ':' }, { text: port[1], label: 'Port', quote });
      last += port[0].length;
    }
  }
  rest(text.slice(last));
  return out;
}

function splitValue(value: string, label: string | undefined, quote: Segment['quote']): Segment[] {
  const out: Segment[] = [];
  const add = (text: string | undefined, partLabel: string) => {
    if (text) out.push({ text, label: partLabel, quote });
  };
  const fixed = (text: string) => out.push({ text });
  const host = (text: string) => add(text, isIp(text) ? 'IP' : 'Host');

  const url = URL_PARTS.exec(value);
  if (url) {
    const [, scheme, user, password, hostname, port, path] = url;
    fixed(scheme);
    if (user) {
      add(user, 'Username');
      if (password !== undefined) {
        fixed(':');
        add(password, 'Password');
      }
      fixed('@');
    }
    host(hostname);
    if (port) {
      fixed(':');
      add(port, 'Port');
    }
    if (path) out.push(...splitIps(path, 'Path', quote));
    return out;
  }

  const login = !label && LOGIN.exec(value);
  if (login) {
    const [, domain, user, password, hostname, tail] = login;
    if (domain) {
      add(domain, 'Domain');
      fixed('/');
    }
    add(user, 'Username');
    if (password !== undefined) {
      fixed(':');
      add(password, 'Password');
    }
    fixed('@');
    host(hostname);
    if (tail !== undefined) {
      fixed(':');
      out.push(...splitIps(tail, /^\d+$/.test(tail) ? 'Port' : 'Path', quote));
    }
    return out;
  }

  return splitIps(value, label ?? 'Value', quote);
}

export function parseCommand(command: string): Segment[] {
  const out: Segment[] = [];
  let atStart = true; // next word is a program name
  let flag = ''; // switch waiting for a space-separated value

  for (const [, space, word] of command.matchAll(WORD)) {
    if (space) {
      out.push({ text: space });
      continue;
    }
    if (/^([|&;<>]+|\d?>+&?\d?|\\)$/.test(word)) {
      out.push({ text: word });
      if (/[|&;]/.test(word)) atStart = true;
      flag = '';
      continue;
    }

    const prefixed = PREFIX.exec(word);
    if (atStart && !prefixed) {
      out.push({ text: word, label: word === 'sudo' ? 'Option' : 'Command' });
      atStart = word === 'sudo';
      continue;
    }
    if (!prefixed && FLAG.test(word)) {
      out.push({ text: word, label: 'Option' });
      flag = word;
      continue;
    }

    let value = word;
    if (prefixed) {
      out.push({ text: prefixed[1] });
      value = prefixed[2];
    }
    const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
    const quote = quoted?.[1] as Segment['quote'];
    const inner = quoted ? quoted[2] : value;
    if (quote) out.push({ text: quote });
    if (inner) out.push(...splitValue(inner, labelFor(prefixed ? prefixed[1] : flag, inner), quote));
    if (quote) out.push({ text: quote });
    flag = '';
  }
  return out;
}

// Keeps a typed value from breaking the command: quotes or escapes characters the shell would act on.
function escapeValue(value: string, segment: Segment): string {
  if (!isValue(segment)) return value;
  if (segment.quote === "'") return value.replace(/'/g, `'\\''`);
  if (segment.quote === '"') return value.replace(/(?<!\\)"/g, '\\"');
  if (/^(['"])[\s\S]*\1$/.test(value)) return value; // already quoted by the user
  const unsafe = segment.label === 'Password' ? /[\s;&|<>()'"`$!*?#\\{}[\]~]/ : /[\s;&|<>()'"`]/;
  return unsafe.test(value) ? `'${value.replace(/'/g, `'\\''`)}'` : value;
}

/** The text a segment shows once edits are applied. An empty edit means "keep the original". */
export function segmentText(segment: Segment, edits: Edits): string {
  const value = segment.label ? edits[editKey(segment)] : undefined;
  return value ? escapeValue(value, segment) : segment.text;
}

export const buildCommand = (segments: Segment[], edits: Edits) => segments.map((s) => segmentText(s, edits)).join('');
