/**
 * Running AI tasks: one entry at a time from the editor (the answer goes straight
 * back to the UI for review), or in a batch over many entries (answers are stored
 * as pending suggestions in the project and reviewed later in the review queue).
 */
import { buildRequest, toProposal, applyChanges, needsTask, stripMarks, type AiContext, type AiTask, type Change, type Proposal } from '@shared/ai/tasks';
import type { AiBatchProgress, AiFailure, AiRunOptions } from '@shared/ai/settings';
import type { EntryDoc } from '@shared/types';
import type { EntryChange } from '@shared/import/mapping';
import type { Project } from '../db/Project';
import { getAiSettings, getKey } from './config';
import { AiError, complete, listModels, type ProviderConfig } from './providers';
import { mockAnswer } from './mock';

const mockOn = () => Boolean((globalThis as { __lexAiMock?: boolean }).__lexAiMock);

function providerConfig(signal?: AbortSignal): ProviderConfig {
  const s = getAiSettings();
  return { provider: s.provider, model: s.models[s.provider], key: getKey(s.provider), effort: s.effort, ollamaUrl: s.ollamaUrl, signal };
}

const failure = (e: unknown): AiFailure => (e instanceof AiError ? { error: e.message, code: e.code } : { error: e instanceof Error ? e.message : String(e), code: 'api' });

async function ask(p: Project, task: AiTask, doc: EntryDoc, opts: AiRunOptions, signal?: AbortSignal): Promise<{ proposal: Proposal; provider: string; model: string }> {
  const ctx: AiContext = { settings: p.settings, fields: p.listFields(), langs: opts.langs, overwrite: opts.overwrite };
  if (mockOn()) {
    await new Promise((r) => setTimeout(r, 30));
    return { proposal: toProposal(task, mockAnswer(task, doc, p.settings, opts.langs), doc, ctx), provider: 'mock', model: 'mock' };
  }
  const cfg = providerConfig(signal);
  const answer = await complete(buildRequest(task, doc, ctx), cfg);
  return { proposal: toProposal(task, answer, doc, ctx), provider: cfg.provider, model: cfg.model };
}

/** One task on one entry (the editor's current, possibly unsaved, version). */
export async function runOne(p: Project, task: AiTask, doc: EntryDoc, opts: AiRunOptions): Promise<Proposal | AiFailure> {
  try {
    return (await ask(p, task, doc, opts)).proposal;
  } catch (e) {
    return failure(e);
  }
}

export async function testConnection(): Promise<{ ok: true; models: string[] } | AiFailure> {
  if (mockOn()) return { ok: true, models: ['mock'] };
  try {
    return { ok: true, models: await listModels(providerConfig()) };
  } catch (e) {
    return failure(e);
  }
}

// ───────────────────────── batch ─────────────────────────

let running: AbortController | null = null;
const CONCURRENCY = 3;

export function cancelBatch(): void { running?.abort(); }

/** Run a task over many entries; progress is reported after each entry. Stops early on errors that would repeat (key, quota). */
export async function runBatch(p: Project, task: AiTask, allIds: string[], opts: AiRunOptions, report: (pr: AiBatchProgress) => void): Promise<AiBatchProgress> {
  const ctx: AiContext = { settings: p.settings, fields: p.listFields(), langs: opts.langs, overwrite: opts.overwrite };
  const ids = allIds.filter((id) => { const d = p.getEntry(id); return d && needsTask(task, d, ctx); });
  running?.abort();
  const ctrl = new AbortController();
  running = ctrl;
  const pr: AiBatchProgress = { done: 0, total: ids.length, skipped: allIds.length - ids.length, suggestions: 0, errors: 0, finished: false };
  let next = 0;
  const fatal = new Set(['noKey', 'noModel', 'auth', 'cancelled']);

  const worker = async () => {
    while (!ctrl.signal.aborted && next < ids.length) {
      const id = ids[next++];
      const doc = p.getEntry(id);
      if (doc) {
        try {
          const r = await ask(p, task, doc, opts, ctrl.signal);
          if (ctrl.signal.aborted) break;
          if (r.proposal.changes.length || r.proposal.notes.length) {
            p.addSuggestion(id, r.proposal, r.provider, r.model, p.getEntry(id)?.updatedAt ?? '');
            pr.suggestions++;
          }
        } catch (e) {
          const f = failure(e);
          pr.errors++;
          pr.lastError = `${doc.headword}: ${f.error}`;
          if (fatal.has(f.code) || (f.code === 'rate' && pr.errors > 3)) ctrl.abort();
        }
      }
      pr.done++;
      report({ ...pr });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker));
  if (running === ctrl) running = null;
  pr.finished = true;
  pr.cancelled = ctrl.signal.aborted && pr.done < pr.total;
  report({ ...pr });
  return pr;
}

// ───────────────────────── review queue ─────────────────────────

/** Link new synonym/antonym relations to an existing entry with the same headword. */
export function linkRelations(p: Project, doc: EntryDoc): EntryDoc {
  for (const r of doc.relations) {
    if (r.toEntryId || !r.toText) continue;
    const hit = p.suggestTargets(r.toText, 5).find((t) => stripMarks(t.headword) === stripMarks(r.toText) && t.id !== doc.id);
    if (hit) r.toEntryId = hit.id;
  }
  return doc;
}

/**
 * Accept (with the changes the user kept, possibly edited) or reject (changes = null)
 * stored suggestions. Returns the entry changes, recorded by the UI as one undo step.
 */
export function resolveSuggestions(p: Project, items: { id: string; changes: Change[] | null }[]): EntryChange[] {
  return p.tx(() => {
    const out = new Map<string, EntryChange>();
    for (const it of items) {
      const s = p.getSuggestion(it.id);
      if (!s) continue;
      if (!it.changes || !it.changes.length) { p.setSuggestionState(it.id, 'rejected'); continue; }
      const before = p.getEntry(s.entryId);
      if (!before) continue;
      const next = linkRelations(p, applyChanges(before, it.changes, p.settings));
      const saved = p.saveEntry(next, 'ai');
      const edited = JSON.stringify(it.changes.map((c) => [c.path, c.after])) !== JSON.stringify(s.proposal.changes.map((c) => [c.path, c.after]));
      p.setSuggestionState(it.id, edited ? 'edited' : 'accepted');
      const prev = out.get(s.entryId);
      out.set(s.entryId, { entryId: s.entryId, before: prev?.before ?? before, after: saved });
    }
    return [...out.values()];
  });
}
