import type { Strings } from './ar';
import { CONTENT_STRINGS } from '@shared/i18n/content';

const en: Strings = {
  app: { name: 'Lexicon Studio', tagline: 'Write, typeset and publish bilingual and trilingual dictionaries' },
  menu: {
    file: 'File', edit: 'Edit', entry: 'Entry', view: 'View', tools: 'Tools', help: 'Help',
    newProject: 'New Project…', openProject: 'Open Project…', closeProject: 'Close Project', projectSettings: 'Project Settings…',
    newEntry: 'New Entry', deleteEntry: 'Delete Entry', undo: 'Undo', redo: 'Redo', find: 'Find',
    quality: 'Quality Report', stats: 'Statistics', shortcuts: 'Keyboard Shortcuts…',
    keyboard: 'Arabic Virtual Keyboard', theme: 'Dark Mode', language: 'Interface Language', preview: 'Live Preview',
    about: 'About Lexicon Studio', nextEntry: 'Next Entry', prevEntry: 'Previous Entry', addSense: 'Add Sense',
  },
  toolbar: {
    search: 'Search… (ignores vowel marks, hamza and accents)', scope: { all: 'All', headword: 'Headwords', translation: 'Translations', root: 'Root' },
    allStatuses: 'All statuses', sort: { alphabetical: 'Alphabetical order', root: 'Root order' },
  },
  status: { draft: 'Draft', review: 'In review', approved: 'Approved' },
  list: { empty: 'No entries yet. Add the first one.', noMatch: 'No matches.', ai: 'Has an unreviewed AI suggestion' },
  editor: {
    noSelection: 'Pick an entry from the list or create a new one.',
    headword: 'Headword', homonym: 'Homonym no.', root: 'Root', rootInvalid: 'Invalid root',
    sortAs: 'Sort as', sortAsHint: 'Leave empty to sort by the headword',
    details: 'Entry details', senses: 'Senses', sense: 'Sense {{n}}', definition: 'Short definition',
    translations: 'Translations', addTranslation: 'Another translation', examples: 'Examples', addExample: 'Add example',
    relations: 'Synonyms, antonyms and cross-references', addRelation: 'Add relation', relationTarget: 'Type a word…',
    relationBroken: 'Broken reference: entry does not exist', goTo: 'Go to entry',
    footnotes: 'Footnotes', addFootnote: 'Add footnote', footnote: 'Footnote {{n}}',
    addSense: 'Add sense', moveUp: 'Move up', moveDown: 'Move down', remove: 'Remove',
    confirmDelete: 'Delete the entry “{{w}}”? You can undo this.', newEntry: 'New entry', unsavedNew: 'Type the headword to save the entry.',
    statusLabel: 'Status', created: 'Created', updated: 'Updated',
  },
  relationTypes: CONTENT_STRINGS.en.relationTypes,
  preview: { title: 'Page preview', note: 'Preliminary preview — full page layout comes in phase 2', page: 'p.' },
  welcome: {
    title: 'Lexicon Studio', subtitle: 'Start a new dictionary or open an existing project',
    new: 'New project', open: 'Open project…', recent: 'Recent projects', none: 'No recent projects',
  },
  project: {
    newTitle: 'New dictionary project', title: 'Dictionary title', author: 'Author', source: 'Headword language',
    target1: 'First translation language', target2: 'Second translation language (optional)', none: '— none —', create: 'Create…', cancel: 'Cancel',
    errorSame: 'Languages must be different.',
  },
  settings: {
    title: 'Project settings', tabs: { general: 'General', languages: 'Languages', sorting: 'Sorting', fields: 'Fields' },
    save: 'Save', close: 'Close',
    sortMode: 'Sort type', ignoreArticle: 'Ignore the article “ال” when sorting',
    hamzaMode: 'Hamza sorting', hamza: { carrier: 'By its carrier (ؤ with و, ئ with ي)', alif: 'Every hamza with alif' },
    taMarbuta: 'Ta marbuta', ta: { ta: 'Sorted with ta', ha: 'Sorted with ha' },
    backwardAccents: 'Compare accents from the end of the word (French dictionary convention: cote, côte, coté, côté)',
    showRoot: 'Show the Root field',
    fieldsHelp: 'Enable the fields this dictionary needs, or add your own.',
    visible: 'Visible', level: { entry: 'Entry', sense: 'Per sense' },
    type: { text: 'Text', select: 'List', multiselect: 'Multi-list', number: 'Number', bool: 'Yes/No' },
    addField: 'Add custom field', fieldLabel: 'Field name', options: 'Options (comma-separated)', builtin: 'Built-in',
    resortNote: 'Changing the sort order re-sorts the whole dictionary.',
  },
  languages: { ar: 'Arabic', fr: 'French', en: 'English', es: 'Spanish', de: 'German', it: 'Italian', tr: 'Turkish', fa: 'Persian', ur: 'Urdu', ru: 'Russian', zh: 'Chinese' },
  options: CONTENT_STRINGS.en.options,
  quality: {
    title: 'Quality report', none: 'No problems found. 👍', count: '{{n}} warning(s)',
    kinds: { duplicate: 'Duplicate entry', 'broken-reference': 'Broken reference', 'missing-translation': 'Missing translation', 'empty-sense': 'Entry without senses', 'missing-root': 'Missing root' },
    refresh: 'Refresh',
  },
  stats: { title: 'Statistics', total: 'Total entries', progress: 'Progress (approved)', byChapter: 'Entries by letter', byStatus: 'By status' },
  shortcuts: {
    title: 'Keyboard shortcuts', press: 'Press the new shortcut…', reset: 'Restore defaults', change: 'Change', conflict: 'Used by: {{a}}',
  },
  statusbar: { saved: 'Auto-saved {{t}}', saving: 'Saving…', entries: '{{n}} entries', shown: 'Showing {{n}} of {{t}}', error: 'Save error: {{e}}' },
  keyboard: { title: 'Arabic keyboard', close: 'Close', marks: 'Vowel marks', hamza: 'Hamza', punct: 'Punctuation', letters: 'Letters' },
  common: { ok: 'OK', cancel: 'Cancel', yes: 'Yes', no: 'No', close: 'Close', delete: 'Delete' },
};
export default en;
