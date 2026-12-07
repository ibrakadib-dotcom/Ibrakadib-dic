/** Recently opened projects, stored in the user's app-data folder. */
import { app } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RecentProject } from '@shared/api';

const file = () => join(app.getPath('userData'), 'recent-projects.json');
const MAX = 12;

export function readRecent(): RecentProject[] {
  try {
    const list = JSON.parse(readFileSync(file(), 'utf8')) as RecentProject[];
    return list.filter((r) => existsSync(r.path));
  } catch {
    return [];
  }
}

export function pushRecent(path: string, title: string): void {
  const list = [{ path, title, openedAt: new Date().toISOString() }, ...readRecent().filter((r) => r.path !== path)].slice(0, MAX);
  try { writeFileSync(file(), JSON.stringify(list, null, 2)); } catch { /* not fatal */ }
  app.addRecentDocument(path);
}
