/** Sample entries for template thumbnails when the project has few entries of its own. */
import { emptyEntry, newId, type EntryDoc } from '../types';

const SAMPLE: [string, string, string, string, string][] = [
  // headword, root, pos, French, English
  ['بَاب', 'ب و ب', 'n', 'porte; chapitre', 'door; chapter'],
  ['بَحْر', 'ب ح ر', 'n', 'mer', 'sea'],
  ['بَدَأَ', 'ب د أ', 'v', 'commencer', 'to begin'],
  ['بَرِيد', 'ب ر د', 'n', 'poste, courrier', 'mail, post'],
  ['بُسْتَان', 'ب س ت ن', 'n', 'jardin, verger', 'garden, orchard'],
  ['بَصَر', 'ب ص ر', 'n', 'vue, regard', 'sight, vision'],
  ['بَطِيء', 'ب ط أ', 'adj', 'lent', 'slow'],
  ['بَعِيد', 'ب ع د', 'adj', 'lointain', 'far, distant'],
  ['بَلَد', 'ب ل د', 'n', 'pays, ville', 'country, town'],
  ['بِنَاء', 'ب ن ي', 'n', 'construction, édifice', 'building, construction'],
  ['بَيْت', 'ب ي ت', 'n', 'maison; vers', 'house; verse'],
  ['بَيَّنَ', 'ب ي ن', 'v', 'expliquer, montrer', 'to explain, to show'],
];

const EXAMPLES: Record<string, [string, string, string]> = {
  'بَاب': ['أَغْلِقِ البَابَ مِنْ فَضْلِكَ', 'Ferme la porte, s’il te plaît.', 'Close the door, please.'],
  'بَحْر': ['سَبَحْنَا فِي البَحْرِ', 'Nous avons nagé dans la mer.', 'We swam in the sea.'],
  'بَيْت': ['هٰذَا بَيْتٌ كَبِيرٌ', 'C’est une grande maison.', 'This is a big house.'],
};

export function sampleEntries(targets: string[]): EntryDoc[] {
  return SAMPLE.map(([hw, root, pos, fr, en]) => {
    const e = emptyEntry(targets, hw);
    e.root = root;
    e.fields = { pos };
    e.chapter = 'ب';
    e.senses[0].translations = [
      ...(targets.includes('fr') ? [{ id: newId(), lang: 'fr', text: fr }] : []),
      ...(targets.includes('en') ? [{ id: newId(), lang: 'en', text: en }] : []),
    ];
    const ex = EXAMPLES[hw];
    if (ex) e.senses[0].examples = [{ id: newId(), texts: { ar: ex[0], fr: ex[1], en: ex[2] } }];
    if (hw === 'بَيْت') e.footnotes = [{ id: newId(), text: 'البيت في الشعر: سطر من شطرين.' }];
    return e;
  });
}
