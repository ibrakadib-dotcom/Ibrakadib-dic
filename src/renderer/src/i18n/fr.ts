import type { Strings } from './ar';
import { CONTENT_STRINGS } from '@shared/i18n/content';

const fr: Strings = {
  app: { name: 'Lexicon Studio', tagline: 'Rédiger, mettre en page et publier des dictionnaires bilingues et trilingues' },
  menu: {
    file: 'Fichier', edit: 'Édition', entry: 'Entrée', view: 'Affichage', tools: 'Outils', help: 'Aide',
    newProject: 'Nouveau projet…', openProject: 'Ouvrir un projet…', closeProject: 'Fermer le projet', projectSettings: 'Paramètres du projet…',
    newEntry: 'Nouvelle entrée', deleteEntry: "Supprimer l'entrée", undo: 'Annuler', redo: 'Rétablir', find: 'Rechercher',
    quality: 'Rapport de contrôle qualité', stats: 'Statistiques', shortcuts: 'Raccourcis clavier…',
    keyboard: 'Clavier arabe virtuel', theme: 'Mode sombre', language: "Langue de l'interface", preview: 'Aperçu en direct',
    about: 'À propos', nextEntry: 'Entrée suivante', prevEntry: 'Entrée précédente', addSense: 'Ajouter un sens',
  },
  toolbar: {
    search: 'Rechercher… (sans tenir compte des voyelles ni des accents)', scope: { all: 'Tout', headword: 'Entrées', translation: 'Traductions', root: 'Racine' },
    allStatuses: 'Tous les statuts', sort: { alphabetical: 'Ordre alphabétique', root: 'Ordre par racines' },
  },
  status: { draft: 'Brouillon', review: 'En révision', approved: 'Validée' },
  list: { empty: 'Aucune entrée. Ajoutez la première.', noMatch: 'Aucun résultat.', ai: 'Contient une suggestion IA non relue' },
  editor: {
    noSelection: 'Choisissez une entrée dans la liste ou créez-en une.',
    headword: 'Entrée (vedette)', homonym: "N° d'homonyme", root: 'Racine', rootInvalid: 'Racine invalide',
    sortAs: 'Classer comme', sortAsHint: "Laisser vide pour classer d'après la vedette",
    details: "Informations sur l'entrée", senses: 'Sens', sense: 'Sens {{n}}', definition: 'Définition courte',
    translations: 'Traductions', addTranslation: 'Autre traduction', examples: 'Exemples', addExample: 'Ajouter un exemple',
    relations: 'Synonymes, antonymes et renvois', addRelation: 'Ajouter une relation', relationTarget: 'Tapez le mot…',
    relationBroken: "Renvoi cassé : l'entrée n'existe pas", goTo: "Aller à l'entrée",
    footnotes: 'Notes de bas de page', addFootnote: 'Ajouter une note', footnote: 'Note {{n}}',
    addSense: 'Ajouter un sens', moveUp: 'Monter', moveDown: 'Descendre', remove: 'Supprimer',
    confirmDelete: "Supprimer l'entrée « {{w}} » ? Vous pourrez annuler.", newEntry: 'Nouvelle entrée', unsavedNew: "Saisissez la vedette pour enregistrer l'entrée.",
    statusLabel: 'Statut', created: 'Créée', updated: 'Modifiée',
  },
  relationTypes: CONTENT_STRINGS.fr.relationTypes,
  preview: { title: 'Aperçu de la page', note: 'Aperçu provisoire — la mise en page complète arrive en phase 2', page: 'p.' },
  welcome: {
    title: 'Lexicon Studio', subtitle: 'Commencez un nouveau dictionnaire ou ouvrez un projet existant',
    new: 'Nouveau projet', open: 'Ouvrir un projet…', recent: 'Projets récents', none: 'Aucun projet récent',
  },
  project: {
    newTitle: 'Nouveau dictionnaire', title: 'Titre du dictionnaire', author: 'Auteur', source: 'Langue des entrées',
    target1: 'Première langue de traduction', target2: 'Deuxième langue de traduction (facultatif)', none: '— aucune —', create: 'Créer…', cancel: 'Annuler',
    errorSame: 'Les langues doivent être différentes.',
  },
  settings: {
    title: 'Paramètres du projet', tabs: { general: 'Général', languages: 'Langues', sorting: 'Classement', fields: 'Champs' },
    save: 'Enregistrer', close: 'Fermer',
    sortMode: 'Type de classement', ignoreArticle: "Ignorer l'article « ال » dans le classement",
    hamzaMode: 'Classement de la hamza', hamza: { carrier: 'Selon son support (ؤ avec و, ئ avec ي)', alif: 'Toute hamza avec alif' },
    taMarbuta: 'Tā’ marbūṭa', ta: { ta: 'Classée avec tā’', ha: 'Classée avec hā’' },
    backwardAccents: 'Comparer les accents depuis la fin du mot (usage des dictionnaires français : cote, côte, coté, côté)',
    showRoot: 'Afficher le champ Racine',
    fieldsHelp: 'Activez les champs utiles à ce dictionnaire ou ajoutez vos propres champs.',
    visible: 'Visible', level: { entry: 'Entrée', sense: 'Par sens' },
    type: { text: 'Texte', select: 'Liste', multiselect: 'Liste multiple', number: 'Nombre', bool: 'Oui/Non' },
    addField: 'Ajouter un champ personnalisé', fieldLabel: 'Nom du champ', options: 'Options (séparées par des virgules)', builtin: 'Intégré',
    resortNote: 'Changer le classement réordonne tout le dictionnaire.',
  },
  languages: { ar: 'Arabe', fr: 'Français', en: 'Anglais', es: 'Espagnol', de: 'Allemand', it: 'Italien', tr: 'Turc', fa: 'Persan', ur: 'Ourdou', ru: 'Russe', zh: 'Chinois' },
  options: CONTENT_STRINGS.fr.options,
  quality: {
    title: 'Rapport de contrôle qualité', none: 'Aucun problème détecté. 👍', count: '{{n}} alerte(s)',
    kinds: { duplicate: 'Doublon', 'broken-reference': 'Renvoi cassé', 'missing-translation': 'Traduction manquante', 'empty-sense': 'Entrée sans sens', 'missing-root': 'Racine manquante' },
    refresh: 'Actualiser',
  },
  stats: { title: 'Statistiques', total: 'Nombre d’entrées', progress: 'Avancement (validées)', byChapter: 'Entrées par lettre', byStatus: 'Par statut' },
  shortcuts: {
    title: 'Raccourcis clavier', press: 'Appuyez sur le nouveau raccourci…', reset: 'Rétablir les valeurs par défaut', change: 'Modifier', conflict: 'Déjà utilisé : {{a}}',
  },
  statusbar: { saved: 'Enregistré automatiquement {{t}}', saving: 'Enregistrement…', entries: '{{n}} entrées', shown: '{{n}} affichées sur {{t}}', error: "Erreur d'enregistrement : {{e}}" },
  keyboard: { title: 'Clavier arabe', close: 'Fermer', marks: 'Voyelles', hamza: 'Hamza', punct: 'Ponctuation', letters: 'Lettres' },
  common: { ok: 'OK', cancel: 'Annuler', yes: 'Oui', no: 'Non', close: 'Fermer', delete: 'Supprimer' },
};
export default fr;
