/** Draws a cover wrap (scoped CSS, scaled to a given width). */
import { useId, useMemo } from 'react';
import { coverCss, coverGeometry, coverHtml, type CoverSettings, type CoverText } from '@shared/layout/cover';
import { mediaUrl } from '@shared/layout/entryHtml';

const MM = 96 / 25.4;

export function CoverView({ cover, page, pages, text, width, frontOnly }: {
  cover: CoverSettings; page: { width: number; height: number }; pages: number; text: CoverText;
  /** Displayed width in px. */
  width: number;
  /** Show only the front panel (template thumbnails). */
  frontOnly?: boolean;
}) {
  const scope = `cv${useId().replace(/[^a-z0-9]/gi, '')}`;
  const g = useMemo(() => coverGeometry(page, { ...cover, cropMarks: frontOnly ? false : cover.cropMarks }, pages), [page, cover, pages, frontOnly]);
  const css = useMemo(() => `.${scope} { ${coverCss(cover, g)} }`, [scope, cover, g]);
  const html = useMemo(() => coverHtml(cover, g, text, mediaUrl), [cover, g, text]);
  // Front panel position inside the sheet (for the thumbnail crop).
  const rtl = text.dir === 'rtl';
  const frontLeft = g.slug + g.bleed + (rtl ? 0 : g.trimW + g.spine);
  const viewW = frontOnly ? g.trimW : g.sheetW;
  const viewH = frontOnly ? g.trimH : g.sheetH;
  const k = width / (viewW * MM);
  return (
    <div className={`cover-view ${scope}`} style={{ width, height: viewH * MM * k }}>
      <style>{css}</style>
      <div className="cover-scaled" style={{
        transform: `scale(${k})`,
        left: frontOnly ? -frontLeft * MM * k : 0,
        top: frontOnly ? -(g.slug + g.bleed) * MM * k : 0,
      }} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
