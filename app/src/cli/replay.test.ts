// Faults found by replaying real sessions through a save and a resume. Each test here once failed.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { extractSession } from './extract';
import { makeRedactor } from './redact';
import { projectSlugs } from './resolve-log';

const T = realpathSync(mkdtempSync(join(tmpdir(), 'delulu-attack-')));
const [SAVE, LOAD] = [join(T, 'save.mjs'), join(T, 'load.mjs')];
beforeAll(async () => {
  for (const [i, o] of [['save', SAVE], ['load', LOAD]]) await build({ bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'silent', entryPoints: [resolve(process.cwd(), `src/cli/${i}.ts`)], outfile: o });
});
afterAll(() => rmSync(T, { recursive: true, force: true }));

let box = ''; let n = 0; let repo = '';
beforeEach(() => { box = join(T, `b${++n}`); repo = join(box, 'proj'); mkdirSync(repo, { recursive: true }); });
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const user = (text: string, over: object = {}) => ({ type: 'user', uuid: `u${++n}`, timestamp: ago(60), origin: { kind: 'human' }, turnOrigin: 'human', cwd: repo, message: { role: 'user', content: text }, ...over });
const call = (id: string, name: string, input: object) => ({ type: 'assistant', uuid: `a${++n}`, timestamp: ago(59), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id: string, text: string, toolUseResult: unknown, is_error = false) => ({ type: 'user', uuid: `r${++n}`, timestamp: ago(58), toolUseResult, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error }] } });
const log = (id: string, recs: object[], folder = repo) => {
  const d = join(box, 'claude', 'projects', projectSlugs(folder)[0]); mkdirSync(d, { recursive: true });
  const f = join(d, `${id}.jsonl`); writeFileSync(f, `${recs.map((r) => JSON.stringify(r)).join('\n')}\n`); return f;
};
const env = (id: string) => ({ ...process.env, DELULU_HOME: join(box, 'store'), CLAUDE_CONFIG_DIR: join(box, 'claude'), CLAUDE_CODE_SESSION_ID: id });
const save = (id: string, args: string[], cwd = repo) => spawnSync('node', [SAVE, ...args], { cwd, encoding: 'utf8', env: env(id), input: 'the summary' }).stdout;
const load = (said: string, cwd = repo, args: string[] = []) => spawnSync('node', [LOAD, ...args], { cwd, encoding: 'utf8', env: env('ffffffff-fresh'), input: said }).stdout;

describe('background gate', () => {
  it('sees a workflow that is still running', () => {
    const f = log('aaaaaaaa-1', [user('go'), call('w', 'Workflow', { scriptPath: '/x.js' }), result('w', 'Workflow started', { taskId: 'w1', runId: 'wf_1', taskType: 'local_workflow', workflowName: 'build', status: 'async_launched' })]);
    expect(extractSession(f).helpers[0].ended).toBe('running');
  });
  it('sees a monitor that is still running', () => {
    const f = log('aaaaaaaa-1', [user('go'), call('m', 'Monitor', { description: 'watch', command: 'x' }), result('m', 'Monitor started (task b1, expires in 7m)', { taskId: 'b1', timeoutMs: 420000, persistent: false })]);
    expect(extractSession(f).helpers.map((h) => h.ended)).toEqual(['running']);
  });
  it('sees a finished agent that was sent back to work', () => {
    const done = '<task-notification>\n<task-id>ag1</task-id>\n<tool-use-id>g</tool-use-id>\n<status>completed</status>\n<summary>Agent "x" finished</summary>\n<result>r</result>\n</task-notification>';
    const f = log('aaaaaaaa-1', [user('go'), call('g', 'Agent', { description: 'x', prompt: 'p' }), result('g', 'agentId: ag1', { isAsync: true, agentId: 'ag1' }),
      user(done, { origin: { kind: 'task-notification' }, turnOrigin: 'task_notification' }), call('s', 'SendMessage', { to: 'ag1', message: 'more' }), result('s', '{"success":true,"message":"Resuming agent ag1","resumedAgentId":"ag1"}', { success: true, resumedAgentId: 'ag1' })]);
    expect(extractSession(f).helpers[0].ended).toBe('running');
  });
  it('does not wait for a background command that was never allowed to start', () => {
    const f = log('aaaaaaaa-1', [user('go'), call('b', 'Bash', { command: 'x', description: 'render', run_in_background: true }), result('b', 'Permission for this action was denied by the Claude Code auto mode classifier.', 'Error', true)]);
    expect(extractSession(f).helpers.filter((h) => h.ended === 'running')).toEqual([]);
  });
});

describe('where and what', () => {
  it('files a moved session under the project it moved to', () => {
    const scratch = join(box, 'scratch'); mkdirSync(scratch);
    log('aaaaaaaa-1', [user('hi', { cwd: scratch }), { type: 'relocated', sessionId: 'aaaaaaaa-1', relocatedCwd: repo }, user('work', { cwd: repo })]);
    save('aaaaaaaa-1', ['moved work']);
    expect(load('')).toContain('delulu resume: moved work');
  });
  it('fills the last messages with the user, not with subagent reports', () => {
    const peer = (k: number) => user('x', { isMeta: true, turnOrigin: 'peer', origin: { kind: 'peer', name: 'general-purpose', from: 'z', handback: true, senderTaskId: `t${k}`, body: `[Subagent hand-back] report ${k}` } });
    log('aaaaaaaa-1', [user('keep the blue button'), peer(1), peer(2), peer(3), peer(4), peer(5)]);
    save('aaaaaaaa-1', ['blue button']);
    const out = load('');
    expect(out).toContain('keep the blue button');
    expect(out).not.toContain('Another session ("general-purpose")');
  });
  it('keeps the name when --now comes first', () => {
    log('aaaaaaaa-1', [user('hi')]);
    expect(save('aaaaaaaa-1', ['--now', 'blue button'])).toContain('blue button');
  });
  it('does not open another project because a sentence starts like its save', () => {
    const other = join(box, 'other'); mkdirSync(other);
    log('aaaaaaaa-1', [user('private words', { cwd: other })], other);
    save('aaaaaaaa-1', ['checkout page fix'], other);
    log('bbbbbbbb-1', [user('hi')]); save('bbbbbbbb-1', ['login work']);
    expect(load('checkout page fix is what I want to do now')).not.toContain('private words');
  });
});

describe('heads-ups and recover', () => {
  const saved = () => { log('aaaaaaaa-1', [user('hi')]); save('aaaaaaaa-1', ['main work']); };
  const later = (o: object) => ({ ...o, timestamp: new Date(Date.now() + 30 * 60_000).toISOString() });
  it('does not call the app closing a session "went on working"', () => {
    log('bbbbbbbb-1', [user('hi')]); save('bbbbbbbb-1', ['other work']); saved();
    const f = join(box, 'claude', 'projects', projectSlugs(repo)[0], 'bbbbbbbb-1.jsonl');
    writeFileSync(f, readFileSync(f, 'utf8') + JSON.stringify(later({ type: 'queue-operation', operation: 'enqueue', content: '<task-notification><status>killed</status></task-notification>' })) + '\n');
    expect(load('')).not.toContain('went on working');
  });
  it('leaves out sessions a program started', () => {
    saved(); log('cccccccc-1', [later(user('a test question', { origin: undefined, turnOrigin: 'sdk' }))]);
    expect(load('')).not.toContain('never saved');
  });
  const talk = (text: string) => ({ type: 'assistant', uuid: `a${++n}`, timestamp: ago(59), message: { role: 'assistant', content: [{ type: 'text', text }] } });
  const unsaved = () => log('eeeeeeee-1', [
    user('build the shop'), talk(`The pump bug came from the wrong clock. ${'More on it. '.repeat(80)}`),
    call('w1', 'mcp__ccd_turn__wrap_up', { recap: 'The shop is built. It is not live.' }), result('w1', 'ok', 'ok'),
    { type: 'user', uuid: `c${++n}`, timestamp: ago(58), isCompactSummary: true, message: { role: 'user', content: 'This session is being continued from a previous conversation that ran out of context.\n\nSummary:\n## 1. Primary Request and Intent\nA shop with a pump.\n\n## 3. Files and Code Sections\nFILELIST\n\n## 7. Pending Tasks\n- ask about the sign' } },
    user('now the sign'), talk(`I think the sign should be red. ${'And so on. '.repeat(80)}`),
    call('w2', 'mcp__ccd_turn__wrap_up', { recap: 'The sign is drawn. He has not seen it.' }), result('w2', 'ok', 'ok'), user('ok go'), talk('Writing it now:')]);
  it('gathers what a summary would have held when nobody wrote one', () => {
    unsaved();
    const out = load('', repo, ['--recover', 'eeeeeeee-1']);
    expect(out).toContain('Writing it now:');
    expect(out).toMatch(/newest first\n- The sign is drawn\. He has not seen it\.\n- The shop is built\. It is not live\./);
    expect(out.indexOf('the sign should be red')).toBeLessThan(out.indexOf('The pump bug came from the wrong clock'));
    expect(out).toContain('A shop with a pump.');
    expect(out).toContain('- ask about the sign');
    expect(out).not.toContain('FILELIST');
    expect(out).toContain('- ok go');
  });
  it('a summary the agent wrote still stands alone', () => {
    unsaved(); save('eeeeeeee-1', ['shop sign', '--now']);
    const out = load('');
    expect(out).toContain('the summary');
    expect(out).not.toContain('Where things stood');
    expect(out).not.toContain('A shop with a pump');
  });
  it('gives the room a few short messages leave to more of the replies', () => {
    log('eeeeeeee-3', Array.from({ length: 12 }, (_, k) => [user(`ask ${k}`), talk(`answer ${k} ${'word '.repeat(240)}`)]).flat());
    const out = load('', repo, ['--recover', 'eeeeeeee-3']);
    expect(out.match(/- answer \d+ /g)!.length).toBeGreaterThan(8);
    expect(out).toContain('- ask 0');
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(22_000);
  });
  it('searches a session nobody saved, with the command it prints', () => {
    unsaved();
    const id = load('', repo, ['--recover', 'eeeeeeee-1']).match(/--find --session (\S+) "words"/)![1];
    expect(load('', repo, ['--find', '--session', id, 'wrong', 'clock'])).toMatch(/^\[unsaved session\] - The pump bug came from the wrong clock/);
    expect(load('', repo, ['--find', '--session', 'nope', 'clock'])).toContain('no session of this project');
    expect(existsSync(join(box, 'store')) ? readdirSync(join(box, 'store')) : []).toEqual([]);
  });
  it('a rebuilt handoff stays under the ceiling however much was said', () => {
    log('eeeeeeee-2', Array.from({ length: 60 }, (_, k) => [user(`ask ${k} ${'é '.repeat(900)}`), talk(`answer ${k} ${'é '.repeat(3000)}`), call(`w${k}`, 'mcp__ccd_turn__wrap_up', { recap: `recap ${k} ${'é '.repeat(300)}` }), result(`w${k}`, 'ok', 'ok')]).flat());
    const out = load('', repo, ['--recover', 'eeeeeeee-2']);
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(22_000);
    expect(out).toContain('- ask 59'); expect(out).toContain('recap 59'); expect(out).toContain('answer 58');
  });
  it('does not point at image files that recover never wrote', () => {
    const f = log('dddddddd-1', [user('', { message: { role: 'user', content: [{ type: 'text', text: 'see' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] } })]);
    const out = load('', repo, ['--recover', f]);
    expect(out).toContain('see'); expect(out).not.toContain('images/image-1.png');
    expect(existsSync(join(box, 'store')) ? readdirSync(join(box, 'store')) : []).toEqual([]);
  });
  it('does not call the newest messages of a cut old save "older messages"', () => {
    const d = join(repo, '.delulu-handoff', '2026-12-30T10-12-40'); mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'handoff.md'), `# old one here · proj handoff · saved x\n\n## Last agent's summary\ns\n\n## Subagents and background tasks\n${'- a helper line that is long enough\n'.repeat(900)}\n## The user's messages, newest first\n- the newest words\n`);
    const out = load('');
    expect(out.includes('the newest words') || !out.includes('The rest is older messages')).toBe(true);
  });
});

it('hides a password as people type it, and leaves talk about passwords alone', () => {
  expect(makeRedactor()('the password is hunter22, ok')).toBe('the [redacted-secret], ok');
  expect(makeRedactor()('API key: 9f8e7d6c5b4a39281706')).toContain('[redacted-secret]');
  expect(makeRedactor()('a password is needed: ask me')).toBe('a password is needed: ask me');
});
it.each([['ElevenLabs', `sk_${'0a1b2c3d4e5f6071'.repeat(3)}`], ['Supabase', `sbp_${'0a1b2c3d4e'.repeat(4)}`], ['xi-api-key header', `xi-api-key: ${'0a1b2c3d4e5f6071'.repeat(2)}`]])('hides a %s key', (_, k) => {
  expect(makeRedactor()(`use ${k} please`)).toContain('[redacted-secret]');
});
