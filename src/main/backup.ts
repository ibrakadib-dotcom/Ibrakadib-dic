/**
 * Periodic backups. Every ten minutes, if the project changed since the last
 * backup, a consistent copy is written to the user's data folder:
 *   <userData>/backups/<project name>-<id>/<timestamp>[__label].lexproj
 * The newest 30 automatic backups are kept; named backups (made by the user) are never removed.
 */
import { app } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';
import type { Project } from './db/Project';
import type { BackupInfo } from '@shared/api';

export const BACKUP_EVERY_MS = 10 * 60 * 1000;
export const KEEP_AUTO = 30;

const safe = (s: string) => s.replace(/[\\/:*?"<>|_]+/g, ' ').trim().slice(0, 60);

export function backupDir(p: Project): string {
  const id = createHash('sha256').update(p.uid).digest('hex').slice(0, 8);
  const dir = join(app.getPath('userData'), 'backups', `${safe(basename(p.path, '.lexproj')) || 'project'}-${id}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

const stamp = (d = new Date()) => d.toISOString().replace(/[:.]/g, '-');

export function listBackups(p: Project): BackupInfo[] {
  const dir = backupDir(p);
  return readdirSync(dir).filter((f) => f.endsWith('.lexproj')).map((f) => {
    const name = f.slice(0, -8);
    const [ts, label = ''] = name.split('__');
    const iso = ts.replace(/^(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, '$1:$2:$3.$4Z');
    return { file: join(dir, f), ts: iso, label, size: statSync(join(dir, f)).size };
  }).sort((a, b) => b.ts.localeCompare(a.ts));
}

const lastBacked = new Map<string, number>();

export function backupNow(p: Project, label = ''): BackupInfo {
  const dir = backupDir(p);
  const file = join(dir, `${stamp()}${label ? `__${safe(label)}` : ''}.lexproj`);
  p.backupTo(file);
  lastBacked.set(p.path, p.lastChangeId());
  // Retention: only automatic (unlabelled) backups are pruned.
  const auto = listBackups(p).filter((b) => !b.label);
  for (const b of auto.slice(KEEP_AUTO)) rmSync(b.file, { force: true });
  return listBackups(p).find((b) => b.file === file)!;
}

/** Called on a timer and when a project is closed: back up only if something changed. */
export function backupIfChanged(p: Project): BackupInfo | null {
  const cur = p.lastChangeId();
  const last = lastBacked.get(p.path);
  if (last !== undefined) return cur > last ? backupNow(p) : null;
  // First check since the project was opened: back up unless a recent backup exists (or it is empty).
  const newest = listBackups(p).find((b) => !b.label);
  if (cur > 0 && (!newest || Date.now() - Date.parse(newest.ts) > BACKUP_EVERY_MS)) return backupNow(p);
  lastBacked.set(p.path, cur);
  return null;
}

/** Replace a project file with a backup (the project must be closed); the current file is backed up first by the caller. */
export function restoreFile(backup: string, target: string): void {
  if (!existsSync(backup)) throw new Error('Backup not found');
  for (const suffix of ['-wal', '-shm']) rmSync(target + suffix, { force: true });
  copyFileSync(backup, target);
}
