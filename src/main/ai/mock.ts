/**
 * Offline stand-in for a model, used by the end-to-end tests (enabled by setting
 * globalThis.__lexAiMock in the main process). Answers are deterministic and
 * shaped exactly like a real model's.
 */
import { sourceLanguage, targetLanguages, type EntryDoc, type ProjectSettings } from '@shared/types';
import type { AiTask } from '@shared/ai/tasks';

const VOWELS = ['َ', 'ِ', 'ُ'];
const vocalise = (s: string) => [...s.replace(/[ً-ْ]/g, '')].map((c, i) => (/[ء-ي]/.test(c) ? c + VOWELS[i % 3] : c)).join('');

export function mockAnswer(task: AiTask, doc: EntryDoc, settings: ProjectSettings, langs?: string[]): unknown {
  const src = sourceLanguage(settings);
  const tgt = langs?.length ? langs : targetLanguages(settings);
  const n = Math.max(1, doc.senses.length);
  const senses = Array.from({ length: n }, (_, i) => i + 1);
  switch (task) {
    case 'translate': return { senses: senses.map((s) => ({ sense: s, translations: tgt.map((l) => ({ lang: l, text: `${l}:${doc.headword}${s > 1 ? s : ''}` })) })) };
    case 'definition': return { senses: senses.map((s) => ({ sense: s, definition: `تعريف ${doc.headword}` })) };
    case 'examples': return { examples: [{ sense: 1, texts: [{ lang: src, text: `مثال على ${doc.headword}` }, ...tgt.map((l) => ({ lang: l, text: `${l} example` }))] }] };
    case 'synonyms': return { synonyms: [`مرادف ${doc.headword}`], antonyms: [] };
    case 'morphology': return { root: 'ك ت ب', pattern: 'فِعَال', pos: 'noun' };
    case 'pronunciation': return { ipa: 'kitaːb' };
    case 'diacritize': return { headword: vocalise(doc.headword), definitions: [], examples: [] };
    case 'review': return { issues: doc.senses[0]?.translations[0]?.text ? [{ path: `s1.tr:${doc.senses[0].translations[0].lang}`, problem: 'mock review', suggestion: `${doc.senses[0].translations[0].text} (revu)` }] : [] };
  }
}
