/**
 * Template files (.lextemplate): a user template saved outside the project,
 * to share a page design or a cover between dictionaries and people.
 */
import type { UserTemplate } from '../types';

export const TEMPLATE_EXT = 'lextemplate';

export interface TemplateFile {
  format: 'lexicon-studio-template';
  version: 1;
  kind: 'interior' | 'cover';
  name: string;
  data: Record<string, unknown>;
}

export function templateToFile(t: UserTemplate): string {
  const f: TemplateFile = { format: 'lexicon-studio-template', version: 1, kind: t.kind, name: t.name, data: t.data as Record<string, unknown> };
  return JSON.stringify(f, null, 2);
}

/** Parse and check a template file; throws with a short reason when it is not one. */
export function parseTemplateFile(text: string): Omit<UserTemplate, 'id'> {
  let f: Partial<TemplateFile>;
  try { f = JSON.parse(text.replace(/^\uFEFF/, '')) as Partial<TemplateFile>; } catch { throw new Error('not-json'); }
  if (f?.format !== 'lexicon-studio-template') throw new Error('not-template');
  if (f.version !== 1) throw new Error('version');
  if (f.kind !== 'interior' && f.kind !== 'cover') throw new Error('kind');
  if (!f.data || typeof f.data !== 'object' || Array.isArray(f.data)) throw new Error('data');
  // Only plain JSON values survive (no prototype tricks): re-serialise.
  const data = JSON.parse(JSON.stringify(f.data)) as Record<string, unknown>;
  delete (data as Record<string, unknown>).__proto__;
  return { kind: f.kind, name: String(f.name ?? '').slice(0, 80) || 'Template', data };
}
