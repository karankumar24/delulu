// delulu handoff: saves this session for the next one. The agent sends its note on standard input, so
// one call saves everything and no draft is left lying around. Each session has one save, a folder that
// appears whole or not at all. Handing off again updates it, and the version before is kept inside it.
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { repoKey } from '../transcript/repo-key';
import { clockNow, handoffLabel } from './dates';
import { isProgram } from './entry';
import type { Extraction } from './extract';
import { ERROR_CHARS, NOTE_BYTES, ROWS } from './limits';
import { handoffName, nameWords } from './name';
import { clipText } from './redact';
import { resolveLog, sessionFolder } from './resolve-log';
import { sessionInput } from './session';
import { projectRoot, projectSaves, projectStore } from './store';
import type { HandoffInput } from './write';
import { imageFiles, noteIn, renderHandoff, renderRecord, unfinished } from './write';

const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};

/** A summary this much shorter than the one it would replace is more likely only what is new. */
const isThin = (note: string, old: string): boolean => Buffer.byteLength(old) > 1000 && Buffer.byteLength(note) < Buffer.byteLength(old) / 2;

/** The first rows of a list, and how many were left out. */
const some = (rows: string[]): string[] => (rows.length <= ROWS ? rows : [...rows.slice(0, ROWS), `(and ${rows.length - ROWS} more)`]);

function fail(message: string): void {
  process.stdout.write(`delulu handoff: ${message}\n`);
  process.exitCode = 1;
}

/** The note on standard input. A terminal, or no input at all, is an empty note. */
function noteFromInput(): string {
  if (process.stdin.isTTY) return '';
  try { return readFileSync(0, 'utf8').trim(); } catch { return ''; }
}

function main(): void {
  const argv = process.argv.slice(2);
  const flag = (name: string) => { const k = argv.lastIndexOf(name); return k >= 0 ? argv[k + 1] : undefined; };
  const given = argv.filter((a, k) => !a.startsWith('--') && !/^--(?:repo|log)$/.test(argv[k - 1] ?? '')).join(' ').trim();
  const where = flag('--repo') ?? process.cwd();
  let from: string;
  try { from = repoKey(where); } catch { return fail(`not a readable folder: ${where.slice(0, ERROR_CHARS)}. Nothing was saved.`); }
  const log = flag('--log') ?? resolveLog(from, where, given);
  if (!log || !existsSync(log)) return fail("could not find this session's transcript. Nothing was saved. Run it again with --log <path to the session .jsonl>.");
  let note = noteFromInput();
  // Not the shell's folder: it may have moved since, into a subfolder or another repo.
  const home = sessionFolder(log, readFileSync(log, 'utf8'));
  const root = projectRoot(home && existsSync(home) ? realpathSync(home) : from);
  const size = Buffer.byteLength(note);
  if (size > NOTE_BYTES) return fail(`not saved yet: the summary is ${size.toLocaleString('en')} bytes, and the next session loads all of it. Cut it to 12,000 and save again.`);
  const saves = projectSaves(root);
  const session = sessionInput(log, root, from, saves);
  const { ex, redact } = session;
  if (!ex.turns.some((t) => t.kind === 'said' || t.kind === 'asked')) return fail('this session has no messages from the user yet, so there is nothing to hand off. Nothing was saved.');

  // An agent told to wait can still forget to, so the save checks for itself.
  const running = unfinished(ex, redact);
  const base = projectStore(root);
  const held = join(base, `.held-${basename(log, '.jsonl')}.md`);
  if (running.length && !argv.includes('--now')) {
    // Kept, so saving anyway does not cost writing it all again.
    if (note) { openStore(base); writeFileSync(held, note, { mode: 0o600 }); }
    return fail(['not saved yet, because this work has not finished:', ...some(running), '',
      'Tell the user, wait for it to finish, take in what it found, then write the summary again and save.',
      'Add --now only for work that is meant to keep running, such as a dev server, or when the user says to save without waiting. The summary you sent is kept for that: send --now and the name, and no summary.'].join('\n'));
  }
  if (!note) { try { note = readFileSync(held, 'utf8'); } catch { /* none kept */ } }

  // Handing off again from the same session updates its save.
  const mine = () => projectSaves(root).find((s) => s.session === basename(log, '.jsonl') && s.dir.startsWith(base));
  const before = mine();
  const old = before ? noteIn(readFileSync(before.file, 'utf8')) : '';
  const kept = !!old && !note;
  if (kept) note = `Written ${clockNow(new Date(before!.created))}. What came after is only in the messages below.\n\n${old.replace(/^Written [^\n]*\. What came after is only in the messages below\.\n+/, '')}`;
  else if (old && argv.includes('--add')) {
    note = `### Added ${clockNow(new Date())}, after the summary below. Where they differ, this is right\n${note}\n\n### The summary before that\n${old}`;
    const both = Buffer.byteLength(note);
    if (both > NOTE_BYTES) return fail(`not saved yet: with this added the summary is ${both.toLocaleString('en')} bytes, and the next session loads all of it. Send the whole summary again, old and new in one, in 12,000.`);
  } else if (isThin(note, old) && !argv.includes('--replace')) {
    openStore(base);
    writeFileSync(held, note, { mode: 0o600 });
    return fail([`not saved yet: this session already has a handoff${before!.name ? `, ${before!.name}` : ''}, and this summary is much shorter than the one in it, which it would replace.`,
      'Send the whole summary again, old and new in one. Or send the same command with no summary and --add after the name to put this one on top of the old, or --replace if the short one is all that is needed.'].join('\n'));
  }

  const cleaned = handoffName(redact(given));
  openStore(base);
  const draft = mkdtempSync(join(base, '.saving-'));
  const missed = writeImages(draft, ex);
  // Two windows can save at once. The name and the time are settled one save at a time.
  const { name, folder, now, updated } = oneAtATime(base, () => {
    const saves = projectSaves(root);
    const last = mine();
    // Never earlier than the last save, or a clock set back would make this one look old.
    const at = new Date(Math.max(new Date().getTime(), (saves.find((s) => s.dir.startsWith(base))?.created ?? 0) + 1));
    const taken = new Set(saves.filter((s) => s.session !== basename(log, '.jsonl')).map((s) => s.name));
    // An updated handoff keeps the name the user already knows.
    let unique = last?.name ?? cleaned;
    for (let n = 2; !last?.name && cleaned && taken.has(nameWords(unique)); n++) unique = `${cleaned} ${n}`;
    const input: HandoffInput = { ...session, savedAt: at, ...(unique ? { name: unique } : {}), ...(note ? { note } : {}) };
    writeFileSync(join(draft, 'handoff.md'), renderHandoff(input), { mode: 0o600 });
    writeFileSync(join(draft, 'messages.md'), renderRecord(input), { mode: 0o600 });
    if (last) { update(last.dir, draft, last.created); return { name: unique, folder: last.folder, now: at, updated: true }; }
    let to = stamp(at);
    for (let n = 2; existsSync(join(base, to)); n++) to = `${stamp(at)}-${n}`;
    renameSync(draft, join(base, to));
    return { name: unique, folder: to, now: at, updated: false };
  });

  rmSync(held, { force: true });
  // The first line stays the same for both: it is how a transcript shows that a save finished.
  const lines = [`delulu saved this session: ${name || handoffLabel(folder, now)}`];
  if (updated) lines.push('This updated the handoff this session already had. The version before is kept inside it.');
  lines.push(name ? `To carry on: /clear here, or a new session in any folder, then /delulu:resume ${name}` : 'To carry on: /clear here, or a new session in this folder, then /delulu:resume');
  if (kept) lines.push('No new summary was sent, so it keeps the one it had, with the newest messages and git.');
  if (!note) lines.push('No summary was written, so the next session gets the user\'s messages without one. Send the summary on standard input to add it.');
  if (running.length) lines.push('Still running, and not in this save when it finishes:', ...some(running));
  if (ex.scheduled.length) lines.push('Still scheduled:', ...some(ex.scheduled.map((s) => `- ${clipText(s.what, 160, redact)}`)));
  if (ex.unreadable.length) lines.push(`${ex.unreadable.length} line(s) of the transcript could not be read.`);
  if (missed) lines.push(`${missed} image(s) could not be saved.`);
  process.stdout.write(`${lines.join('\n')}\n`);
}

/** Puts a new version in a save's folder. The version before is set aside first, and the handoff itself goes
 * in last, so stopping halfway leaves the old one loading. */
function update(dir: string, draft: string, savedAt: number): void {
  const earlier = join(dir, 'earlier');
  mkdirSync(earlier, { recursive: true, mode: 0o700 });
  let to = stamp(new Date(savedAt));
  for (let n = 2; existsSync(join(earlier, `${to}.md`)); n++) to = `${stamp(new Date(savedAt))}-${n}`;
  copyFileSync(join(dir, 'handoff.md'), join(earlier, `${to}.md`));
  if (existsSync(join(draft, 'images'))) {
    mkdirSync(join(dir, 'images'), { recursive: true, mode: 0o700 });
    for (const f of readdirSync(join(draft, 'images'))) renameSync(join(draft, 'images', f), join(dir, 'images', f));
  }
  for (const f of ['messages.md', 'handoff.md']) renameSync(join(draft, f), join(dir, f));
  rmSync(draft, { recursive: true, force: true });
}

/** Makes the project's folder in the store, for its owner only. */
function openStore(base: string): void {
  mkdirSync(base, { recursive: true, mode: 0o700 });
  chmodSync(dirname(base), 0o700);
}

/** Runs `work` while no other save of this project does. A lock left by a save that died is taken over. */
function oneAtATime<T>(base: string, work: () => T): T {
  const lock = join(base, '.lock');
  for (let k = 0; ; k++) {
    try { mkdirSync(lock); break; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      let age = 0;
      try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; }
      if (age > 10_000 || k > 600) { try { rmdirSync(lock); } catch { /* another save took it */ } }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return work(); } finally { try { rmdirSync(lock); } catch { /* already gone */ } }
}

/** Saves the images the user sent beside the handoff, under the names the record points to. */
function writeImages(folder: string, ex: Extraction): number {
  let missed = 0;
  const names = imageFiles(ex);
  for (const t of ex.turns) {
    if (t.kind !== 'said' || !t.images?.length) continue;
    t.images.forEach((im, k) => {
      try {
        mkdirSync(join(folder, 'images'), { recursive: true, mode: 0o700 });
        writeFileSync(join(folder, 'images', names.get(t.line)?.[k] ?? `image-${t.line}-${k + 1}`), Buffer.from(im.data, 'base64'), { mode: 0o600 });
      } catch { missed++; }
    });
  }
  return missed;
}

try {
  if (isProgram(import.meta.url)) main();
} catch (e) {
  fail(`could not save (${e instanceof Error ? e.message.slice(0, ERROR_CHARS) : 'unknown error'}). Earlier saves are untouched.`);
}
