/**
 * EPUB 3 export: a reflowable e-book of the dictionary.
 *   - title page, introduction and user guide (when enabled in the front matter);
 *   - one file per letter, entries rendered with the same runs as the print
 *     layout, footnotes as EPUB pop-up notes, images included;
 *   - reverse indexes whose words link to their entries;
 *   - navigation document (TOC), right-to-left page progression for Arabic;
 *   - the book's fonts embedded (bundled fonts and imported fonts allowing it).
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { CONTENT_STRINGS, fill, metaLangFor } from '@shared/i18n/content';
import { dirOf, entryRuns, escapeHtml, makeRenderContext, runsToHtml } from '@shared/layout/entryHtml';
import { buildReverseIndex } from '@shared/layout/reverseIndex';
import { isValidIsbn } from '@shared/layout/settings';
import { formatNumber } from '@shared/lang/numerals';
import { scriptOf } from '@shared/lang/sortKey';
import { ffScript } from '@shared/lang/fulfulde';
import { sourceLanguage, targetLanguages, newId, type EntryDoc } from '@shared/types';
import type { PrintJob } from '@shared/layout/job';
import { ajamiFamily, type FontFaceInfo } from '@shared/fonts/registry';

const e = escapeHtml;

const SUBSET_RANGES: Record<string, string> = {
  adlam: 'U+061F, U+0640, U+2015, U+201B, U+2020-2021, U+2030, U+204F, U+25CC, U+2E28-2E29, U+2E41, U+1E900-1E95F',
  arabic: 'U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0898-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FEFF',
  latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  'latin-ext': 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
};

interface FontFile { family: string; weight: number; style: string; range?: string; path: string; data: Uint8Array }

/** Fontsource files of a bundled family shipped with the app (renderer assets). */
function bundledFontFiles(family: string, assetsDir: string): FontFile[] {
  if (!existsSync(assetsDir)) return [];
  const slug = family.toLowerCase().replace(/\s+/g, '-');
  const re = new RegExp(`^${slug}-(adlam|arabic|latin|latin-ext)-(\\d{3})-(normal|italic)-[^.]+\\.woff$`);
  return readdirSync(assetsDir).flatMap((f): FontFile[] => {
    const m = f.match(re);
    if (!m) return [];
    return [{ family, weight: Number(m[2]), style: m[3], range: SUBSET_RANGES[m[1]], path: `fonts/${f}`, data: new Uint8Array(readFileSync(join(assetsDir, f))) }];
  });
}

export interface EpubDeps {
  /** Folder with the app's bundled font files (out/renderer/assets). */
  assetsDir: string;
  loadFont: (id: string) => Uint8Array | null;
  loadMedia: (id: string) => { mime: string; data: Uint8Array } | null;
}

export function buildEpub(job: PrintJob, deps: EpubDeps): Uint8Array {
  const { settings, frontMatter: fm, layout: L, fields } = job;
  const src = sourceLanguage(settings);
  const dir = dirOf(src);
  const targets = targetLanguages(settings);
  const meta = metaLangFor(src);
  const S = CONTENT_STRINGS[meta];
  const title = fm.title || settings.title || 'Dictionary';
  const ctx = makeRenderContext({ sourceLang: src, targetLangs: targets, fields, showRoot: settings.showRoot, numerals: L.numbering.body });
  const files: Zippable = {};
  const manifest: string[] = [];
  const spine: string[] = [];
  const toc: { href: string; label: string; sub?: { href: string; label: string }[] }[] = [];
  const add = (path: string, data: Uint8Array | string, mime: string, props = '') => {
    files[`OEBPS/${path}`] = typeof data === 'string' ? strToU8(data) : data;
    const id = `i${manifest.length}`;
    manifest.push(`<item id="${id}" href="${e(path)}" media-type="${mime}"${props ? ` properties="${props}"` : ''}/>`);
    return id;
  };
  const page = (name: string, body: string, head = '') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${src}" xml:lang="${src}" dir="${dir}">
<head><meta charset="UTF-8"/><title>${e(name)}</title><link rel="stylesheet" type="text/css" href="style.css"/>${head}</head>
<body class="lx-book">${body}</body></html>`;
  const addPage = (path: string, name: string, body: string, props = '') => { spine.push(add(path, page(name, body), 'application/xhtml+xml', props)); };

  // Fonts used by the book
  const adlam = job.settings.languages.some((x) => scriptOf(x.code) === 'Adlm');
  const ajami = job.settings.languages.some((x) => ffScript(x.code) === 'Arab');
  const families = [...new Set([L.fonts.arabic, L.fonts.latin, ...Object.values(L.styles).map((s) => s?.font ?? ''),
    adlam ? 'Noto Sans Adlam' : '', ajami ? ajamiFamily(L.fonts.arabic) : ''].filter(Boolean))];
  const fontFiles: FontFile[] = [];
  for (const fam of families) {
    const imported = job.fonts.filter((f: FontFaceInfo) => f.family.toLowerCase() === fam.toLowerCase() && f.embeddable);
    if (imported.length) {
      for (const f of imported) {
        const data = deps.loadFont(f.id);
        if (data) fontFiles.push({ family: fam, weight: f.weight, style: f.style, path: `fonts/${f.id}.${f.format}`, data });
      }
    } else fontFiles.push(...bundledFontFiles(fam, deps.assetsDir));
  }
  const fontCss = fontFiles.map((f) => {
    add(f.path, f.data, f.path.endsWith('.woff') ? 'font/woff' : f.path.endsWith('.otf') ? 'font/otf' : 'font/ttf');
    return `@font-face { font-family: '${f.family}'; font-weight: ${f.weight}; font-style: ${f.style}; src: url('${f.path}');${f.range ? ` unicode-range: ${f.range};` : ''} }`;
  }).join('\n');
  const stack = (f: string, fb: string) => `'${f}', ${fb}`;
  add('style.css', `${fontCss}
body.lx-book { font-family: ${stack(L.fonts.arabic, `'Amiri', ${stack(L.fonts.latin, "'Noto Serif', 'Noto Sans Adlam', serif")}`)}; line-height: ${L.lineHeight}; margin: 0 4%; color: #111; }
[lang=fr], [lang=en], [lang=ff], [lang=es], [lang=de], [lang=it], [lang=tr], [lang=ru], [dir=ltr] { font-family: ${stack(L.fonts.latin, "'Noto Serif', serif")}; }
[lang=ar], [lang=fa], [lang=ur] { font-family: ${stack(L.fonts.arabic, 'serif')}; }
[lang="ff-Arab"] { font-family: ${stack(ajamiFamily(L.fonts.arabic), "'Scheherazade New', serif")}; }
[lang="ff-Adlm"] { font-family: 'Noto Sans Adlam', ${stack(L.fonts.latin, 'serif')}; }
.lx-entry { margin: 0 0 .5em; padding-inline-start: ${L.hangingIndent}em; text-indent: -${L.hangingIndent}em; }
.lx-hw { font-weight: bold; color: ${L.styles.headword?.color ?? 'inherit'}; }
.lx-hom, .lx-fnref { font-size: .65em; vertical-align: super; line-height: 0; text-decoration: none; }
.lx-gram, .lx-label, .lx-reltype, .lx-ext { font-style: italic; }
.lx-gram[dir=rtl], .lx-label[dir=rtl], .lx-reltype[dir=rtl] { font-style: normal; color: #555; }
.lx-root { color: #555; } .lx-sn, .lx-relw { font-weight: bold; } .lx-langsep { color: #777; } .lx-exmark { font-size: .75em; }
a.lx-relw { color: inherit; }
h1.lx-chapter { text-align: center; font-size: 2.2em; margin: .2em 0 .6em; padding: .1em 0; border-bottom: 2px solid ${L.accent}; color: ${L.chapterStyle === 'inverse' ? '#fff' : 'inherit'}; background: ${L.chapterStyle === 'inverse' ? L.accent : 'transparent'}; }
aside.lx-note { font-size: .85em; margin: 0 0 .5em; padding-inline-start: 1em; color: #333; }
figure { margin: .5em auto; text-align: center; } figure img { max-width: 100%; height: auto; } figcaption { font-size: .85em; font-style: italic; }
.lx-title { text-align: center; margin-top: 20%; } .lx-title h1 { font-size: 2.4em; } .lx-title .sub { font-size: 1.3em; } .lx-title .auth { font-size: 1.2em; margin-top: 2em; }
.lx-copy { font-size: .9em; margin-top: 40%; } .lx-para { text-align: justify; }
.lx-ix { margin: 0 0 .2em; } .lx-ixw { font-weight: bold; } h2.lx-ixchapter { text-align: center; border-bottom: 1px solid #555; font-size: 1.3em; }
`, 'text/css');

  // Title, copyright, introduction, guide
  if (fm.titlePage) {
    addPage('title.xhtml', title, `<section epub:type="titlepage" class="lx-title"><h1>${e(title)}</h1>${fm.subtitle ? `<p class="sub">${e(fm.subtitle)}</p>` : ''}${fm.authors ? `<p class="auth">${e(fm.authors)}</p>` : ''}${fm.publisher ? `<p>${e(fm.publisher)}</p>` : ''}</section>`);
    toc.push({ href: 'title.xhtml', label: title });
  }
  if (fm.copyrightPage) {
    const rows = [[S.print.edition, fm.edition], [S.print.publisher, fm.publisher], [S.print.place, fm.place], [S.print.year, fm.year], [S.print.isbn, fm.isbn]].filter(([, v]) => v);
    addPage('copyright.xhtml', S.print.rights, `<section epub:type="copyright-page" class="lx-copy"><p><b>${e(title)}</b></p>${rows.map(([k, v]) => `<p>${e(k)}: ${e(v)}</p>`).join('')}<p>${e(fm.copyright || S.print.rights)}</p></section>`);
  }
  const prose = (text: string) => text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p class="lx-para">${e(p).replace(/\n/g, '<br/>')}</p>`).join('');
  if (fm.introduction && fm.introductionText.trim()) {
    addPage('introduction.xhtml', S.print.introduction, `<section epub:type="introduction"><h1>${e(S.print.introduction)}</h1>${prose(fm.introductionText)}</section>`);
    toc.push({ href: 'introduction.xhtml', label: S.print.introduction });
  }
  if (fm.guide && fm.guideText.trim()) {
    addPage('guide.xhtml', S.print.guide, `<section epub:type="preface"><h1>${e(S.print.guide)}</h1>${prose(fm.guideText)}</section>`);
    toc.push({ href: 'guide.xhtml', label: S.print.guide });
  }

  // Body: one file per letter
  const chapters = new Map<string, EntryDoc[]>();
  for (const en of job.entries) chapters.set(en.chapter ?? '', [...(chapters.get(en.chapter ?? '') ?? []), en]);
  const entryFile = new Map<string, string>();
  const chapterFiles: { href: string; label: string }[] = [];
  [...chapters.keys()].forEach((c, i) => {
    const href = `letter-${String(i + 1).padStart(3, '0')}.xhtml`;
    chapterFiles.push({ href, label: c || '…' });
    for (const en of chapters.get(c)!) entryFile.set(en.id, href);
  });
  const mediaPaths = new Map<string, string>();
  [...chapters.entries()].forEach(([c, list], i) => {
    const { href } = chapterFiles[i];
    const body = list.map((en) => {
      let html = runsToHtml(entryRuns(en, ctx));
      // Cross-references become links to the target entry.
      for (const rel of en.relations) {
        const target = rel.toEntryId && entryFile.get(rel.toEntryId);
        if (!target) continue;
        const text = e(rel.toText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        html = html.replace(new RegExp(`<span class="lx-relw"([^>]*)>${text}</span>`),
          (_m, attrs: string) => `<a class="lx-relw"${attrs} href="${target}#e-${e(rel.toEntryId!)}">${e(rel.toText)}</a>`);
      }
      // Footnote references → EPUB note references, notes after the entry.
      html = html.replace(/<sup class="lx-fnref" data-fn="([^"]*)">([^<]*)<\/sup>/g,
        (_m, id: string, n: string) => `<a epub:type="noteref" class="lx-fnref" href="#fn-${id}">${n}</a>`);
      const notes = en.footnotes.map((f, k) => `<aside epub:type="footnote" class="lx-note" id="fn-${e(f.id)}"><p>${formatNumber(k + 1, ctx.numerals)} ${e(f.text)}</p></aside>`).join('');
      const figs = en.images.map((img) => {
        const m = deps.loadMedia(img.mediaId);
        if (!m) return '';
        let p = mediaPaths.get(img.mediaId);
        if (!p) {
          p = `media/${img.mediaId.replace(/[^\w-]/g, '')}.${m.mime === 'image/jpeg' ? 'jpg' : m.mime.split('/')[1] ?? 'png'}`;
          add(p, m.data, m.mime);
          mediaPaths.set(img.mediaId, p);
        }
        return `<figure style="width:${Math.max(10, Math.min(100, img.sizePct))}%"><img src="${p}" alt="${e(img.caption || en.headword)}"/>${img.caption ? `<figcaption>${e(img.caption)}</figcaption>` : ''}</figure>`;
      }).join('');
      return `<article class="lx-entry" id="e-${e(en.id)}" lang="${src}" dir="${dir}">${html}</article>${figs}${notes}`;
    }).join('\n');
    addPage(href, c, `<section epub:type="chapter"><h1 class="lx-chapter">${e(c)}</h1>${body}</section>`);
  });
  if (chapterFiles.length) toc.push({ href: chapterFiles[0].href, label: S.print.dictionary, sub: chapterFiles });

  // Reverse indexes, linked to the entries
  if (job.options.includeIndexes) {
    fm.reverseIndexes.filter((l) => targets.includes(l)).forEach((lang) => {
      const items = buildReverseIndex(job.entries, lang);
      if (!items.length) return;
      const name = fill(S.print.reverseIndex, { lang: S.languages[lang] ?? lang });
      let last = '';
      const body = items.map((it) => {
        const head = it.chapter !== last ? `<h2 class="lx-ixchapter">${e(it.chapter)}</h2>` : '';
        last = it.chapter;
        const refs = it.refs.map((r) => `<a href="${entryFile.get(r.entryId) ?? ''}#e-${e(r.entryId)}" lang="${src}" dir="${dir}">${e(r.headword)}${r.homonymNo ? `<sup>${r.homonymNo}</sup>` : ''}</a>`).join('، ');
        return `${head}<p class="lx-ix" lang="${lang}" dir="${dirOf(lang)}"><span class="lx-ixw">${e(it.text)}</span> ${refs}</p>`;
      }).join('\n');
      const href = `index-${lang}.xhtml`;
      addPage(href, name, `<section epub:type="index"><h1>${e(name)}</h1>${body}</section>`);
      toc.push({ href, label: name });
    });
  }

  // Navigation document
  const li = (t: { href: string; label: string; sub?: { href: string; label: string }[] }): string =>
    `<li><a href="${t.href}">${e(t.label)}</a>${t.sub ? `<ol>${t.sub.map(li).join('')}</ol>` : ''}</li>`;
  const navId = add('nav.xhtml', page(S.print.toc, `<nav epub:type="toc" id="toc"><h1>${e(S.print.toc)}</h1><ol>${toc.map(li).join('')}</ol></nav>`), 'application/xhtml+xml', 'nav');
  spine.splice(fm.titlePage ? 1 : 0, 0, navId);

  const isbn = fm.isbn && isValidIsbn(fm.isbn) ? fm.isbn.replace(/[\s-]/g, '') : '';
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${src}" dir="${dir}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">${isbn ? `urn:isbn:${isbn}` : `urn:uuid:${newId()}`}</dc:identifier>
<dc:title>${e(title)}</dc:title>
<dc:language>${src}</dc:language>${targets.map((l) => `\n<dc:language>${l}</dc:language>`).join('')}
${fm.authors ? `<dc:creator>${e(fm.authors)}</dc:creator>` : ''}
${fm.publisher ? `<dc:publisher>${e(fm.publisher)}</dc:publisher>` : ''}
${fm.year ? `<dc:date>${e(fm.year)}</dc:date>` : ''}
<meta property="dcterms:modified">${modified}</meta>
</metadata>
<manifest>
${manifest.join('\n')}
</manifest>
<spine page-progression-direction="${dir}">
${spine.map((id) => `<itemref idref="${id}"/>`).join('\n')}
</spine>
</package>`;

  const zip: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`),
    'OEBPS/content.opf': strToU8(opf),
    ...files,
  };
  return zipSync(zip, { level: 6 });
}
