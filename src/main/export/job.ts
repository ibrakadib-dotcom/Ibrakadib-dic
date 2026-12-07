/** Builds an export job (entries + settings) from the open project. */
import type { ExportOptions, PrintJob } from '@shared/layout/job';
import type { MediaInfo } from '@shared/types';
import type { Project } from '../db/Project';

export function buildJob(project: Project, options: ExportOptions): PrintJob {
  let entries = project.loadAllEntries();
  if (options.chapters.length) {
    const set = new Set(options.chapters);
    entries = entries.filter((e) => set.has(e.chapter ?? ''));
  }
  if (options.approvedOnly) entries = entries.filter((e) => e.status === 'approved');
  const media: MediaInfo[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    for (const img of e.images) {
      if (seen.has(img.mediaId)) continue;
      seen.add(img.mediaId);
      const m = project.mediaInfo(img.mediaId);
      if (m) media.push(m);
    }
  }
  const layout = project.layout;
  return {
    settings: project.settings,
    fields: project.listFields(),
    layout: { ...layout, pdf: { bleed: options.bleed, cropMarks: options.cropMarks } },
    frontMatter: project.frontMatter,
    entries,
    media,
    fonts: project.listFonts(),
    cover: options.format === 'cover' ? { ...project.cover, cropMarks: options.cropMarks, bleed: options.bleed } : project.cover,
    options,
  };
}
