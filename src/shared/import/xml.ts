/**
 * Minimal XML reader for Office Open XML parts (xlsx / docx).
 * OOXML is machine-written, namespace-prefixed and has no DTDs, so a small
 * tokenizer that builds an element tree is enough and keeps the importers
 * free of third-party dependencies.
 */

export interface XEl {
  name: string;
  attrs: Record<string, string>;
  children: XNode[];
}
export type XNode = XEl | string;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode the five XML entities and numeric character references. */
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTR = /([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Parse an XML document into a tree; returns the root element. */
export function parseXml(xml: string): XEl {
  const root: XEl = { name: '#document', attrs: {}, children: [] };
  const stack: XEl[] = [root];
  TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.children.push(m[1]); continue; }
    if (m[6] !== undefined) {
      if (stack.length > 1) top.children.push(decodeEntities(m[6]));
      continue;
    }
    const name = m[3];
    if (!name) continue; // comment, PI, doctype
    if (m[2]) {
      // closing tag: pop to the matching element (tolerates stray tags)
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === name) { stack.length = i; break; }
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    if (m[4]) {
      ATTR.lastIndex = 0;
      let a: RegExpExecArray | null;
      while ((a = ATTR.exec(m[4]))) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
    }
    const el: XEl = { name, attrs, children: [] };
    top.children.push(el);
    if (!m[5]) stack.push(el);
  }
  const first = root.children.find((c): c is XEl => typeof c !== 'string');
  return first ?? root;
}

/** Local name without namespace prefix. */
export const local = (name: string) => name.slice(name.indexOf(':') + 1);

export const elements = (el: XEl): XEl[] => el.children.filter((c): c is XEl => typeof c !== 'string');

/** Direct children with the given local name. */
export const kids = (el: XEl, name: string): XEl[] => elements(el).filter((c) => local(c.name) === name);

export const kid = (el: XEl, name: string): XEl | undefined => elements(el).find((c) => local(c.name) === name);

/** All descendants with the given local name, in document order. */
export function descendants(el: XEl, name: string, out: XEl[] = []): XEl[] {
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (local(c.name) === name) out.push(c);
    descendants(c, name, out);
  }
  return out;
}

/** Concatenated text of an element. */
export function textOf(el: XEl): string {
  let s = '';
  for (const c of el.children) s += typeof c === 'string' ? c : textOf(c);
  return s;
}

/** Attribute by local name (ignores the prefix, e.g. w:val → val). */
export function attr(el: XEl, name: string): string | undefined {
  if (name in el.attrs) return el.attrs[name];
  for (const [k, v] of Object.entries(el.attrs)) if (local(k) === name) return v;
  return undefined;
}
