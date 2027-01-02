// What /delulu:resume prints into a fresh session: which handoff, when, what changed since, what it does
// not hold, how to carry on, and the handoff itself.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { projectSlugs } from './resolve-log';
import { projectStore } from './store';

const BUNDLES = mkdtempSync(join(tmpdir(), 'delulu-load-bundle-'));
const LOAD = join(BUNDLES, 'load.mjs');
beforeAll(async () => {
  await build({ bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent', entryPoints: [resolve(process.cwd(), 'src/cli/load.ts')], outfile: LOAD });
});
afterAll(() => rmSync(BUNDLES, { recursive: true, force: true }));

const made: string[] = [];
afterEach(() => { while (made.length) rmSync(made.pop()!, { recursive: true, force: true }); });
const temp = (name: string) => { const d = realpathSync(mkdtempSync(join(tmpdir(), name))); made.push(d); return d; };
const git = (repo: string, ...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.email=t@t.io', '-c', 'user.name=t', ...args], { encoding: 'utf8' }).trim();
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();

interface World { repo: string; home: string; config: string }
function world(): World {
  const repo = temp('delulu-load-');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
  return { repo, home: temp('delulu-load-home-'), config: temp('delulu-load-config-') };
}
const store = (w: World, root = w.repo) => { const was = process.env.DELULU_HOME; process.env.DELULU_HOME = w.home; try { return projectStore(root); } finally { if (was === undefined) delete process.env.DELULU_HOME; else process.env.DELULU_HOME = was; } };
interface Save { name?: string; body?: string; saved?: string; session?: string; record?: string; root?: string }
let count = 0;
/** A save in the store. `ago` is in minutes. */
function put(w: World, ago: number, s: Save = {}): string {
  const root = s.root ?? w.repo;
  const dir = join(store(w, root), `2026-01-01T00-00-00-${++count}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'handoff.md'), `# ${s.name ? `${s.name} · ` : ''}p handoff · saved x\nTranscript: ${s.session ?? `~/x/none-${count}.jsonl`} (the whole session)\nSaved: ${s.saved ?? iso(-ago * 60_000)}\nProject: ${root}\n\n${s.body ?? 'BODY'}\n`);
  writeFileSync(join(dir, 'messages.md'), s.record ?? '# p\n');
  return dir;
}
const old = (repo: string, folder: string, body: string) => { const d = join(repo, '.delulu-handoff', folder); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'handoff.md'), body); };
const session = (w: World, id: string, ms: number, cwd = w.repo, text = 'hi') => {
  const file = join(w.config, 'projects', projectSlugs(cwd)[0], `${id}.jsonl`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ type: 'user', uuid: id, cwd, timestamp: iso(ms), origin: { kind: 'human' }, message: { role: 'user', content: text } })}\n`);
  return file;
};
const env = (w: World) => { const e: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: w.config, DELULU_HOME: w.home }; delete e.CLAUDE_CODE_SESSION_ID; return e; };
/** The words go in on standard input, as the command sends them. */
const run = (w: World, words = '', ...flags: string[]) => spawnSync('node', [LOAD, '--repo', w.repo, ...flags], { encoding: 'utf8', env: env(w), input: words }).stdout;

describe('load: which handoff', () => {
  it('says plainly when there is none yet, and lists what other folders have', () => {
    const w = world();
    expect(run(w)).toContain('no handoffs yet for this folder');
    put(w, 5, { name: 'site polish', root: temp('delulu-other-') });
    expect(run(w)).toMatch(/Saved for other folders:\n- site polish · /);
  });

  it('loads the one saved last, by the time inside it, whatever its folder is called or when it was copied here', () => {
    const w = world();
    put(w, 5, { body: 'NEWEST' });
    put(w, 60 * 24 * 5, { body: 'COPIED IN LATER' });
    const out = run(w);
    expect(out).toContain('NEWEST');
    expect(out).not.toContain('COPIED IN LATER');
    expect(out).toMatch(/^delulu resume: handoff saved /);
    expect(out).toContain('How to carry on:');
  });

  it('still loads what older versions saved inside the project, in any of its worktrees', () => {
    const w = world();
    old(w.repo, '2026-09-15T10-00-00', '# ladder-fix · p handoff · saved Tue Sep 15, 2026\nLADDER\n');
    const tree = join(temp('delulu-load-wt-'), 'wt');
    git(w.repo, 'worktree', 'add', '-q', '-b', 'side', tree);
    old(tree, '2026-09-16T10-00-00', '# p handoff\nSIDE\n');
    expect(run(w)).toContain('SIDE');
    expect(run(w, 'ladder fix')).toContain('LADDER');
    put(w, 5, { body: 'NEW STORE' });
    expect(run(w)).toContain('NEW STORE');
  });

  it('finds a named one saved for another folder, and says so', () => {
    const w = world();
    const other = temp('delulu-other-');
    put(w, 5, { body: 'HERE' });
    put(w, 9, { name: 'site polish', body: 'ELSEWHERE', root: other });
    const out = run(w, 'site polish');
    expect(out).toContain('ELSEWHERE');
    expect(out).toContain(`It was saved in another folder: ${other}`);
    expect(run(w)).toContain('HERE');
  });

  it('names the other recent ones here, so a folder with several jobs in it never hides one', () => {
    const w = world();
    put(w, 60, { name: 'site build' });
    put(w, 5, { name: 'launch posts' });
    const out = run(w, 'work on the site now');
    expect(out).toContain('launch posts, saved');
    expect(out).toContain('When resuming, the user added: work on the site now');
    expect(out).toMatch(/Other recent handoffs here, if the user's words fit one of them better \(load with node ".*" "<name>"\):\n- site build · /);
  });
});

describe('load: what the words after resume mean', () => {
  const sep = (w: World) => { old(w.repo, '2025-09-01T10-00-00', '# p handoff\nFIRST\n'); old(w.repo, '2025-09-15T10-00-00', '# ladder fix · p handoff · saved x\nLADDER\n'); old(w.repo, '2025-12-30T10-00-00', '# p handoff\nNEWEST\n'); };

  it.each([
    ['ladder fix', 'LADDER', ''], ['Ladder-Fix', 'LADDER', ''], ['Sep 1', 'FIRST', ''], ['Sep 15', 'LADDER', ''], ['Sep 1 handoff', 'FIRST', ''], ['Dec 30 2025 handoff', 'NEWEST', ''], ['2025-09-15', 'LADDER', ''],
    ['ladder fix, then run the tests', 'LADDER', 'ladder fix, then run the tests'],
    ['2', 'NEWEST', '2'], ['do', 'NEWEST', 'do'], ['fix the footer', 'NEWEST', 'fix the footer'],
  ])('%s', (words, body, added) => {
    const w = world();
    sep(w);
    const out = run(w, words);
    expect(out).toContain(body);
    if (added) expect(out).toContain(`When resuming, the user added: ${added}`);
    else expect(out).not.toContain('the user added:');
  });

  it.each(['ladder fxi', 'lader fix', 'fix ladder'])('a mistyped name loads the one it is close to, and says so: %s', (words) => {
    const w = world();
    sep(w);
    const out = run(w, words);
    expect(out).toContain('LADDER');
    expect(out).toContain(`No handoff is called "${words}", so this is the closest name.`);
    expect(out).not.toContain('the user added:');
  });

  it('a mistyped name also finds one saved for another folder, and asks when two are as close', () => {
    const w = world();
    put(w, 5, { name: 'game night', body: 'HERE' });
    put(w, 9, { name: 'site polish work', body: 'ELSEWHERE', root: temp('delulu-other-') });
    expect(run(w, 'site polsh')).toContain('ELSEWHERE');
    put(w, 7, { name: 'game light', body: 'OTHER' });
    const out = run(w, 'game might');
    expect(out).toContain('Ask the user which');
    expect(out).toMatch(/- game night · [\s\S]*- game light · /);
    expect(out).not.toContain('HERE');
  });

  it('a name saved twice and mistyped loads its latest', () => {
    const w = world();
    put(w, 5, { name: 'game night', body: 'LATEST' });
    put(w, 9, { name: 'game night', body: 'EARLIER' });
    expect(run(w, 'game nigt')).toContain('LATEST');
  });

  it('words that few that are no name are still passed on, with a note that no handoff has that name', () => {
    const w = world();
    put(w, 5, { name: 'game night', body: 'NEWEST' });
    const out = run(w, 'fix the footer');
    expect(out).toContain('the user added: fix the footer\nNo handoff has that name, so this is the newest.');
    expect(run(w, 'carry on with the footer please')).not.toContain('No handoff has that name');
  });

  it('reach the script exactly as typed: the shell neither runs nor changes them', () => {
    const w = world();
    put(w, 5);
    const md = readFileSync(resolve(process.cwd(), '../plugin/commands/resume.md'), 'utf8');
    const typed = 'run `echo PWNED`, set $HOME and say "hi"';
    const command = md.match(/```\n([\s\S]*?)\n```/)![1].replace('${CLAUDE_PLUGIN_ROOT}/hook/resume.mjs', LOAD).replace('$ARGUMENTS', () => typed);
    const out = spawnSync('sh', ['-c', command], { cwd: w.repo, encoding: 'utf8', env: env(w) }).stdout;
    expect(out).toContain(`the user added: ${typed}\n`);
  });
});

describe('load: what changed since', () => {
  it('reports commits and uncommitted files, from the repo part and not from the summary', () => {
    const w = world();
    const first = git(w.repo, 'rev-parse', '--short', 'HEAD');
    git(w.repo, 'commit', '-q', '--allow-empty', '-m', 'two');
    const second = git(w.repo, 'rev-parse', '--short', 'HEAD');
    put(w, 5, { body: `## Summary\nBranch \`demo\` at \`${first}\` was merged.\n\n## Repo when saved\nBranch \`main\` at \`${second}\`, no uncommitted files` });
    git(w.repo, 'commit', '-q', '--allow-empty', '-m', 'after');
    writeFileSync(join(w.repo, 'new.txt'), 'x');
    expect(run(w)).toContain('Since the save: 1 new commit on `main`, 1 uncommitted file.');
  });

  it('says when the user kept typing in the saved session after it was saved, however soon', () => {
    const w = world();
    const log = session(w, 'aaaaaaaa-1', -60_000 * 5 + 30_000);
    put(w, 5, { session: log });
    expect(run(w)).toContain('the saved session kept going after it was saved: 1 more message from the user, from line 1');
    put(w, 1, { session: log });
    expect(run(w)).not.toContain('kept going');
  });
});

describe('load: work no handoff holds', () => {
  it('warns about a session never saved, wherever in the project it was launched, and how to rebuild it', () => {
    const w = world();
    put(w, 30);
    mkdirSync(join(w.repo, 'app'));
    session(w, 'bbbbbbbb-2', -60_000, join(w.repo, 'app'));
    session(w, 'cccccccc-3', -60_000, `${w.repo}-old`);
    const out = run(w);
    expect(out).toMatch(/Heads up: 1 session in this project was active after this was saved and never saved: one last active [^\n]*bbbbbbbb-2\.jsonl\)\. To carry one on, rebuild its handoff: node ".*" --recover/);
    expect(out).not.toContain('cccccccc');
    expect(out).toContain('pass on the heads-up above to the user');
  });

  it('does not call a session never saved when it saved here or in a worktree, but says it went on', () => {
    const w = world();
    const log = session(w, 'bbbbbbbb-2', -60_000);
    put(w, 60, { session: log });
    put(w, 30, { session: '~/x/aaaaaaaa-1.jsonl' });
    const out = run(w);
    expect(out).not.toContain('never saved');
    expect(out).toContain('1 other session went on working after saving');
  });

  it('judges a session by its last record, not by a file date the app bumped', () => {
    const w = world();
    put(w, 30);
    const file = session(w, 'dddddddd-4', -60_000 * 60 * 24);
    const later = new Date(Date.now() + 600_000);
    utimesSync(file, later, later);
    expect(run(w)).not.toContain('Heads up');
  });

  it('rebuilds a handoff from a session nobody saved, and from no other project', () => {
    const w = world();
    session(w, 'bbbbbbbb-2', -60_000, w.repo, 'move the lamp to the left bank');
    expect(run(w)).toContain('--recover');
    const out = run(w, '', '--recover', 'bbbbbbbb-2');
    expect(out).toContain('Rebuilt from a session that was never saved');
    expect(out).toContain('- move the lamp to the left bank');
    session(w, 'eeeeeeee-5', -60_000, temp('delulu-other-'), 'PRIVATE');
    expect(run(w, '', '--recover', 'eeeeeeee-5')).toContain('no session of this project');
  });
});

describe('load: looking things up', () => {
  it('finds what the user said in any save of the project, and says which', () => {
    const w = world();
    put(w, 60, { name: 'poster work', record: "# p\n\n## The user's messages, newest first\n- no confetti, it is too much\n\n- make the bike red\n" });
    put(w, 5, { name: 'game night' });
    const out = run(w, '', '--find', 'too', 'confetti');
    expect(out).toMatch(/\[poster work, [A-Z][a-z]{2} \d{1,2}(?: \d{4})?\] - no confetti, it is too much/);
    expect(out).not.toContain('bike');
    expect(run(w, '', '--find', 'zebra')).toContain('nothing saved for this project holds any of: zebra');
  });

  it('searches what an updated handoff said before, and marks it as older', () => {
    const w = world();
    const dir = put(w, 5, { name: 'shop sign', body: 'The sign is red.' });
    mkdirSync(join(dir, 'earlier'));
    writeFileSync(join(dir, 'earlier', '2026-01-01T00-00-00.md'), '# old\n\n- the lantern was dropped\n');
    expect(run(w, '', '--find', 'lantern')).toMatch(/^\[shop sign, [^\]]*, an earlier version\] - the lantern was dropped/);
    expect(run(w)).not.toContain('lantern');
  });

  it('gives the closest when nothing holds every word, the rarest words counting most', () => {
    const w = world();
    put(w, 5, { name: 'exam night', record: '# p\n\n- the new one scored 100 and 95 in the deciding round\n\n- the plan for the day\n\n- the day after\n' });
    const out = run(w, '', '--find', 'the', 'deciding', 'round', 'scored', '/100', 'points');
    expect(out).toMatch(/^Nothing saved holds all of: the deciding round scored \/100 points\. The closest, best first:\n\n\[exam night, .*\] - the new one scored 100/);
    expect(out).not.toContain('the plan for the day');
    expect(run(w, '', '--find', 'scored', 'deciding')).toMatch(/^\[exam night/);
  });

  it('never says nothing is saved when each word is in a different entry', () => {
    const w = world();
    put(w, 5, { name: 'tidy up', record: '# p\n\n- the old branches went\n\n- permission was asked first\n\n- lamps are blue\n' });
    const out = run(w, '', '--find', 'branches', 'permission', 'lamps');
    expect(out).toContain('The closest, best first');
    expect(out).toContain('the old branches went');
    expect(out).toContain('permission was asked first');
  });

  it('does not let one long entry hide a closer one', () => {
    const w = world();
    put(w, 5, { record: `# p\n\n- permissions ${'filler '.repeat(200)} delete ${'filler '.repeat(200)} branch\n\n- all four branches are deleted\n\n- a branch\n\n- another branch\n\n- deleted one\n\n- deleted two\n` });
    expect(run(w, '', '--find', 'deleting', 'branches', 'permission')).toContain('all four branches are deleted');
  });

  it('finds another form of a word when the word itself is nowhere', () => {
    const w = world();
    put(w, 5, { record: '# p\n\n- we deleted it and dropped the lantern\n\n- the bus\n' });
    for (const word of ['deleting', 'dropping', 'lanterns']) expect(run(w, '', '--find', word)).toContain('we deleted it');
    expect(run(w, '', '--find', 'deleted')).toMatch(/^\[/);
  });

  it('shows the part of a long message that holds the words, and what was said before the list of helpers', () => {
    const w = world();
    put(w, 5, { record: `# p\n\n- Subagent "Final exam room": finished\n\n- exam plans ${'filler '.repeat(200)}the exam score was 95 ${'filler '.repeat(200)}\n` });
    expect(run(w, '', '--find', 'exam', 'score')).toContain('the exam score was 95');
    const loose = run(w, '', '--find', 'final', 'exam', 'score');
    expect(loose).toContain('the exam score was 95');
    expect(loose.indexOf('was 95')).toBeLessThan(loose.indexOf('Subagent'));
  });

  it('keeps a loose search small too', () => {
    const w = world();
    put(w, 5, { record: Array.from({ length: 300 }, (_, k) => `- ask ${k} about the lamp ${'word '.repeat(200)}`).join('\n\n') });
    expect(run(w, '', '--find', 'lamp', 'zebra', ...'absent '.repeat(500).split(' ')).length).toBeLessThanOrEqual(4_000);
  });
});

describe('load: size', () => {
  it('never adds more than its ceiling to the window, and sends the agent to search, not to read on', () => {
    const w = world();
    put(w, 5, { body: `SUMMARY\n${'- an old handoff kept every message, é\n'.repeat(5000)}END` });
    for (let k = 0; k < 40; k++) put(w, 60 + k, { name: `job ${k}` });
    for (let k = 0; k < 30; k++) session(w, `ffffffff-${k}`, -1000);
    const out = run(w, 'word '.repeat(3000));
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(22_100);
    expect(out).toContain('SUMMARY');
    expect(out).not.toContain('END');
    expect(out).toContain('do not read the whole file');
    expect(run(w, '', '--list').length).toBeLessThan(2_000);
  });

  it('keeps a search small however much matches', () => {
    const w = world();
    put(w, 5, { record: Array.from({ length: 300 }, (_, k) => `- ask ${k} about the lamp ${'word '.repeat(200)}`).join('\n\n') });
    const out = run(w, '', '--find', 'lamp');
    expect(out.length).toBeLessThan(4_500);
    expect(out).toMatch(/\(\d+ more: use more words\)/);
  });

  it('keeps a rebuilt handoff small too', () => {
    const w = world();
    const file = session(w, 'bbbbbbbb-2', -60_000);
    writeFileSync(file, Array.from({ length: 200 }, (_, k) => JSON.stringify({ type: 'user', uuid: `u${k}`, cwd: w.repo, timestamp: iso(-60_000), origin: { kind: 'human' }, message: { role: 'user', content: `ask ${k} ${'word '.repeat(500)}` } })).join('\n'));
    expect(run(w, '', '--recover', 'bbbbbbbb-2').length).toBeLessThanOrEqual(22_000);
  });

  it('lists handoffs newest first', () => {
    const w = world();
    put(w, 60, { name: 'one' });
    put(w, 5, { name: 'two' });
    expect(run(w, '', '--list').split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(0, 5))).toEqual(['- two', '- one']);
  });
});
