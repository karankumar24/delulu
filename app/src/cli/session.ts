// What code can read about a session for itself: its transcript and git. Save uses it with the agent's
// summary, and resume without one to rebuild a session nobody saved.
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { git, uncommitted } from '../transcript/git';
import { extractSession } from './extract';
import { makeRedactor } from './redact';
import type { HandoffInput } from './write';

/** `from` is the folder git is asked in. */
export function sessionInput(log: string, root: string, from: string, saves: { session?: string }[]): Omit<HandoffInput, 'savedAt' | 'folder'> {
  // A continued chat leaves out what its parent saved, so only a parent whose save is still here counts.
  const kept = new Set(saves.map((s) => s.session));
  let siblings: string[] = [];
  try { siblings = readdirSync(dirname(log)).filter((f) => f.endsWith('.jsonl') && kept.has(basename(f, '.jsonl'))).map((f) => join(dirname(log), f)); } catch { /* no siblings */ }
  const ex = extractSession(log, { siblings });
  const typed = ex.turns.flatMap((t) => (t.kind === 'said' ? [...t.text.matchAll(/(?<![\w.+-])[\w.+-]{1,128}@[\w-]{1,63}\.[\w.-]{1,190}/g)].map((m) => m[0].replace(/[.-]+$/, '')) : []));
  const email = git(from, ['config', 'user.email']);
  const commit = git(from, ['rev-parse', '--short', 'HEAD']);
  const branch = git(from, ['symbolic-ref', '-q', '--short', 'HEAD']) || (commit ? `detached at ${commit}` : undefined);
  const since = ex.startedAt ? git(from, ['log', `--since=${ex.startedAt}`, ...(email ? [`--author=${email}`] : []), '--format=%h%x09%s', '-n', '50']) : undefined;
  const commits = (since ?? '').split('\n').filter(Boolean).map((l) => { const [sha, ...rest] = l.split('\t'); return { sha, subject: rest.join('\t') }; });
  return { project: basename(root), root, transcript: log.replace(homedir(), '~'), ex, redact: makeRedactor({ ownEmail: email, typedEmails: typed }),
    ...(commit ? { repo: { folder: from, branch, commit, uncommitted: uncommitted(from), commits } } : {}) };
}

