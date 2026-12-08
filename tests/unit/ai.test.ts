/**
 * Phase 5: AI tasks (requests, answers → changes, applying), the three providers
 * (with a fake fetch: no network), merging another editor's work, and the
 * project's suggestions queue, history, sharing and statistics.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyChanges, buildRequest, fromModelPath, getPath, needsTask, stripMarks, toProposal, type AiContext, type AiRequest } from '@shared/ai/tasks';
import { planMerge, resolveItem, type SideEntry } from '@shared/merge';
import { emptyEntry, newId, type EntryDoc } from '@shared/types';
import { BUILTIN_FIELDS, defaultSettings } from '../../src/main/db/defaults';
import { Project } from '../../src/main/db/Project';
import { AiError, complete, type ProviderConfig } from '../../src/main/ai/providers';
import { mockAnswer } from '../../src/main/ai/mock';
import { applyMerge, exportForSharing, openForMerge } from '../../src/main/share';

const fields = () => BUILTIN_FIELDS.map((b, i) => ({ id: b.key, builtin: true, visible: true, position: i, ...b }));
const ctx = (extra: Partial<AiContext> = {}): AiContext => ({ settings: defaultSettings({ title: 'T', author: '' }), fields: fields(), ...extra });
function entry(headword: string, fr = '', extra: Partial<EntryDoc> = {}): EntryDoc {
  const e = emptyEntry(['fr'], headword);
  e.senses[0].translations[0].text = fr;
  return { ...e, ...extra };
}

// ───────────────────────── tasks ─────────────────────────

describe('AI requests', () => {
  it('builds a strict schema and a prompt naming the languages and the entry', () => {
    const r = buildRequest('translate', entry('كتاب'), ctx());
    expect(r.system).toContain('Arabic');
    expect(r.system).toContain('French');
    expect(r.user).toContain('كتاب');
    const s = r.schema as { type: string; required: string[]; additionalProperties: boolean };
    expect(s.type).toBe('object');
    expect(s.required).toEqual(['senses']);
    expect(s.additionalProperties).toBe(false);
  });

  it('converts 1-based model paths to internal ones and rejects bad ones', () => {
    expect(fromModelPath('s1.tr:fr')).toBe('s0.tr:fr');
    expect(fromModelPath('s2.ex1:ar')).toBe('s1.ex0:ar');
    expect(fromModelPath('s3.def')).toBe('s2.def');
    expect(fromModelPath('field:pos')).toBe('field:pos');
    expect(fromModelPath('s0.def')).toBeNull();
    expect(fromModelPath('s1.ex0:ar')).toBeNull();
    expect(fromModelPath('senses[0]')).toBeNull();
  });

  it('strips Arabic marks and tatweel', () => {
    expect(stripMarks('كِتَابٌ')).toBe('كتاب');
    expect(stripMarks('كـتاب')).toBe('كتاب');
  });
});

describe('AI answers → changes', () => {
  it('translate fills empty translations only, adds new senses, ignores unknown languages', () => {
    const e = entry('عين', 'œil');
    const p = toProposal('translate', { senses: [
      { sense: 1, translations: [{ lang: 'fr', text: 'oeil' }, { lang: 'de', text: 'Auge' }] },
      { sense: 2, translations: [{ lang: 'FR', text: '  source  ' }] },
      { sense: 0, translations: [{ lang: 'fr', text: 'x' }] },
    ] }, e, ctx());
    expect(p.changes).toEqual([{ path: 's1.tr:fr', before: '', after: 'source' }]);
    const over = toProposal('translate', { senses: [{ sense: 1, translations: [{ lang: 'fr', text: 'oeil' }] }] }, e, ctx({ overwrite: true }));
    expect(over.changes).toEqual([{ path: 's0.tr:fr', before: 'œil', after: 'oeil' }]);
  });

  it('diacritize refuses answers that change the letters', () => {
    const e = entry('كتاب');
    const ok = toProposal('diacritize', { headword: 'كِتَاب', definitions: [], examples: [] }, e, ctx());
    expect(ok.changes).toEqual([{ path: 'headword', before: 'كتاب', after: 'كِتَاب' }]);
    const bad = toProposal('diacritize', { headword: 'كُتُب', definitions: [], examples: [] }, e, ctx());
    expect(bad.changes).toEqual([]);
    expect(bad.notes[0]).toMatch(/letters changed/);
  });

  it('review turns fixable issues into changes and the rest into notes', () => {
    const e = entry('باب', 'porte');
    const p = toProposal('review', { issues: [
      { path: 's1.tr:fr', problem: 'article', suggestion: 'la porte' },
      { path: 's1.def', problem: 'definition missing', suggestion: '' },
      { path: 'nonsense', problem: 'general remark', suggestion: 'x' },
    ] }, e, ctx());
    expect(p.changes).toEqual([{ path: 's0.tr:fr', before: 'porte', after: 'la porte', note: 'article' }]);
    expect(p.notes).toEqual(['s1.def: definition missing', 'general remark']);
  });

  it('examples, synonyms, morphology and pronunciation', () => {
    const e = entry('كتاب', 'livre', { relations: [{ id: newId(), type: 'synonym', toEntryId: null, toText: 'سِفْر' }] });
    e.senses[0].examples.push({ id: newId(), texts: { ar: 'قرأت الكتاب' } });
    const ex = toProposal('examples', { examples: [
      { sense: 1, texts: [{ lang: 'ar', text: 'قَرَأْتُ الكِتَابَ' }] },
      { sense: 1, texts: [{ lang: 'ar', text: 'كتاب مفيد' }, { lang: 'fr', text: 'un livre utile' }] },
      { sense: 1, texts: [{ lang: 'fr', text: 'sans arabe' }] },
    ] }, e, ctx());
    expect(ex.changes).toHaveLength(1);
    expect(JSON.parse(ex.changes[0].after)).toEqual({ ar: 'كتاب مفيد', fr: 'un livre utile' });

    const syn = toProposal('synonyms', { synonyms: ['سفر', 'مؤلَّف', 'مؤلف', 'كتاب'], antonyms: [] }, e, ctx());
    expect(syn.changes).toEqual([{ path: 'rel+:synonym', before: '', after: 'مؤلَّف' }]);

    const mor = toProposal('morphology', { root: 'ك-ت-ب', pattern: 'فِعَال', pos: 'banana' }, e, ctx());
    expect(mor.changes.map((c) => [c.path, c.after])).toEqual([['root', 'ك ت ب'], ['field:pattern', 'فِعَال']]);
    expect(mor.notes).toEqual(['pos: banana']);

    const ipa = toProposal('pronunciation', { ipa: '/kitaːb/' }, e, ctx());
    expect(ipa.changes).toEqual([{ path: 'field:ipa', before: '', after: 'kitaːb' }]);
  });

  it('applies accepted changes and flags the entry', () => {
    const e = entry('كتاب');
    const out = applyChanges(e, [
      { path: 's0.tr:fr', before: '', after: 'livre' },
      { path: 's1.def', before: '', after: 'معنى ثان' },
      { path: 's0.ex+', before: '', after: JSON.stringify({ ar: 'مثال', fr: 'exemple' }) },
      { path: 'rel+:antonym', before: '', after: 'ضد' },
      { path: 'field:ipa', before: '', after: 'kitaːb' },
      { path: 'headword', before: 'كتاب', after: '  ' },
    ], ctx().settings);
    expect(out.aiFlag).toBe(true);
    expect(e.aiFlag).toBe(false);
    expect(getPath(out, 's0.tr:fr')).toBe('livre');
    expect(out.senses).toHaveLength(2);
    expect(getPath(out, 's1.def')).toBe('معنى ثان');
    expect(getPath(out, 's0.ex0:fr')).toBe('exemple');
    expect(out.relations[0]).toMatchObject({ type: 'antonym', toText: 'ضد' });
    expect(out.fields.ipa).toBe('kitaːb');
    expect(out.headword).toBe('كتاب');
  });

  it('needsTask skips entries that are already complete', () => {
    expect(needsTask('translate', entry('باب', 'porte'), ctx())).toBe(false);
    expect(needsTask('translate', entry('باب'), ctx())).toBe(true);
    expect(needsTask('translate', entry('باب', 'porte'), ctx({ overwrite: true }))).toBe(true);
    expect(needsTask('diacritize', entry('باب'), ctx())).toBe(true);
    expect(needsTask('diacritize', entry('بَاب'), ctx())).toBe(false);
    expect(needsTask('pronunciation', entry('باب', '', { fields: { ipa: 'baːb' } }), ctx())).toBe(false);
  });

  it('the offline mock answers every task in a shape toProposal accepts', () => {
    const e = entry('قلم');
    for (const task of ['translate', 'definition', 'examples', 'synonyms', 'morphology', 'pronunciation', 'diacritize'] as const) {
      const p = toProposal(task, mockAnswer(task, e, ctx().settings), e, ctx());
      expect(p.changes.length, task).toBeGreaterThan(0);
    }
  });
});

// ───────────────────────── providers ─────────────────────────

interface Call { url: string; init: RequestInit; body: Record<string, unknown> }
function fakeFetch(respond: (c: Call) => { status?: number; json: unknown }): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    const call = { url, init, body };
    calls.push(call);
    const r = respond(call);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'content-type': 'application/json', 'request-id': 'req_test' } });
  }) as typeof fetch;
  return { fetch: f, calls };
}

const req: AiRequest = { task: 'pronunciation', system: 'sys', user: 'usr', schema: { type: 'object', properties: { ipa: { type: 'string' } }, required: ['ipa'], additionalProperties: false } };
const cfg = (over: Partial<ProviderConfig>): ProviderConfig => ({ provider: 'claude', model: 'claude-opus-5-5', key: 'k', effort: 'medium', ollamaUrl: 'http://localhost:11434', ...over });
const claudeMessage = (text: string, stop = 'end_turn', extra: Record<string, unknown> = {}) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stop, stop_sequence: null,
  content: text ? [{ type: 'text', text }] : [], usage: { input_tokens: 1, output_tokens: 1 }, ...extra,
});

describe('AI providers', () => {
  it('Claude: structured output, effort and refusal fallback on supported models', async () => {
    const f = fakeFetch(() => ({ json: claudeMessage('{"ipa":"kitaːb"}') }));
    expect(await complete(req, cfg({ fetch: f.fetch }))).toEqual({ ipa: 'kitaːb' });
    const { url, body, init } = f.calls[0];
    expect(url).toMatch(/\/v1\/messages/);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.output_config).toEqual({ effort: 'medium', format: { type: 'json_schema', schema: req.schema } });
    expect(body.fallbacks).toBe('default');
    expect(body.system).toBe('sys');
    expect(new Headers(init.headers).get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');

    const h = fakeFetch(() => ({ json: claudeMessage('{"ipa":"x"}') }));
    await complete(req, cfg({ model: 'claude-haiku-5-5', fetch: h.fetch }));
    expect(h.calls[0].body.fallbacks).toBeUndefined();
  });

  it('Claude: refusals, truncation and HTTP errors become typed AiErrors', async () => {
    const code = async (c: ProviderConfig) => complete(req, c).then(() => 'ok', (e: AiError) => e.code);
    expect(await code(cfg({ fetch: fakeFetch(() => ({ json: claudeMessage('', 'refusal') })).fetch }))).toBe('refused');
    expect(await code(cfg({ fetch: fakeFetch(() => ({ json: claudeMessage('{"ip', 'max_tokens') })).fetch }))).toBe('truncated');
    expect(await code(cfg({ fetch: fakeFetch(() => ({ json: claudeMessage('not json') })).fetch }))).toBe('badAnswer');
    const err = (status: number, type: string) => fakeFetch(() => ({ status, json: { type: 'error', error: { type, message: type } } })).fetch;
    expect(await code(cfg({ fetch: err(401, 'authentication_error') }))).toBe('auth');
    expect(await code(cfg({ fetch: err(404, 'not_found_error') }))).toBe('noModel');
    expect(await code(cfg({ fetch: err(400, 'invalid_request_error') }))).toBe('request');
    expect(await code(cfg({ key: null }))).toBe('noKey');
    expect(await code(cfg({ model: '' }))).toBe('noModel');
  });

  it('OpenAI: strict JSON schema and refusals', async () => {
    const f = fakeFetch(() => ({ json: { choices: [{ message: { content: '{"ipa":"a"}' }, finish_reason: 'stop' }] } }));
    expect(await complete(req, cfg({ provider: 'openai', model: 'gpt-x', fetch: f.fetch }))).toEqual({ ipa: 'a' });
    expect(f.calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(f.calls[0].body.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'pronunciation', strict: true, schema: req.schema } });
    expect(new Headers(f.calls[0].init.headers).get('authorization')).toBe('Bearer k');
    const r = fakeFetch(() => ({ json: { choices: [{ message: { refusal: 'no' } }] } }));
    await expect(complete(req, cfg({ provider: 'openai', model: 'gpt-x', fetch: r.fetch }))).rejects.toMatchObject({ code: 'refused' });
    const rate = fakeFetch(() => ({ status: 429, json: { error: { message: 'slow down' } } }));
    await expect(complete(req, cfg({ provider: 'openai', model: 'gpt-x', fetch: rate.fetch }))).rejects.toMatchObject({ code: 'rate' });
  });

  it('Ollama: local endpoint, schema as format, no key needed', async () => {
    const f = fakeFetch(() => ({ json: { message: { content: '```json\n{"ipa":"o"}\n```' } } }));
    expect(await complete(req, cfg({ provider: 'ollama', model: 'llama', key: null, ollamaUrl: 'http://h:1/', fetch: f.fetch }))).toEqual({ ipa: 'o' });
    expect(f.calls[0].url).toBe('http://h:1/api/chat');
    expect(f.calls[0].body).toMatchObject({ model: 'llama', stream: false, format: req.schema });
    const down = (async () => { throw new TypeError('ECONNREFUSED'); }) as typeof fetch;
    await expect(complete(req, cfg({ provider: 'ollama', model: 'llama', fetch: down }))).rejects.toMatchObject({ code: 'network' });
  });
});

// ───────────────────────── merge ─────────────────────────

describe('merge planning', () => {
  const base = '2026-01-01T00:00:00.000Z';
  const at = (d: EntryDoc, ts: string, extra: Partial<EntryDoc> = {}): EntryDoc => ({ ...structuredClone(d), ...extra, updatedAt: ts });
  const side = (...xs: [EntryDoc, boolean?][]) => new Map<string, SideEntry>(xs.map(([doc, deleted]) => [doc.id, { doc, deleted: !!deleted }]));

  it('classifies changes against the common base', () => {
    const a = entry('أ', 'a'); const b = entry('ب', 'b'); const c = entry('ج', 'c'); const d = entry('د', 'd'); const e = entry('ه', 'e');
    const old = '2025-12-01T00:00:00.000Z'; const later = '2026-02-01T00:00:00.000Z';
    const added = entry('و', 'w');
    const mine = side([at(a, old)], [at(b, later, { root: 'mine' })], [at(c, old)], [at(d, old)], [at(e, old), true]);
    const theirs = side(
      [at(a, later, { root: 'theirs' })],
      [at(b, later, { root: 'theirs' })],
      [at(c, later), true],
      [at(d, old)],
      [at(e, later)],
      [at(added, later)],
    );
    const plan = planMerge(mine, theirs, base);
    const kinds = Object.fromEntries(plan.items.map((i) => [i.headword, i.kind]));
    expect(kinds).toEqual({ أ: 'updated', ب: 'conflict', ج: 'deleted', ه: 'restored', و: 'added' });
    expect(plan.unchanged).toBe(1);
    expect(plan.items.find((i) => i.kind === 'conflict')!.resolution).toBe('mine');
  });

  it('matches by headword for unrelated projects and resolves each choice', () => {
    const mine = entry('كتاب', 'livre');
    const theirs = entry('كتاب', '', { root: 'ك ت ب' });
    const plan = planMerge(side([mine]), side([theirs]), null);
    expect(plan.related).toBe(false);
    const it0 = plan.items[0];
    expect(it0.kind).toBe('duplicate');
    expect(resolveItem({ ...it0, resolution: 'skip' })).toBeUndefined();
    expect(resolveItem({ ...it0, resolution: 'theirs' })!.id).toBe(mine.id);
    const both = resolveItem({ ...it0, resolution: 'both' })!;
    expect(both.root).toBe('ك ت ب');
    expect(getPath(both, 's0.tr:fr')).toBe('livre');
  });
});

// ───────────────────────── project: suggestions, history, sharing, stats ─────────────────────────

describe('project (phase 5)', () => {
  let dir: string;
  let p: Project;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lex-ai-'));
    p = Project.create(join(dir, 'main.lexproj'), { title: 'Main' });
  });
  afterEach(() => {
    p.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('queues suggestions, marks them stale when the entry changes, and drops resolved ones', () => {
    const e = p.saveEntry(entry('باب'));
    const prop = toProposal('translate', mockAnswer('translate', e, p.settings), e, ctx({ settings: p.settings }));
    const id = p.addSuggestion(e.id, prop, 'claude', 'claude-opus-5-5', e.updatedAt!);
    expect(p.pendingSuggestionCount()).toBe(1);
    expect(p.getSuggestion(id)).toMatchObject({ headword: 'باب', task: 'translate', stale: false });
    expect(p.getSuggestion(id)!.proposal.changes[0].after).toBe('fr:باب');
    p.saveEntry({ ...e, root: 'ب و ب', updatedAt: undefined });
    expect(p.getSuggestion(id)!.stale).toBe(true);
    p.setSuggestionState(id, 'accepted');
    expect(p.pendingSuggestionCount()).toBe(0);
    expect(p.listSuggestions()).toEqual([]);
  });

  it('keeps the version history and the recycle bin', () => {
    const e = p.saveEntry(entry('باب', 'porte'));
    p.saveEntry({ ...p.getEntry(e.id)!, root: 'ب و ب' });
    p.deleteEntry(e.id);
    const h = p.entryHistory(e.id);
    expect(h.map((v) => v.op)).toEqual(['delete', 'update', 'insert']);
    expect(h[1].doc!.root).toBe('ب و ب');
    expect(p.deletedEntries().map((d) => d.headword)).toEqual(['باب']);
  });

  it('counts statistics by status, domain, translation and AI flag', () => {
    const a = entry('باب', 'porte', { status: 'approved' });
    a.senses[0].fields = { domain: '["law","medicine"]' };
    p.saveEntry(a);
    p.saveEntry(entry('بيت', '', { aiFlag: true }));
    p.saveEntry(entry('قلم', 'crayon', { status: 'review' }));
    const s = p.stats();
    expect(s.total).toBe(3);
    expect(s.byStatus).toEqual({ draft: 1, review: 1, approved: 1 });
    expect(s.translated.fr).toBe(2);
    expect(s.aiFlagged).toBe(1);
    expect(s.byDomain).toEqual(expect.arrayContaining([{ domain: 'law', count: 1 }, { domain: 'medicine', count: 1 }, { domain: '', count: 2 }]));
    expect(s.byChapter.map((c) => c.chapter)).toEqual(['ب', 'ق']);
    expect(s.activity.at(-1)!.count).toBe(3);
    expect(p.search({ text: '', status: 'ai' } as never).map((id) => p.getEntry(id)!.headword)).toEqual(['بيت']);
  });

  it('shares a copy, then merges the other editor\'s work back', () => {
    const kept = p.saveEntry(entry('باب', 'porte'));
    const edited = p.saveEntry(entry('بيت', 'maison'));
    const both = p.saveEntry(entry('قلم', 'crayon'));
    const shared = join(dir, 'shared.lexproj');
    exportForSharing(p, shared);

    const other = Project.open(shared);
    expect(other.syncFrom!.uid).toBe(p.uid);
    expect(other.uid).toBe(p.uid);
    // Make sure their edits are later than the moment of sharing.
    const later = new Date(Date.now() + 5).toISOString();
    while (new Date().toISOString() <= later) { /* wait a few ms */ }
    other.saveEntry({ ...other.getEntry(edited.id)!, root: 'ب ي ت' });
    other.saveEntry({ ...other.getEntry(both.id)!, root: 'theirs' });
    other.saveEntry(entry('كتاب', 'livre'));
    other.close();
    p.saveEntry({ ...p.getEntry(both.id)!, root: 'mine' });

    const plan = openForMerge(p, shared);
    expect(plan.related).toBe(true);
    const kinds = Object.fromEntries(plan.items.map((i) => [i.headword, i.kind]));
    expect(kinds).toEqual({ بيت: 'updated', قلم: 'conflict', كتاب: 'added' });
    const items = plan.items.map((i) => (i.kind === 'conflict' ? { ...i, resolution: 'theirs' as const } : i));
    const changes = applyMerge(p, items);
    expect(changes).toHaveLength(3);
    expect(p.getEntry(edited.id)!.root).toBe('ب ي ت');
    expect(p.getEntry(both.id)!.root).toBe('theirs');
    expect(p.getEntry(kept.id)!.senses[0].translations[0].text).toBe('porte');
    expect(p.listEntries().map((e) => e.headword).sort()).toEqual(['باب', 'بيت', 'قلم', 'كتاب'].sort());
  });
});
