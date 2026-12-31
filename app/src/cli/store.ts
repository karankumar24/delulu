// Where saves live and in what order. They sit in one private folder in the user's home, not in the
// project: a save inside a project can be committed, uploaded, deleted with its worktree, or written to
// whatever subfolder the shell was in. Saves made before that are still read from `.delulu-handoff/`.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { git } from '../transcript/git';
import { checkouts, repoKey } from '../transcript/repo-key';
import { nameInTitle, nameWords } from './name';

const STAMPED = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-(\d+))?$/;
const OLD_FOLDER = '.delulu-handoff';

export const storeHome = (): string => process.env.DELULU_HOME?.trim() || join(homedir(), '.delulu');

export interface Saved {
  folder: string;
  /** The folder's full path, and the handoff in it. */
  dir: string;
  file: string;
  created: number;
  project: string;
  name?: string;
  /** The session that saved it. */
  session?: string;
}

/** The project a folder belongs to: the repo's main checkout, so its worktrees share one set of saves. */
export function projectRoot(dir: string): string {
  const here = repoKey(dir);
  const main = (git(here, ['worktree', 'list', '--porcelain']) ?? '').match(/^worktree (.+)$/m)?.[1];
  return main && existsSync(main) ? repoKey(main) : here;
}

/** One folder per project. The hash keeps two projects apart when only punctuation differs in their paths. */
export function projectStore(root: string): string {
  const slug = basename(root).normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40);
  return join(storeHome(), `${slug}-${createHash('sha256').update(root).digest('hex').slice(0, 8)}`);
}

/** The line that dates a handoff, in UTC. */
export const savedLine = (at: Date): string => `Saved: ${at.toISOString()}`;

/** The handoff's own time, or for an older one its folder name read as local time. A copied folder gets
 * a new creation date, which once made a five-day-old handoff load as the latest. */
function savedTime(folder: string, head: string): number {
  const own = Date.parse(head.match(/^Saved: (\S+)$/m)?.[1] ?? '');
  if (!Number.isNaN(own)) return own;
  const [, y, mo, d, h, mi, s] = (folder.match(STAMPED) ?? []).map(Number);
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

function savesIn(base: string, project: string): Saved[] {
  let names: string[];
  try { names = readdirSync(base); } catch { return []; }
  return names.flatMap((folder) => {
    const dir = join(base, folder);
    const file = join(dir, 'handoff.md');
    if (!STAMPED.test(folder) || !existsSync(file)) return [];
    let head = '';
    try { head = readFileSync(file, 'utf8').slice(0, 2000); } catch { /* unreadable: its folder still dates it */ }
    const session = head.match(/^Transcript: .*?([^/\s]+)\.jsonl/m)?.[1];
    const name = nameWords(nameInTitle(head) ?? '');
    return [{ folder, dir, file, created: savedTime(folder, head), project: head.match(/^Project: (.+)$/m)?.[1] ?? project,
      ...(name ? { name } : {}), ...(session ? { session } : {}) }];
  });
}

const newestFirst = (a: Saved, b: Saved): number => b.created - a.created || b.folder.localeCompare(a.folder, 'en', { numeric: true });

/** Every save of a project, newest first, the ones still in its old folders included. */
export function projectSaves(root: string): Saved[] {
  return [projectStore(root), ...checkouts(root).map((t) => join(t, OLD_FOLDER))].flatMap((b) => savesIn(b, root)).sort(newestFirst);
}

/** Every save of every project in the store, newest first. */
export function allSaves(): Saved[] {
  let projects: string[];
  try { projects = readdirSync(storeHome()); } catch { return []; }
  return projects.flatMap((p) => savesIn(join(storeHome(), p), p)).sort(newestFirst);
}
