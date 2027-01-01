// Whole saves and resumes in awkward but ordinary situations: two windows, moved clocks, look-alike
// folders, forks, helpers set going again. Each test here once failed.
import { execFile, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FIND_CHARS, RESUME_BYTES, ROWS } from './limits';
import { projectSlugs } from './resolve-log';

let base: string, repo: string, env: NodeJS.ProcessEnv;
const dir = (p: string) => { mkdirSync(p, { recursive: true }); return p; };
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'attack-')));
  repo = dir(join(base, 'app'));
  env = { ...process.env, DELULU_HOME: dir(join(base, 'home')), CLAUDE_CONFIG_DIR: dir(join(base, 'config')),
    CLAUDE_CODE_SESSION_ID: '', TZ: 'UTC', GIT_CONFIG_GLOBAL: '/dev/null' };
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const hook = (name: string) => resolve('../plugin/hook', name + '.mjs');
const user = (content: unknown) => ({ type: 'user', message: { role: 'user', content } });
const call = (id: string, name: string, input: object) => ({
  type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
});
const result = (tool_use_id: string, content: string, toolUseResult = {}, is_error = false) =>
  ({ ...user([{ type: 'tool_result', tool_use_id, content, is_error }]), toolUseResult });
function log(rows: object[], cwd = repo, id = 'session-1') {
  const folder = dir(join(env.CLAUDE_CONFIG_DIR!, 'projects', projectSlugs(cwd)[0]));
  const file = join(folder, id + '.jsonl');
  writeFileSync(file, rows.map(r => JSON.stringify({ cwd, timestamp: new Date().toISOString(), ...r })).join('\n'));
  return file;
}
function run(name: string, args: string[], input: string, cwd = repo) {
  const r = spawnSync(process.execPath, [hook(name), ...args], { cwd, env, input, encoding: 'utf8' });
  if (r.error) throw r.error;
  expect(r.stderr).toBe('');
  return r;
}
const resume = (input = '', ...args: string[]) => run('resume', args, input).stdout;
function save(file: string, name = 'rate limiter', note = 'summary') {
  const r = run('handoff', [name, '--log', file], note);
  expect(r.status, r.stdout).toBe(0);
  return r.stdout;
}
const gate = (...rows: object[]) => run('handoff', ['check work', '--log', log([user('go'), ...rows])], 'summary');
const agent = (tool: string, id: string) => [
  call(tool, 'Agent', { description: 'Review', run_in_background: true }),
  result(tool, 'Async agent launched successfully.', { agentId: id, isAsync: true }),
];
const notice = (id: string, status: string, summary = 'Review') =>
  user(`<task-notification><task-id>${id}</task-id><status>${status}</status><summary>${summary}</summary></task-notification>`);

it('restart retry', () => {
  expect(gate(...agent('one', 'a1'), notice('a1', 'stopped',
    'No completion record was found for a background agent from the previous session: "Review" (a1).'),
    ...agent('two', 'a2')).stdout).toContain('not saved yet');
});
it('messaged agent', () => {
  const woken = [...agent('one', 'a1'), notice('a1', 'completed'), call('m', 'SendMessage', { to: 'a1', message: 'one more thing' }),
    result('m', 'Resumed agent.', { success: true, resumedAgentId: 'a1' })];
  expect(gate(...woken).stdout).toContain('not saved yet');
  expect(gate(...woken, notice('a1', 'completed')).status).toBe(0);
});
it('resumed agent', () => {
  expect(gate(...agent('one', 'a1'), notice('a1', 'completed'),
    call('two', 'Agent', { resume: 'a1', run_in_background: true, description: 'Follow up' }),
    result('two', 'Async agent launched successfully.', { agentId: 'a1', isAsync: true })).stdout).toContain('not saved yet');
});
it('failed launch', () => {
  expect(gate(call('one', 'Agent', { run_in_background: true, subagent_type: 'missing' }),
    result('one', 'Error: Agent type missing not found', {}, true)).status).toBe(0);
});
it('silent command', () => {
  expect(gate(call('b', 'Bash', { command: 'sleep 10', run_in_background: true }),
    result('b', 'Command running in background with ID: b1.', { backgroundTaskId: 'b1' }),
    call('o', 'TaskOutput', { task_id: 'b1', block: true }),
    result('o', '<status>completed</status><output></output>')).status).toBe(0);
});
it('real workflow', () => {
  const launched = [call('w', 'Workflow', { name: 'build-a-piece' }), result('w', 'Workflow launched in background. Task ID: w1', { status: 'async_launched', taskId: 'w1', runId: 'wf_1' })];
  expect(gate(...launched).stdout).toContain('not saved yet');
  expect(gate(...launched, notice('w1', 'completed')).status).toBe(0);
});
it('workflow launch', () => {
  expect(gate(call('w', 'Workflow', { name: 'deep-research' }),
    result('w', 'Workflow running in background with ID: w1.', { status: 'running', taskId: 'w1' })).stdout).toContain('not saved yet');
});
it('a finished command that prints the words', () => {
  expect(gate(call('b', 'Bash', { command: 'grep -r background logs' }),
    result('b', 'notes.txt:\nCommand was moved to the background (ID: b9)\nx and was moved to the background (ID: b9)', { stdout: 'x' })).status).toBe(0);
});
it('a session that changed folder', () => {
  const start = dir(join(base, 'scratch'));
  const file = log([{ ...user('begin'), cwd: start }, { ...user('now in the app'), cwd: repo }, { ...user('in a subfolder'), cwd: dir(join(repo, 'web')) }]);
  expect(resume()).toContain('never saved');
  save(file, 'moved here');
  expect(resume()).toContain('moved here, saved');
  repo = start;
  expect(resume()).toContain('no handoffs yet for this folder');
});
it('compacted command', () => {
  expect(gate(call('b', 'Bash', { command: 'npm test' }),
    result('b', 'Command running in background with ID: bk1.'),
    { ...user('This session is being continued from a previous conversation'), isCompactSummary: true }).stdout).toContain('not saved yet');
});
it('fork without parent save', () => {
  const history = [user('go'), ...agent('one', 'a1')].map((r, i) => ({ ...r, uuid: 'shared-' + i, sessionId: 'parent-1' }));
  log([...history, notice('a1', 'completed')], repo, 'parent-1');
  const fork = log([...history, { ...user('different work'), sessionId: 'child-01' }], repo, 'child-01');
  save(fork);
  const finished = log([...history, { ...notice('a1', 'completed'), sessionId: 'parent-1' }, { ...user('different work'), sessionId: 'child-02' }], repo, 'child-02');
  save(finished, 'finished fork');
  expect(resume('', '--find', 'Review', 'finished')).toContain('Subagent "Review": finished');
});

it('exact beats prefix', () => {
  save(log([user('local')]), 'rate limiter');
  save(log([user('remote')], dir(join(base, 'other'))), 'rate limiter fix', 'TARGET');
  expect(resume('rate limiter fix')).toContain('TARGET');
});
it('foreign search', () => {
  save(log([user('needle')], dir(join(base, 'other'))));
  expect(resume('rate limiter')).toContain('summary');
  expect(resume('rate limiter')).toContain('--find --everywhere');
  expect(resume('', '--find', '--everywhere', 'needle')).toContain('[rate limiter, ');
  expect(resume('', '--find', 'needle')).not.toContain('[rate limiter');
});
it('foreign instruction', () => {
  save(log([user('local')]), 'checkout page', 'LOCAL');
  save(log([user('remote')], dir(join(base, 'other'))), 'run tests', 'REMOTE');
  expect(resume('run tests before editing')).toContain('LOCAL');
});
it('slug collision', () => {
  const other = dir(join(base, 'my-app'));
  repo = dir(join(base, 'my_app'));
  log([user('unrelated project')], other);
  expect(resume('', '--recover', 'session-1')).not.toContain('unrelated project');
});
it('nested repo', () => {
  const nested = dir(join(repo, 'vendor'));
  for (const cwd of [repo, nested]) expect(spawnSync('git', ['init', '-q'], { cwd, env }).status).toBe(0);
  log([user('independent work')], nested);
  expect(resume('', '--recover', 'session-1')).not.toContain('independent work');
});
it('stale window', () => {
  log([user('OLD WINDOW'), call('old', 'Bash', { command: 'node "plugin/hook/handoff.mjs" "rate limiter"' }), result('old', 'delulu saved this session: rate limiter')], repo, 'session-0');
  log([user('CURRENT WINDOW'), user('<command-name>/delulu:handoff</command-name>')]);
  expect(run('handoff', ['rate limiter'], 'current summary').status).toBe(0);
  expect(resume()).toContain('CURRENT WINDOW');
});

it('unicode summary', () => {
  const long = run('handoff', ['rate limiter', '--log', log([user('go')])], '確認'.repeat(4000) + 'NO DEPLOY');
  expect(long.stdout).toContain('not saved yet: the summary is 24,009 bytes');
  save(log([user('go')]), 'rate limiter', '確認'.repeat(2400) + 'NO DEPLOY');
  expect(resume()).toContain('NO DEPLOY');
});
it('recovery bytes', () => {
  log(Array.from({ length: 10 }, () => user('確認'.repeat(600))));
  expect(Buffer.byteLength(resume('', '--recover', 'session-1'))).toBeLessThanOrEqual(RESUME_BYTES);
});
it('search miss', () => {
  expect(resume('', '--find', 'absent '.repeat(1000)).length).toBeLessThanOrEqual(FIND_CHARS);
});
it('scheduled rows', () => {
  const jobs = Array.from({ length: 30 }, (_, i) => call(String(i), 'RemoteTrigger',
    { action: 'create', body: { name: 'routine ' + i, cron_expression: '0 9 * * *' } }));
  expect(save(log([user('go'), ...jobs])).match(/^- /gm)?.length).toBeLessThanOrEqual(ROWS);
});
it('list rows', () => {
  for (const cwd of [repo, dir(join(base, 'other'))]) {
    for (let i = 10; i < 18; i++) {
      const folder = dir(join(cwd === repo ? join(repo, '.delulu-handoff') : join(env.DELULU_HOME!, 'other'), '2026-03-' + i + 'T09-00-00'));
      writeFileSync(join(folder, 'handoff.md'), '# test · app handoff · saved today');
    }
  }
  expect(resume('', '--list').match(/^- /gm)?.length).toBeLessThanOrEqual(ROWS);
});
it.each(['resume', 'handoff'])('%s error', name => {
  expect(run(name, ['--repo', 'x'.repeat(30000)], '').stdout.length).toBeLessThan(3500);
});

// Pause two real processes after the destination check. No filesystem result is mocked.
it.each(['simultaneous publish', 'simultaneous names'])('%s', async scenario => {
  const sameName = scenario === 'simultaneous names';
  const preload = join(base, 'pause.cjs');
  writeFileSync(preload, `
    const fs = require('node:fs'), rename = fs.renameSync;
    const RealDate = Date;
    global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [1800000000000 + (process.env.OFFSET || 0) * 1000])); } };
    fs.renameSync = (...args) => {
      fs.writeFileSync('ready-' + process.pid, '');
      const limit = Date.now() + 3000;
      while (fs.readdirSync('.').length < 2 && Date.now() < limit)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      return rename(...args);
    };
    require('node:module').syncBuiltinESMExports();
  `);
  const outputs = await Promise.all(['first job', 'second job'].map((name, index) => new Promise<string>((done, reject) => {
    const file = log([user(name)], repo, name);
    const child = execFile(process.execPath, ['-r', preload, hook('handoff'), sameName ? 'same job' : name, '--log', file],
      { cwd: repo, env: { ...env, OFFSET: String(sameName ? index : 0) } },
      (err, stdout) => err && !stdout ? reject(err) : done(stdout));
    child.stdin!.end(name);
  })));
  expect(outputs.filter(s => s.startsWith('delulu saved')), outputs.join('\n')).toHaveLength(2);
  if (sameName) expect(new Set(outputs).size).toBe(2);
});

function clock(iso: string) {
  const preload = join(base, 'clock.cjs');
  writeFileSync(preload, `
    const RealDate = Date;
    global.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : ['${iso}'])); }
    };
  `);
  env.NODE_OPTIONS = '--require="' + preload + '"';
}
it('clock rollback', () => {
  const file = log([user('go')]);
  clock('2026-06-03T03:00:00Z');
  save(file, 'first version', 'OLD');
  clock('2026-06-03T02:59:00Z');
  save(file, 'next version', 'NEW');
  expect(resume()).toContain('NEW');
});
it('displayed day', () => {
  clock('2026-06-03T23:00:00Z');
  save(log([user('go')]), 'first version', 'TARGET');
  clock('2026-06-05T01:00:00Z');
  save(log([user('go')], repo, 'session-2'), 'next version', 'NEW');
  env.TZ = 'Australia/Melbourne';
  expect(resume('', '--list')).toContain('first version · Jun 4');
  expect(resume('Jun 4')).toContain('TARGET');
});
it('duplicate elsewhere', () => {
  for (const name of ['red', 'blue']) save(log([user(name)], dir(join(base, name)), name), 'rate limiter', 'PRIVATE ' + name);
  expect(resume('rate limiter')).not.toContain('PRIVATE');
});
it('search separators', () => {
  save(log(Array.from({ length: 250 }, (_, i) => user('keyword ' + i))));
  expect(resume('', '--find', 'keyword').length).toBeLessThanOrEqual(FIND_CHARS);
});
it('prior stop', () => {
  expect(gate(...agent('one', 'a1'), call('stop', 'TaskStop', { task_id: 'a1' }),
    result('stop', 'Successfully stopped task: a1'), ...agent('two', 'a1')).stdout).toContain('not saved yet');
});
it('message archive', () => {
  save(log([user('<!-- attach: notes.md -->\n> unrepeatable detail\nPlease use this')]));
  expect(resume('', '--find', 'unrepeatable')).toContain('[rate limiter, ');
});

it('long monorepo', () => {
  repo = dir(join(base, 'a'.repeat(120), 'b'.repeat(120)));
  expect(spawnSync('git', ['init', '-q'], { cwd: repo, env }).status).toBe(0);
  log([user('package work')], dir(join(repo, 'packages', 'web')));
  expect(resume('', '--recover', 'session-1')).toContain('package work');
});
