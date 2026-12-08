/**
 * On-screen keyboard with four layouts:
 *  - Arabic: vowel marks (tashkil), hamza forms, Arabic punctuation and digits;
 *  - Fulfulde / Pular (Latin): the letters ɓ ɗ ɲ ŋ ƴ (and ñ), capitals, apostrophe;
 *  - Adlam: the alphabet in its order with the Latin equivalent on each key,
 *    marks (lengtheners, gemination, hamza), digits and punctuation;
 *  - Ajami (Fula in Arabic script): Arabic letters and tashkil, the Ajami vowel
 *    signs, the extended letters and a group of letters chosen by the author.
 * The layout follows the language of the field being edited (a Fulfulde
 * translation shows the Fulfulde keys) and can be switched by hand.
 * Keys insert at the caret of the last focused text field using insertText,
 * so native undo and React state both stay correct.
 *
 * Typing Fulfulde from the physical keyboard («b;» → ɓ…, and Adlam from Latin
 * keys) is handled by installFulfuldeTyping below.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FF_POSTFIX_HELP, ffPostfix, ffScript } from '@shared/lang/fulfulde';
import { ADLAM_CORE, ADLAM_DIGIT_ZERO, ADLAM_LATIN, ADLAM_PUNCT, adlamChar, adlamKey } from '@shared/lang/adlam';
import { AJAMI_ADAMAWA, AJAMI_ADAMAWA_VOWELS, AJAMI_LETTERS, AJAMI_VOWEL_SIGNS, parseCustomLetters } from '@shared/lang/ajami';
import { useApp } from '../stores/app';

export type KeyboardLayout = 'ar' | 'ff' | 'adlm' | 'ajami';
const LAYOUTS: KeyboardLayout[] = ['ar', 'ff', 'adlm', 'ajami'];
/** lang attribute of the keys of each layout. */
const KEY_LANG: Record<KeyboardLayout, string> = { ar: 'ar', ff: 'ff', adlm: 'ff-Adlm', ajami: 'ff-Arab' };

let lastField: HTMLInputElement | HTMLTextAreaElement | null = null;

const isTextField = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement =>
  (el instanceof HTMLInputElement && ['text', 'search', ''].includes(el.type)) || el instanceof HTMLTextAreaElement;

/** Content language of a field (its own lang attribute; the page's lang is the UI language, not the field's). */
const fieldLang = (el: HTMLElement) => el.getAttribute('lang') ?? '';

/** Layout for a field's language, or null to keep the current one (French, English… fields). */
export function layoutForLang(lang: string): KeyboardLayout | null {
  const ff = ffScript(lang);
  if (ff) return ff === 'Adlm' ? 'adlm' : ff === 'Arab' ? 'ajami' : 'ff';
  return lang.split('-')[0].toLowerCase() === 'ar' ? 'ar' : null;
}

// ───────────────────────── Arabic ─────────────────────────

const MARKS: [string, string][] = [
  ['َ', 'فتحة'], ['ً', 'تنوين فتح'], ['ُ', 'ضمة'], ['ٌ', 'تنوين ضم'],
  ['ِ', 'كسرة'], ['ٍ', 'تنوين كسر'], ['ْ', 'سكون'], ['ّ', 'شدة'], ['ٰ', 'ألف خنجرية'],
];
const HAMZA = ['ء', 'أ', 'إ', 'آ', 'ؤ', 'ئ', 'ٱ', 'ى', 'ة'];
const AR_PUNCT = ['،', '؛', '؟', '«', '»', 'ـ', '٪', '﴿', '﴾', '…'];
const DIGITS = ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'];
const AR_ROWS = [
  ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج', 'د'],
  ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط'],
  ['ئ', 'ء', 'ؤ', 'ر', 'لا', 'ى', 'ة', 'و', 'ز', 'ظ', 'ذ'],
];

// ───────────────────────── Fulfulde ─────────────────────────

/** Letters of the alphabet in dictionary order; q v x z (loanwords only) are shown apart. */
const FF_ROWS = [
  ['a', 'b', 'ɓ', 'c', 'd', 'ɗ', 'e', 'f', 'g', 'h', 'i'],
  ['j', 'k', 'l', 'm', 'n', 'ɲ', 'ŋ', 'o', 'p', 'r', 's'],
  ['t', 'u', 'w', 'y', 'ƴ', 'ñ', 'ʼ'],
];
const FF_LOAN = ['q', 'v', 'x', 'z'];
const FF_SPECIAL = new Set(['ɓ', 'ɗ', 'ɲ', 'ŋ', 'ƴ', 'ñ', 'ʼ']);
const FF_PUNCT = [',', '.', ';', ':', '?', '!', '«', '»', '“', '”', '-', '’', '(', ')'];

// ───────────────────────── Adlam ─────────────────────────

/** Rows of the 28 letters of the alphabet, in its order (Unicode order), then the 6 letters of loanwords. */
const ADLAM_ROWS = [[0, 10], [10, 19], [19, ADLAM_CORE]].map(([a, b]) => Array.from({ length: b - a }, (_, i) => a + i));
const ADLAM_LOAN = Array.from({ length: ADLAM_LATIN.length - ADLAM_CORE }, (_, i) => ADLAM_CORE + i);
const ADLAM_MARKS: [string, string][] = [
  ['\u{1E944}', 'alif lengthener (aa)'], ['\u{1E945}', 'vowel lengthener (ee ii oo uu)'], ['\u{1E946}', 'gemination mark (doubled consonant)'],
  ['\u{1E947}', 'hamza'], ['\u{1E94B}', 'nasalization mark'], ['\u{1E948}', 'consonant modifier'], ['\u{1E949}', 'geminate consonant modifier'], ['\u{1E94A}', 'nukta'],
];
const ADLAM_DIGITS = Array.from({ length: 10 }, (_, i) => String.fromCodePoint(ADLAM_DIGIT_ZERO + (i + 1) % 10));
const ADLAM_PUNCTS: [string, string?][] = [
  [ADLAM_PUNCT.initialQuestion, 'initial question mark'], [ADLAM_PUNCT.initialExclamation, 'initial exclamation mark'],
  [ADLAM_PUNCT.question], ['!'], [ADLAM_PUNCT.comma], [ADLAM_PUNCT.semicolon], ['.'], [':'], ['«'], ['»'], ['-'],
];
const phoneticOn = () => localStorage.getItem('ui.adlamPhonetic') !== '0';

// ───────────────────────── Ajami ─────────────────────────

const savedCustom = () => parseCustomLetters(localStorage.getItem('ui.ajamiExtra') ?? '');

function insert(text: string): void {
  const el = isTextField(document.activeElement) ? document.activeElement : lastField;
  if (!el || !el.isConnected) return;
  el.focus();
  // insertText goes through the browser's editing pipeline: React sees an input event and Ctrl+Z works.
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

const savedLayout = (): KeyboardLayout => {
  const l = localStorage.getItem('ui.keyboardLayout') as KeyboardLayout | null;
  return l && LAYOUTS.includes(l) ? l : 'ar';
};

export function VirtualKeyboard() {
  const { t } = useTranslation();
  const toggle = useApp((s) => s.toggle);
  const [layout, setLayoutState] = useState<KeyboardLayout>(savedLayout);
  const [shift, setShift] = useState(false);
  const [phonetic, setPhoneticState] = useState(phoneticOn);
  const setPhonetic = (on: boolean) => { setPhoneticState(on); localStorage.setItem('ui.adlamPhonetic', on ? '1' : '0'); };
  const [custom, setCustomState] = useState<string[]>(savedCustom);
  const [editCustom, setEditCustom] = useState<string | null>(null);
  const saveCustom = (text: string) => {
    const list = parseCustomLetters(text);
    setCustomState(list);
    localStorage.setItem('ui.ajamiExtra', list.join(' '));
    setEditCustom(null);
  };
  const setLayout = (l: KeyboardLayout) => { setLayoutState(l); localStorage.setItem('ui.keyboardLayout', l); };

  useEffect(() => {
    const track = (e: FocusEvent) => {
      // The keyboard's own inputs (custom letters) are not where keys should go.
      if (!isTextField(e.target) || e.target.closest('.virtual-keyboard')) return;
      lastField = e.target;
      // Follow the language of the field: Arabic keys for Arabic text, Fulfulde keys for Fulfulde.
      const l = layoutForLang(fieldLang(e.target));
      if (l) setLayout(l);
    };
    document.addEventListener('focusin', track);
    // Opened while a field already has the focus: follow that field too.
    const active = document.activeElement;
    if (isTextField(active)) {
      lastField = active;
      const l = layoutForLang(fieldLang(active));
      if (l) setLayout(l);
    }
    return () => document.removeEventListener('focusin', track);
  }, []);

  const key = (ch: string, label?: string, title?: string, cls = '') => (
    <button
      key={ch + (label ?? '')}
      type="button"
      className={`key ${cls}`}
      title={title}
      lang={KEY_LANG[layout]}
      onMouseDown={(e) => e.preventDefault() /* keep focus in the text field */}
      onClick={() => insert(ch)}
    >
      {label ?? ch}
    </button>
  );
  const ffKey = (ch: string, cls = '') => {
    const c = shift && ch !== 'ʼ' ? ch.toUpperCase() : ch;
    return key(c, undefined, undefined, `${cls} ${FF_SPECIAL.has(ch) ? 'special' : ''}`);
  };

  const switcher = (
    <div className="kb-switch" role="tablist">
      {LAYOUTS.map((l) => (
        <button key={l} type="button" role="tab" aria-selected={layout === l} className={layout === l ? 'on' : ''}
          onMouseDown={(e) => e.preventDefault()} onClick={() => setLayout(l)}>
          {t(`keyboard.layouts.${l}`)}
        </button>
      ))}
    </div>
  );
  const head = (
    <div className="kb-head">
      <strong>{t('keyboard.title')}</strong>
      {switcher}
      <button type="button" className="icon-btn" title={t('keyboard.close')} onClick={() => toggle('showKeyboard')}>✕</button>
    </div>
  );

  const shiftKey = (
    <button type="button" className={`key small shift ${shift ? 'on' : ''}`} aria-pressed={shift} title={t('keyboard.shift')}
      onMouseDown={(e) => e.preventDefault()} onClick={() => setShift(!shift)}>⇧ {t('keyboard.shift')}</button>
  );

  if (layout === 'adlm') {
    const letter = (i: number, cls = '') => {
      const lat = ADLAM_LATIN[i];
      return (
        <button key={i} type="button" className={`key adlam-letter ${cls}`} lang="ff-Adlm" title={lat}
          onMouseDown={(e) => e.preventDefault()} onClick={() => insert(adlamChar(i, shift))}>
          <span className="glyph">{adlamChar(i, shift)}</span>
          <span className="lat" lang="ff">{shift ? lat[0].toUpperCase() + lat.slice(1) : lat}</span>
        </button>
      );
    };
    return (
      <div className="virtual-keyboard adlam-keyboard" dir="rtl" role="group" aria-label={t('keyboard.layouts.adlm')}>
        {head}
        <div className="kb-groups">
          <div className="kb-group"><span>{t('keyboard.marks')}</span>{ADLAM_MARKS.map(([m, name]) => key(m, `◌${m}`, name, 'mark'))}</div>
          <div className="kb-group"><span>{t('keyboard.punct')}</span>{ADLAM_PUNCTS.map(([p, name]) => key(p, undefined, name))}</div>
          <div className="kb-group"><span>{t('keyboard.digits')}</span>{ADLAM_DIGITS.map((d) => key(d))}</div>
          <div className="kb-group"><span>{t('keyboard.loan')}</span>{ADLAM_LOAN.map((i) => letter(i, 'loan'))}</div>
        </div>
        <div className="kb-letters">
          {ADLAM_ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((x) => letter(x))}</div>)}
          <div className="kb-row">{shiftKey}{key(' ', '⎵', 'space', 'space')}</div>
        </div>
        <p className="kb-hint" dir="auto">
          <label>
            <input type="checkbox" checked={phonetic} onChange={(e) => setPhonetic(e.target.checked)} /> {t('keyboard.adlamPhonetic')}
          </label>{' '}
          {phonetic && <span className="muted">{t('keyboard.adlamPhoneticHelp')}</span>}
        </p>
      </div>
    );
  }

  if (layout === 'ajami') {
    return (
      <div className="virtual-keyboard arabic-keyboard ajami-keyboard" dir="rtl" role="group" aria-label={t('keyboard.layouts.ajami')}>
        {head}
        <div className="kb-groups">
          <div className="kb-group"><span>{t('keyboard.marks')}</span>
            {MARKS.map(([m, name]) => key(m, `◌${m}`, name, 'mark'))}
            {AJAMI_VOWEL_SIGNS.map(([m, name]) => key(m, `◌${m}`, name, 'mark ajami'))}
          </div>
          <div className="kb-group"><span>{t('keyboard.hamza')}</span>{HAMZA.map((h) => key(h))}</div>
          <div className="kb-group"><span>{t('keyboard.punct')}</span>{AR_PUNCT.map((p) => key(p))}{DIGITS.map((d) => key(d))}</div>
        </div>
        <div className="kb-groups">
          <div className="kb-group kb-adamawa"><span>{t('keyboard.adamawa')}</span>
            {[...AJAMI_ADAMAWA, ...AJAMI_ADAMAWA_VOWELS].map(([l, name, sound]) => (
              <button key={l} type="button" className={`key special with-sound ${/\p{M}/u.test(l) ? 'mark' : ''}`} lang="ff-Arab"
                title={`${name}${sound ? ` — ${sound.replace('?', ` (${t('keyboard.unconfirmed')})`)}` : ''}`}
                onMouseDown={(e) => e.preventDefault()} onClick={() => insert(l)}>
                <span className="glyph">{/\p{M}/u.test(l) ? `◌${l}` : l}</span>{sound && <span className="lat" lang="ff">{sound}</span>}
              </button>
            ))}
            <span className="muted small kb-note">{t('keyboard.adamawaNote')}</span>
          </div>
        </div>
        <div className="kb-groups">
          <div className="kb-group kb-extended"><span>{t('keyboard.extended')}</span>{AJAMI_LETTERS.map(([l, name]) => key(l, undefined, name, 'special'))}</div>
        </div>
        <div className="kb-groups">
          <div className="kb-group kb-custom"><span>{t('keyboard.custom')}</span>
            {editCustom === null ? (
              <>
                {custom.map((l) => key(l, undefined, undefined, 'special'))}
                {!custom.length && <span className="muted">{t('keyboard.customEmpty')}</span>}
                <button type="button" className="key small" onClick={() => setEditCustom(custom.join(' '))}>{t('keyboard.customEdit')}</button>
              </>
            ) : (
              <form className="kb-custom-edit" onSubmit={(e) => { e.preventDefault(); saveCustom(editCustom); }}>
                <input lang="ff-Arab" dir="rtl" value={editCustom} autoFocus aria-label={t('keyboard.custom')}
                  onChange={(e) => setEditCustom(e.target.value)} placeholder={t('keyboard.customPlaceholder')} />
                <button type="submit" className="key small">{t('keyboard.customSave')}</button>
                <button type="button" className="key small" onClick={() => setEditCustom(null)}>{t('keyboard.close')}</button>
              </form>
            )}
          </div>
        </div>
        <div className="kb-letters">
          {AR_ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((l) => key(l))}</div>)}
          <div className="kb-row">{key(' ', '⎵', 'space', 'space')}{key('‌', 'ZWNJ', 'zero-width non-joiner', 'small')}</div>
        </div>
      </div>
    );
  }

  if (layout === 'ff') {
    return (
      <div className="virtual-keyboard ff-keyboard" dir="ltr" role="group" aria-label={t('keyboard.layouts.ff')}>
        {head}
        <div className="kb-groups">
          <div className="kb-group"><span>{t('keyboard.punct')}</span>{FF_PUNCT.map((p) => key(p))}</div>
          <div className="kb-group"><span>{t('keyboard.loan')}</span>{FF_LOAN.map((l) => ffKey(l, 'loan'))}</div>
        </div>
        <div className="kb-letters">
          {FF_ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((l) => ffKey(l))}</div>)}
          <div className="kb-row">{shiftKey}{key(' ', '⎵', 'space', 'space')}</div>
        </div>
        <p className="kb-hint" dir="auto">
          {t('keyboard.ffTyping')}{' '}
          {FF_POSTFIX_HELP.map(([k, r]) => <span key={k} className="kb-combo"><kbd>{k}</kbd> → <b lang="ff">{r}</b></span>)}
        </p>
      </div>
    );
  }

  return (
    <div className="virtual-keyboard arabic-keyboard" dir="rtl" role="group" aria-label={t('keyboard.layouts.ar')}>
      {head}
      <div className="kb-groups">
        <div className="kb-group"><span>{t('keyboard.marks')}</span>{MARKS.map(([m, name]) => key(m, `◌${m}`, name, 'mark'))}</div>
        <div className="kb-group"><span>{t('keyboard.hamza')}</span>{HAMZA.map((h) => key(h))}</div>
        <div className="kb-group"><span>{t('keyboard.punct')}</span>{AR_PUNCT.map((p) => key(p))}{DIGITS.map((d) => key(d))}</div>
      </div>
      <div className="kb-letters">
        {AR_ROWS.map((row, i) => <div className="kb-row" key={i}>{row.map((l) => key(l))}</div>)}
        <div className="kb-row">{key(' ', '⎵', 'space', 'space')}{key('‌', 'ZWNJ', 'zero-width non-joiner', 'small')}</div>
      </div>
    </div>
  );
}

/** Replace `remove` code points before the caret (and the selection) with `text`, keeping undo working. */
function replaceBefore(el: HTMLInputElement | HTMLTextAreaElement, remove: number, text: string): void {
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? start;
  const units = remove ? [...el.value.slice(0, start)].slice(-remove).join('').length : 0;
  el.setSelectionRange(start - units, end);
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, start - units, end, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/**
 * Fulfulde from an ordinary keyboard. Returns the uninstaller.
 *  - Latin script: in a Fulfulde field (or any field while the Fulfulde keyboard
 *    is open), «;» right after b d y n turns the letter into ɓ ɗ ƴ ɲ, then ŋ, ñ…
 *    (see ffPostfix).
 *  - Adlam: in an «ff-Adlm» field (or a field with no language while the Adlam
 *    keyboard is open), Latin keys type Adlam letters phonetically (see adlamKey),
 *    unless the author turned this off to use a system Adlam keyboard.
 */
export function installFulfuldeTyping(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.key.length !== 1) return;
    const el = e.target;
    if (!isTextField(el)) return;
    const lang = fieldLang(el);
    const adlamField = ffScript(lang) === 'Adlm' || (!lang && !!document.querySelector('.adlam-keyboard'));
    if (adlamField) {
      if (!phoneticOn()) return;
      const pos = el.selectionStart ?? 0;
      const r = adlamKey(el.value.slice(0, pos), e.key);
      if (!r || (r.remove && pos !== el.selectionEnd)) return;
      e.preventDefault();
      replaceBefore(el, r.remove, r.insert);
      return;
    }
    if (e.key !== ';') return;
    if (ffScript(lang) !== 'Latn' && !document.querySelector('.ff-keyboard')) return;
    const pos = el.selectionStart ?? 0;
    if (pos === 0 || pos !== el.selectionEnd) return;
    // The character before the caret (one UTF-16 unit is enough: all letters involved are in the BMP).
    const next = ffPostfix(el.value.slice(pos - 1, pos));
    if (next === null) return;
    e.preventDefault();
    replaceBefore(el, 1, next);
  };
  document.addEventListener('keydown', onKey, true);
  return () => document.removeEventListener('keydown', onKey, true);
}
