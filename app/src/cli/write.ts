// Two files per save. `handoff.md` is what the next session loads: short, so it always arrives whole.
// `messages.md` is the record beside it: every message of the user word for word, answers, helpers and
// commits, searched when needed and never loaded. Everything is redacted before it is shortened.
import { homedir } from 'node:os';
import { fullDay } from './dates';
import { clipText } from './redact';
import type { Extraction, Helper, Question } from './extract';
import { savedLine } from './store';

export interface HandoffInput {
  project: string;
  /** The project's folder, which every save of it is filed under. */
  root: string;
  /** What the saving agent called this session, already cleaned. Handoffs without one go by their date. */
  name?: string;
  savedAt: Date;
  transcript: string;
  ex: Extraction;
  /** The agent's summary, written when saving. Nothing checks it. */
  note?: string;
  /** Git where the session was working. Missing outside a repo. */
  repo?: { folder: string; branch?: string; commit?: string; uncommitted?: number; commits: { sha: string; subject: string }[] };
  redact: (t: string) => string;
  /** Nothing is being saved: a rebuilt handoff has no record or images beside it, and its git is today's. */
  rebuilt?: true;
}

const ENDING: Record<NonNullable<Extraction['ended']>['kind'], string> = {
  limit: 'on a usage limit', 'app-error': 'on an app error', safeguard: "on a request the model's safeguards blocked", 'mid-action': 'in the middle of an action',
};

const section = (name: string, body: string) => `## ${name}\n${body}`;
// Control characters (a stray null byte, terminal colour codes) make tools read the file as binary.
const page = (parts: string[]) => `${parts.filter(Boolean).join('\n\n')}\n`.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

/** The user's own words that load with the handoff, newest first, as many as the room left allows: a long
 * session's last few hours, or all of a short one. Longer each when no summary stands in for the rest. */
const WITH_SUMMARY = { chars: 500, reply: 0 };
const WITHOUT = { chars: 1200, reply: 4000 };
const HANDOFF_BYTES = 16_000;
/** With no summary, code gathers what would have been in one: where things stood, and what was said about it. */
const NO_NOTE_BYTES = 18_500;
const GATHERED = { recaps: 3000, recap: 350, compacted: 4500, replies: 5000, reply: 1300 };

/** However long the summary, the last few messages load too. */
const LEAST_MESSAGES = 5;

const SUMMARY = "Last agent's summary (not checked, so confirm anything it calls done, committed or pushed with git)";
const NO_SUMMARY = 'No summary was written when this was saved.';

/** The summary in a saved handoff, or nothing when none was written. */
export function noteIn(handoff: string): string {
  const at = handoff.indexOf(`## ${SUMMARY}\n`);
  if (at < 0) return '';
  const rest = handoff.slice(at + SUMMARY.length + 4);
  // The sections that can follow it, by name: code in a summary can hold a line that looks like a heading.
  const end = rest.search(/\n\n## (?:Still running when saved|Repo when saved|Last exchange|The user's last messages, newest first)\n/);
  const note = (end < 0 ? rest : rest.slice(0, end)).trim();
  return note.startsWith(NO_SUMMARY) ? '' : note;
}

/** What the next session loads. */
export function renderHandoff(i: HandoffInput): string {
  const { ex, redact } = i;
  const note = i.note?.trim();
  const parts = [topLines(i), section(SUMMARY, note ? nest(redact(note)) : NO_SUMMARY)];
  const running = [...unfinished(ex, redact), ...ex.scheduled.map((s) => `- Scheduled: ${redact(s.what)}`)];
  if (running.length) parts.push(section('Still running when saved', running.join('\n')));
  if (i.repo) parts.push(section(i.rebuilt ? 'Repo now' : 'Repo when saved', repoPart(i, i.repo, 0)));
  const show = note ? WITH_SUMMARY : WITHOUT;
  const last = lastExchange(ex, redact, show.reply);
  if (last) parts.push(section('Last exchange', last));
  const said = messageLines(withoutFiles(i), redact, false);
  const size = (of: string[]) => of.reduce((n, p) => n + Buffer.byteLength(p) + 2, 0);
  if (!note) parts.push(...gathered(ex, redact, NO_NOTE_BYTES - size(parts) - size(said.map((m) => clipText(m, show.chars, (t) => t))) - 300));
  const shown: string[] = [];
  let room = (note ? HANDOFF_BYTES : NO_NOTE_BYTES) - parts.reduce((n, p) => n + Buffer.byteLength(p), 0);
  for (const m of said) {
    const cut = clipText(m, show.chars, (t) => t);
    room -= Buffer.byteLength(cut) + 2;
    if (room < 0 && shown.length >= LEAST_MESSAGES) break;
    shown.push(cut);
  }
  const left = said.length - shown.length;
  if (shown.length) parts.push(section("The user's last messages, newest first", `${shown.join('\n\n')}${left > 0 ? `\n\n(${left} earlier ${left === 1 ? 'one is' : 'ones are'} in ${i.rebuilt ? 'the transcript' : 'messages.md'})` : ''}`));
  return page(parts);
}

/** A rebuilt handoff saves no images, so its messages point at none. */
const withoutFiles = ({ ex, rebuilt }: HandoffInput): Extraction => (rebuilt ? { ...ex, turns: ex.turns.map((t) => (t.kind === 'said' && t.images ? { ...t, images: undefined, imagesUnsaved: t.images.length } : t)) } : ex);

/** What stands in for a summary nobody wrote, newest first: the app's recap of each turn, the last /compact
 * summary, and the agent's fuller replies, which also get the room a short list of messages leaves. */
function gathered(ex: Extraction, redact: (t: string) => string, free: number): string[] {
  const upTo = (items: string[], bytes: number): string[] => {
    const out: string[] = [];
    for (const t of items) { bytes -= Buffer.byteLength(t) + 2; if (bytes < 0) break; out.push(t); }
    return out;
  };
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
  const recaps = upTo([...new Set([...ex.recaps].reverse().map((r) => `- ${clipText(flat(r.text), GATHERED.recap, redact)}`))], GATHERED.recaps);
  const compacted = ex.compacted ? compactParts(ex.compacted, redact) : '';
  // The last one is in the last exchange. Shorter ones are remarks between steps.
  const replies = upTo(ex.replies.slice(0, -1).filter((r) => r.text.length > 600).reverse().map((r) => `- ${indent(clipText(r.text, GATHERED.reply, redact))}`),
    Math.max(compacted ? GATHERED.replies / 2 : GATHERED.replies, free - Buffer.byteLength(recaps.join('\n') + compacted)));
  return [recaps.length ? section('Where things stood as each turn ended, newest first', recaps.join('\n')) : '',
    compacted ? section("From Claude Code's own /compact summary, written earlier in the session", compacted) : '',
    replies.length ? section('What the agent told the user before that, newest first', replies.join('\n\n')) : ''].filter(Boolean);
}

/** A /compact summary lists files and every message too. What was asked, what went wrong and what was left
 * are the parts nothing else here holds. */
function compactParts(text: string, redact: (t: string) => string): string {
  const body = text.replace(/^[\s\S]*?\bSummary:\s*/, '').replace(/\n+If you need specific details from before compaction[\s\S]*$/, '');
  const parts = body.split(/\n(?=(?:#+ )?\d+\. [A-Z])/);
  const wanted = parts.filter((p) => /^(?:#+ )?\d+\. (?:Primary|Errors|Pending)/.test(p.trim()));
  const from = wanted.length > 1 ? wanted : [body];
  return from.map((p) => nest(clipText(p.trim(), Math.floor(GATHERED.compacted / from.length), redact))).join('\n\n');
}

/** The whole record, for looking things up. */
export function renderRecord(i: HandoffInput): string {
  const { ex, redact } = i;
  return page([topLines(i), i.repo ? section('Repo when saved', repoPart(i, i.repo, i.repo.commits.length)) : '',
    section('Subagents and background tasks', helperLines(ex, redact) || 'None.'),
    section("The user's messages, newest first", messageLines(withoutFiles(i), redact, true).join('\n\n') || 'None.'),
    section('What the agent told the user, newest first', agentLines(ex, redact) || 'None.')]);
}

/** The agent's own replies, which hold what the user never typed: what was found, built and shipped. Its
 * one-line remarks between steps are left out. */
function agentLines(ex: Extraction, redact: (t: string) => string): string {
  return [...ex.replies].reverse().filter((r) => r.text.length > 200).map((r) => `- ${indent(redact(r.text))}`).join('\n\n');
}

function topLines(i: HandoffInput): string {
  const { ex, redact } = i;
  const top = [`# ${i.name ? `${i.name} · ` : ''}${i.project} handoff · saved ${fullDay(i.savedAt)}`, `Transcript: ${i.transcript} (the whole session, while Claude Code keeps it)`, savedLine(i.savedAt), `Project: ${i.root}`];
  if (ex.copied) top.push('This chat was reopened from an earlier one. What came before that one was saved is in its own handoff, not repeated here.');
  if (ex.ended) top.push(`The session ended ${ENDING[ex.ended.kind]}: ${redact(ex.ended.text).replace(/:\s*$/, '')}`);
  const lost = [...ex.unplaced, ...ex.unreadable].sort((a, b) => a - b);
  if (lost.length) top.push(`delulu could not read ${lost.length} entr${lost.length === 1 ? 'y' : 'ies'} of the transcript (line${lost.length === 1 ? '' : 's'} ${lost.slice(0, 20).join(', ')}${lost.length > 20 ? ', …' : ''}); a message may be missing there.`);
  return top.join('\n');
}

function repoPart(i: HandoffInput, r: NonNullable<HandoffInput['repo']>, listed: number): string {
  const dirty = r.uncommitted === undefined ? 'uncommitted files unknown' : r.uncommitted === 0 ? 'no uncommitted files'
    : `${r.uncommitted} uncommitted file${r.uncommitted === 1 ? '' : 's'}`;
  const lines = [`Branch \`${i.redact(r.branch ?? 'unknown')}\` at \`${r.commit ?? 'unknown'}\`, ${dirty}`];
  if (r.folder !== i.root) lines.push(`In: ${r.folder}`);
  if (listed) lines.push('Commits this session:', ...r.commits.slice(0, listed).map((c) => `- \`${c.sha}\` ${i.redact(c.subject)}`));
  else if (r.commits.length) lines.push(`${r.commits.length}${r.commits.length === 50 ? ' or more' : ''} commit${r.commits.length === 1 ? '' : 's'} this session, the last: ${i.redact(r.commits[0].subject)}`);
  for (const pr of i.ex.prs) lines.push(`Pull request #${pr.number} in ${pr.repo}: ${pr.url}`);
  return lines.join('\n');
}

/** The agent's last reply before the save, and anything the user typed after the save command. A
 * summary covers the reply, so then it is left out. */
function lastExchange(ex: Extraction, redact: (t: string) => string, chars: number): string {
  // A save can span several records: the command or skill, then the capture call. It begins at the
  // first of them after the user's last message; what the agent says while saving is not the exchange.
  const lastSave = ex.saves.at(-1) ?? Infinity;
  const spoke = ex.turns.filter((t) => t.kind === 'said' && t.line < lastSave && !t.text.startsWith('/delulu:handoff')).reduce((m, t) => Math.max(m, t.line), 0);
  const save = Math.min(lastSave, ...ex.saves.filter((l) => l > spoke));
  const reply = ex.replies.filter((r) => r.line < save).at(-1);
  const command = ex.turns.find((t) => t.kind === 'said' && t.line === save && t.text.startsWith('/delulu:handoff'));
  const added = command?.kind === 'said' ? command.text.replace(/^\/delulu:handoff\s*/, '') : '';
  const lines: string[] = [];
  if (reply && chars) {
    const text = clipText(reply.text, chars, redact);
    lines.push(`The agent's last reply:\n${nest(text)}${text.endsWith('…') ? ` (the rest is at line ${reply.line} of the transcript)` : ''}`);
  }
  if (added) lines.push(`When saving, the user added: ${redact(added)}`);
  return lines.join('\n\n');
}

const RECOMMENDED = /\s*\(Recommended\)\s*$/i;
const OUTCOME: Record<Exclude<Question['answer']['outcome'], 'answered'>, string> = {
  'app-closed': 'the app closed before an answer', declined: 'declined to answer', unanswered: 'closed without answering',
  open: 'still open when saved', failed: 'no answer was recorded', unread: 'no answer was recorded',
};

/** A pick keeps its option's meaning only when the label is too short to carry it (3 words or fewer). */
function answerText(q: Question, redact: (t: string) => string): string {
  const a = q.answer;
  if (a.outcome !== 'answered') return OUTCOME[a.outcome].replace(/^./, (c) => c.toUpperCase());
  const items = a.items.map((it) => {
    if (!it.picked) return `wrote: ${redact(it.text)}`;
    const label = it.text.replace(RECOMMENDED, '');
    if (label !== it.text) return `took the agent's recommendation "${redact(label)}"`;
    const desc = q.options.find((o) => o.label === it.text)?.description;
    return `picked "${redact(label)}"${desc && label.split(/\s+/).length <= 3 ? ` (${redact(desc)})` : ''}`;
  });
  return `The user ${items.join('; ')}${a.notes ? ` · notes: ${redact(a.notes)}` : ''}`;
}

function imageExt(mediaType: string): string {
  const sub = (mediaType.toLowerCase().split('/')[1] ?? '').split('+')[0].replace(/[^a-z0-9]/g, '');
  return sub === 'jpeg' ? 'jpg' : sub || 'img';
}

const KIND: Record<Helper['kind'], string> = { agent: 'Subagent', command: 'Background command', workflow: 'Workflow' };
const STATE: Record<Helper['ended'], string> = {
  finished: 'finished', failed: 'failed', stopped: 'stopped', running: 'still running when saved',
  'no record': 'lost track of when the app restarted', 'not started': 'never started',
};
const FILLER = /^(?:done|finished|completed?|ok)[.!]?$|^I(?:'ve| have) (?:completed|finished)\b|^here(?: is|'s) (?:the|my) (?:report|summary|findings)\b|^[-*_]{3,}$/i;

/** The first line of a report that says something: not a heading, not "Done.", not a divider. */
function firstRealLine(report: string): string {
  for (const raw of report.split('\n')) {
    if (raw.trim().startsWith('#')) continue;
    const line = raw.replace(/^[>*\-\s]+/, '').replace(/\*\*/g, '').trim();
    if (line && !FILLER.test(line) && !/^`?[~/.][^\s`]*`?$/.test(line)) return line;
  }
  return '';
}

/** One line per helper, retries of the same one folded into their final outcome. A same-named helper
 * that finished or is still running is its own line, not a retry: its report or state still matters. */
function helperLines(ex: Extraction, redact: (t: string) => string): string {
  // One line per helper: its own words can run over several lines, and a heading in them would read as a section.
  const clip = (t: string, n: number) => clipText(t.replace(/\s+/g, ' ').trim(), n, redact);
  const groups: Helper[][] = [];
  const latest = new Map<string, Helper[]>();
  for (const h of ex.helpers) {
    const k = `${h.kind}:${h.what}`;
    const prev = latest.get(k);
    const last = prev?.[prev.length - 1];
    if (prev && last && last.ended !== 'finished' && last.ended !== 'running') { prev.push(h); continue; }
    const group = [h];
    groups.push(group);
    latest.set(k, group);
  }
  const out = groups.map((tries) => {
    const h = tries[tries.length - 1];
    const earlier = tries.slice(0, -1);
    let line = `- ${KIND[h.kind]} "${redact(h.what)}": ${STATE[h.ended]}`;
    if (h.how && h.ended !== 'finished' && h.ended !== 'running') line += ` (${clip(h.how, 200)})`;
    if (earlier.length) line += ` (after ${earlier.length} ${earlier.every((e) => e.ended === 'failed') ? 'failed' : 'earlier'} tr${earlier.length === 1 ? 'y' : 'ies'})`;
    const first = h.report ? firstRealLine(h.report) : '';
    if (first) line += `. Report starts: "${clip(first, 150)}"`;
    if (h.lastWords) line += ` · last words: "${clip(h.lastWords, 300)}"`;
    if (h.files?.length) line += ` · changed: ${h.files.slice(0, 5).map(redact).join(', ')}${h.files.length > 5 ? ` (+${h.files.length - 5} more)` : ''}`;
    if (h.branch) line += ` · worked on branch \`${h.branch}\``;
    if (h.started?.length) line += ` · started: ${h.started.map(redact).join(', ')}`;
    if (h.transcript) line += ` · ${h.ended === 'finished' ? 'full report' : 'transcript'}: ${h.transcript.replace(homedir(), '~')}`;
    return line;
  });
  for (const s of ex.scheduled) out.push(`- Still scheduled: ${redact(s.what)}`);
  return out.join('\n');
}

/** Helpers and commands still going when the session saved: they finish without this handoff knowing. */
export function unfinished(ex: Extraction, redact: (t: string) => string): string[] {
  return ex.helpers.filter((h) => h.ended === 'running').map((h) => `- ${KIND[h.kind]} "${clipText(h.what.replace(/\s+/g, ' '), 160, redact)}"${h.transcript ? ` · transcript: ${h.transcript.replace(homedir(), '~')}` : ''}`);
}

/** Where each image the user sent is saved beside the handoff, numbered in the order they were sent. */
export function imageFiles(ex: Extraction): Map<number, string[]> {
  const files = new Map<number, string[]>();
  let n = 0;
  for (const t of ex.turns) {
    if (t.kind === 'said' && t.images?.length) files.set(t.line, t.images.map((im) => `image-${++n}.${imageExt(im.mediaType)}`));
  }
  return files;
}

/** Keeps a multi-line message inside its list item. Only spacing changes: empty lines in a row become
 * one, and spaces at the ends of lines go. */
const indent = (text: string) => text.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n')
  .split('\n').map((l, k) => (k === 0 || !l ? l : `  ${l}`)).join('\n');

/** Headings in the agent's own text sit one level under the handoff's section that holds them. Code is left alone. */
function nest(text: string): string {
  let code = false;
  const lines = text.split('\n').map((l) => {
    if (/^\s*(?:```|~~~)/.test(l)) code = !code;
    return { l, level: code ? 0 : (l.match(/^(#{1,6}) /)?.[1].length ?? 0) };
  });
  const shift = Math.max(0, 3 - Math.min(7, ...lines.map((x) => x.level || 7)));
  return lines.map(({ l, level }) => (level && shift ? `${'#'.repeat(Math.min(6, level + shift) - level)}${l}` : l)).join('\n');
}

/** Everything the user did, newest first. Their words are never shortened here. */
function messageLines(ex: Extraction, redact: (t: string) => string, whole: boolean): string[] {
  const out: string[] = [];
  const images = imageFiles(ex);
  const at = (names: string[]) => names.map((n) => `images/${n}`).join(', ');
  for (const t of [...ex.turns].reverse()) {
    if (t.kind === 'said') {
      const saving = t.text.match(/^\/delulu:handoff\s*([\s\S]*)$/);
      if (saving && !saving[1].trim()) continue;
      const sent = saving ? '(when saving) ' : t.how === 'queued' ? '(sent while the agent worked) ' : '';
      const body = saving ? saving[1] : t.pasted ? `pasted ${t.pasted.text.split('\n').length} lines from ${t.pasted.source}${whole ? '' : ' (in messages.md)'}, then wrote: ${t.typed ?? ''}${whole ? `\n${t.pasted.text.replace(/^/gm, '> ')}` : ''}` : t.text;
      const files = images.get(t.line) ?? [];
      if (!body.trim() && !files.length && t.imagesUnsaved) { out.push(`- ${sent}Sent ${t.imagesUnsaved === 1 ? 'an image' : `${t.imagesUnsaved} images`}`); continue; }
      // A message that is only an image says so, instead of an empty line with a path after it.
      if (!body.trim() && files.length) { out.push(`- ${sent}Sent ${files.length === 1 ? 'an image' : `${files.length} images`}: ${at(files)}`); continue; }
      out.push(`- ${sent}${indent(redact(body))}${t.maybeApp ? " (may be the app's retry button)" : ''}${files.length ? `\n  ${files.length === 1 ? 'Image' : 'Images'}: ${at(files)}` : ''}`);
    } else if (t.kind === 'asked') {
      for (const q of [...t.questions].reverse()) out.push(`- Asked: "${indent(redact(q.question))}"\n  ${indent(answerText(q, redact))}`);
    } else if (t.kind === 'stopped') out.push(`- ${t.appClosed ? 'The app closed while the agent was working' : 'Stopped the agent'}`);
    else if (t.kind === 'refused') out.push(`- Turned down ${t.tool}${t.what.trim() ? `: ${redact(t.what)}` : ''}`);
    else if (whole) out.push(`- Another session ("${t.from}") sent this, not the user: ${indent(redact(t.text))}`);
  }
  return out;
}
