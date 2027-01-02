// The save /delulu:handoff runs: the agent's note on standard input, one command, one folder out, in the
// user's own store and never in the project.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { projectSlugs } from './resolve-log';
import { projectSaves } from './store';

const BUNDLES = mkdtempSync(join(tmpdir(), 'delulu-save-bundle-'));
const SAVE = join(BUNDLES, 'save.mjs');
beforeAll(async () => {
  await build({ bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent', entryPoints: [resolve(process.cwd(), 'src/cli/save.ts')], outfile: SAVE });
});
afterAll(() => rmSync(BUNDLES, { recursive: true, force: true }));

const made: string[] = [];
let home = '';
afterEach(() => { while (made.length) rmSync(made.pop()!, { recursive: true, force: true }); });
const temp = (n: string) => { const d = realpathSync(mkdtempSync(join(tmpdir(), n))); made.push(d); return d; };
const at = (ms = 0) => new Date(Date.now() + ms).toISOString();
let n = 0;
const user = (text: string, over: object = {}) => ({ type: 'user', uuid: `u-${++n}`, timestamp: at(-60_000), origin: { kind: 'human' }, message: { role: 'user', content: text }, ...over });
const reply = (text: string) => ({ type: 'assistant', uuid: `a-${++n}`, timestamp: at(-50_000), message: { role: 'assistant', content: [{ type: 'text', text }] } });
const saveCall = (name: string, id = 's') => ({ type: 'assistant', uuid: `a-${++n}`, timestamp: at(-40_000), message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: `node "/p/hook/handoff.mjs" "${name}"` } }] } });
const git = (repo: string, ...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@t.io', '-c', 'user.name=t', ...a], { encoding: 'utf8' }).trim();
const write = (file: string, recs: object[]) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `${recs.map((r) => JSON.stringify(r)).join('\n')}\n`); return file; };

function setup(recs: object[]): { repo: string; log: string } {
  home = join(temp('delulu-home-'), 'store');
  const repo = temp('delulu-save-');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 't@t.io');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
  return { repo, log: write(join(temp('delulu-save-log-'), 'aaaaaaaa-1.jsonl'), recs) };
}
const env = (over: NodeJS.ProcessEnv = {}) => { const e: NodeJS.ProcessEnv = { ...process.env, DELULU_HOME: home, ...over }; if (!over.CLAUDE_CODE_SESSION_ID) delete e.CLAUDE_CODE_SESSION_ID; return e; };
const run = (repo: string, log: string, name = '', note = '') => spawnSync('node', [SAVE, ...(name ? [name] : []), '--repo', repo, '--log', log], { encoding: 'utf8', env: env(), input: note });
const saves = (repo: string) => { const was = process.env.DELULU_HOME; process.env.DELULU_HOME = home; try { return projectSaves(repo); } finally { if (was === undefined) delete process.env.DELULU_HOME; else process.env.DELULU_HOME = was; } };
const newest = (repo: string, file = 'handoff.md') => readFileSync(join(saves(repo)[0].dir, file), 'utf8');

describe('save', () => {
  it('writes the summary to load, and beside it the record to search', () => {
    const { repo, log } = setup([user('fix the footer'), reply('Fixed.')]);
    const r = run(repo, log, 'footer fix', 'Footer fixed. Next: ship.\n');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('delulu saved this session: footer fix\nTo carry on: /clear here, or a new session in any folder, then /delulu:resume footer fix\n');
    expect(newest(repo)).toMatch(/^# footer fix · delulu-save-\S+ handoff · saved /);
    expect(newest(repo)).toContain("## Last agent's summary (not checked, so confirm anything it calls done, committed or pushed with git)\nFooter fixed. Next: ship.");
    expect(newest(repo, 'messages.md')).toContain('- fix the footer');
  });

  it('puts nothing in the project, and keeps the store to its owner', () => {
    const { repo, log } = setup([user('go')]);
    run(repo, log, 'footer fix', 'Note.');
    expect(readdirSync(repo)).toEqual(['.git']);
    expect(statSync(home).mode & 0o777).toBe(0o700);
    expect(statSync(saves(repo)[0].file).mode & 0o777).toBe(0o600);
  });

  it('handing off again updates the same handoff, and keeps what it said before', () => {
    const { repo, log } = setup([user('fix the footer')]);
    run(repo, log, 'footer fix', 'Decided: keep Postgres, because of the 3 a.m. outage.');
    const first = saves(repo)[0];
    write(log, [user('fix the footer'), user('and make it blue')]);
    const r = run(repo, log, 'blue footer', 'Postgres stays. The footer is blue now.');
    expect(r.stdout).toBe('delulu saved this session: footer fix\nThis updated the handoff this session already had. The version before is kept inside it.\nTo carry on: /clear here, or a new session in any folder, then /delulu:resume footer fix\n');
    expect(saves(repo)).toHaveLength(1);
    expect(saves(repo)[0].dir).toBe(first.dir);
    expect(saves(repo)[0].created).toBeGreaterThan(first.created);
    expect(newest(repo)).toContain('The footer is blue now.');
    expect(newest(repo)).toContain('- and make it blue');
    expect(newest(repo)).not.toContain('3 a.m. outage');
    expect(newest(repo, 'messages.md')).toContain('- and make it blue');
    const kept = readdirSync(join(first.dir, 'earlier'));
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(first.dir, 'earlier', kept[0]), 'utf8')).toContain('3 a.m. outage');
    expect(statSync(join(first.dir, 'earlier', kept[0])).mode & 0o777).toBe(0o600);
  });

  it('keeps every version, and never touches the handoff of another session', () => {
    const { repo, log } = setup([user('go')]);
    const other = write(join(dirname(log), 'bbbbbbbb-2.jsonl'), [user('another window')]);
    run(repo, other, 'ladder fix', 'The ladder.');
    for (let k = 0; k < 17; k++) run(repo, log, 'camera swap', `Version ${k}.`);
    expect(saves(repo).map((s) => s.name).sort()).toEqual(['camera swap', 'ladder fix']);
    expect(newest(repo)).toContain('Version 16.');
    const dir = saves(repo)[0].dir;
    expect(readdirSync(join(dir, 'earlier')).map((f) => readFileSync(join(dir, 'earlier', f), 'utf8').match(/Version (\d+)\./)![1]).map(Number).sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, k) => k));
    expect(readdirSync(dirname(dir)).filter((f) => f.startsWith('.'))).toEqual([]);
  });

  const LONG = `### Shop\n${'- decided something worth keeping\n'.repeat(60)}\n\`\`\`\n\n## Repo notes\n\`\`\`\n- the last line`;
  const more = (repo: string, log: string, note: string, ...flags: string[]) => spawnSync('node', [SAVE, 'shop', ...flags, '--repo', repo, '--log', log], { encoding: 'utf8', env: env(), input: note });
  it('does not let a short note wipe a long summary, and can put it on top instead', () => {
    const { repo, log } = setup([user('go')]);
    run(repo, log, 'shop', LONG);
    const r = run(repo, log, 'shop', 'The sign is red.');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('this session already has a handoff, shop, and this summary is much shorter');
    expect(newest(repo)).not.toContain('The sign is red.');
    expect(more(repo, log, '', '--add').status).toBe(0);
    const out = newest(repo);
    expect(out.indexOf('The sign is red.')).toBeLessThan(out.indexOf('decided something worth keeping'));
    expect(out).toContain('- the last line');
    expect(out).toContain('Where they differ, this is right');
    expect(saves(repo)).toHaveLength(1);
    expect(more(repo, log, 'Only this now.', '--replace').status).toBe(0);
    expect(newest(repo)).not.toContain('decided something worth keeping');
  });

  it('refuses an addition that would make the summary too long, and saves nothing', () => {
    const { repo, log } = setup([user('go')]);
    run(repo, log, 'shop', 'word '.repeat(2800));
    const before = newest(repo);
    expect(more(repo, log, 'more '.repeat(600), '--add').stdout).toMatch(/not saved yet: with this added the summary is 1\d,\d{3} bytes/);
    expect(newest(repo)).toBe(before);
  });

  it('with no new summary it keeps the one it had, says how old that is, and adds the newest messages', () => {
    const { repo, log } = setup([user('go')]);
    run(repo, log, 'shop', LONG);
    write(log, [user('go'), user('one more thing')]);
    for (let k = 0; k < 2; k++) expect(run(repo, log, 'shop').stdout).toContain('keeps the one it had');
    const out = newest(repo);
    expect(out).toContain('- the last line');
    expect(out).toContain('- one more thing');
    expect(out.match(/What came after is only in the messages below/g)).toHaveLength(1);
  });

  it("gives another session's name a number, and lets the same session keep its own", () => {
    const { repo, log } = setup([user('go')]);
    run(repo, log, 'footer fix', 'One.');
    expect(run(repo, log, 'footer fix', 'Two.').stdout).toContain('session: footer fix\n');
    const other = write(join(dirname(log), 'bbbbbbbb-2.jsonl'), [user('another window')]);
    expect(run(repo, other, 'footer fix', 'Three.').stdout).toContain('session: footer fix 2\n');
  });

  it('still saves when no summary was sent, says so, and loads more of what the user said', () => {
    const { repo, log } = setup(Array.from({ length: 9 }, (_, k) => user(`message ${k}`)));
    const r = run(repo, log);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('No summary was written');
    expect(newest(repo)).toContain('message 0');
  });

  it('refuses a summary too long to load, and prints little however much is running', () => {
    const agents = Array.from({ length: 60 }, (_, k) => ({ type: 'assistant', uuid: `h${k}`, timestamp: at(-50_000), message: { role: 'assistant', content: [{ type: 'tool_use', id: `g${k}`, name: 'Agent', input: { description: `Job ${k} ${'word '.repeat(100)}`, run_in_background: true } }] } }));
    const { repo, log } = setup([user('go'), ...agents]);
    expect(run(repo, log, 'x', 'x'.repeat(15_001)).stdout).toContain('the summary is 15,001 bytes');
    expect(run(repo, log, 'x', 'Note.').stdout.length).toBeLessThan(3_700);
    expect(saves(repo)).toHaveLength(0);
  });

  it('refuses a session with no messages from the user, and saves nothing', () => {
    const { repo, log } = setup([reply('hello')]);
    expect(run(repo, log, 'x', 'Note.').status).toBe(1);
    expect(existsSync(home)).toBe(false);
  });

  it('files the save under the project the session was launched in, wherever the shell is now', () => {
    setup([user('go')]);
    const root = temp('delulu-plain-');
    const sub = join(root, 'web');
    mkdirSync(sub);
    git(sub, 'init', '-q');
    const config = temp('delulu-config-');
    write(join(config, 'projects', projectSlugs(root)[0], 'cccccccc-3.jsonl'), [user('go', { cwd: root })]);
    const r = spawnSync('node', [SAVE, 'footer fix'], { cwd: sub, encoding: 'utf8', input: 'MY SUMMARY', env: env({ CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_SESSION_ID: 'cccccccc-3' }) });
    expect(r.stdout).toContain('delulu saved this session: footer fix');
    expect(saves(root)).toHaveLength(1);
    expect(newest(root)).toContain('MY SUMMARY');
  });

  it('files every worktree of a repo together, so removing one takes no save with it', () => {
    const { repo, log } = setup([user('go')]);
    const tree = join(temp('delulu-wt-'), 'wt');
    git(repo, 'worktree', 'add', '-q', '-b', 'side', tree);
    run(tree, log, 'side work', 'Note.');
    expect(newest(repo)).toContain(`Branch \`side\``);
    git(repo, 'worktree', 'remove', tree);
    expect(saves(repo)).toHaveLength(1);
  });

  it('keeps two projects apart when their paths differ only in punctuation', () => {
    const { log } = setup([user('go')]);
    const top = temp('delulu-two-');
    for (const d of ['a-b', 'a_b']) mkdirSync(join(top, d));
    run(join(top, 'a-b'), log, 'one', 'Note.');
    expect(saves(join(top, 'a-b'))).toHaveLength(1);
    expect(saves(join(top, 'a_b'))).toHaveLength(0);
  });

  it('without a session id, takes the transcript that is saving under this name', () => {
    const { repo } = setup([user('go')]);
    const config = temp('delulu-config-');
    const dir = join(config, 'projects', projectSlugs(repo)[0]);
    write(join(dir, 'aaaaaaaa-1.jsonl'), [user('MINE'), saveCall('my session')]);
    write(join(dir, 'bbbbbbbb-2.jsonl'), [user('OTHER'), saveCall('their session'), reply('still working')]);
    spawnSync('node', [SAVE, 'my session', '--repo', repo], { encoding: 'utf8', input: 'Note.', env: env({ CLAUDE_CONFIG_DIR: config }) });
    expect(newest(repo)).toContain('MINE');
  });

  it("lists only the user's own commits as this session's", () => {
    const { repo, log } = setup([user('go')]);
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'MY WORK');
    execFileSync('git', ['-C', repo, '-c', 'user.email=mate@x.io', '-c', 'user.name=Mate', 'commit', '-q', '--allow-empty', '-m', 'TEAMMATE WORK']);
    run(repo, log, 'x', 'Note.');
    expect(newest(repo, 'messages.md')).toContain('MY WORK');
    expect(newest(repo, 'messages.md')).not.toContain('TEAMMATE WORK');
  });

  it('does not save while background work is unfinished, unless told to save now', () => {
    const agent = { type: 'assistant', uuid: 'h', timestamp: at(-50_000), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'g', name: 'Agent', input: { description: 'Audit the parser', run_in_background: true } }] } };
    const { repo, log } = setup([user('go'), agent]);
    const held = run(repo, log, 'x', 'Note.');
    expect(held.status).toBe(1);
    expect(held.stdout).toContain('not saved yet, because this work has not finished:\n- Subagent "Audit the parser"');
    expect(saves(repo)).toHaveLength(0);
    const now = spawnSync('node', [SAVE, '--now', 'x', '--repo', repo, '--log', log], { encoding: 'utf8', env: env(), input: '' });
    expect(now.stdout).not.toContain('No summary');
    expect(newest(repo)).toContain('Note.');
    expect(now.stdout).toContain('Still running, and not in this save when it finishes:\n- Subagent "Audit the parser"');
    expect(newest(repo)).toContain('## Still running when saved\n- Subagent "Audit the parser"');
  });

  it("carries a parent chat's messages when no save of it is here to hold them", () => {
    const { repo } = setup([user('go')]);
    const dir = temp('delulu-fork-');
    const done = { type: 'user', uuid: 'd', timestamp: at(-39_000), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 's', content: 'delulu saved this session: x' }] } };
    const parent = [user('KEEP POSTGRES', { timestamp: at(-90_000) }), saveCall('x'), done];
    write(join(dir, 'aaaaaaaa-1.jsonl'), parent);
    const fork = write(join(dir, 'bbbbbbbb-2.jsonl'), [{ type: 'mode', timestamp: at(-30_000) }, ...parent, user('carry on')]);
    run(repo, fork, 'fork', 'Note.');
    expect(newest(repo, 'messages.md')).toContain('KEEP POSTGRES');
    run(repo, join(dir, 'aaaaaaaa-1.jsonl'), 'parent', 'Note.');
    run(repo, fork, 'fork', 'Note.');
    expect(newest(repo, 'messages.md')).not.toContain('KEEP POSTGRES');
  });

  it('keeps an address the user typed at the end of a sentence, and hides a key in a branch name', () => {
    const { repo, log } = setup([user('Send it to dana@corp.com.')]);
    git(repo, 'checkout', '-q', '-b', `ghp_${'a'.repeat(28)}`);
    run(repo, log, 'x', 'Note.');
    expect(newest(repo)).toContain('dana@corp.com');
    expect(newest(repo)).not.toContain('ghp_');
  });
});
