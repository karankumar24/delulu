# delulu

Claude Code plugin: `/delulu:handoff` saves one session, `/delulu:resume` loads it in a fresh one. README says what it is; this file holds what the README and CONTRIBUTING do not.

## Layout
- `app/src/cli/save.ts` is the handoff script, `app/src/cli/load.ts` the resume script, `find.ts` its search, `store.ts` where saves live and their order, `session.ts` what code reads about a session, `write.ts` the two files of a save, `app/src/transcript/` reads transcripts and git. Tests sit beside the code.
- `plugin/` is the only folder users install. `plugin/hook/handoff.mjs` and `resume.mjs` are generated from `app/src`: rebuild, never hand-edit.
- `plugin/commands/*.md` are the two slash-command prompts.

## Commands (run in `app/`, Node 22+)
- `npm test` runs vitest. CI runs Node 22 and 24.
- `npm run typecheck`
- `npx knip --production --no-progress` (CI runs it). `knip.json` lists `src/cli/corpus-check.ts` as a non-production entry; removing it makes knip report that file unused.
- `npm run build` rebuilds both bundles. Commit them with the source change: `shipped.test.ts` fails when they drift.
- `npm run corpus` checks extraction against every transcript under `~/.claude/projects`. No model calls.
- `npm run dev` builds, then copies `plugin/` into every folder under `~/.claude/plugins/cache/delulu/delulu/` and deletes files the repo no longer has.

## Refreshing the local install
The `delulu` marketplace is the directory of your local clone of this repo. After committing: `claude plugin marketplace update delulu`, then `claude plugin update delulu@delulu`, then restart. `npm run dev` only copies files; it does not record a new version.

## Constraints
- A handoff covers only the session it saves; nothing is copied from older handoffs.
- A save lives in `~/.delulu`, never in the project, and delulu never deletes one. Each session has one: handing off again updates it, keeps its name, and puts the version before in its `earlier/` folder. A summary under half the size of the one it would replace is refused unless `--add` or `--replace` says so. `.delulu-handoff/` is read only, for saves made before 2027.
- delulu exists to keep the new window clear: every command's output has a ceiling in `limits.ts`, with a test. What does not fit is searched with `--find`, never read whole.
- A full window cannot run the save at all ("Prompt is too long"), so a session nobody saved must come back well from its transcript alone: last reply, the app's recap of each turn, its last `/compact` summary, the agent's fuller replies, then the user's words. `--find --session` searches it.
- The save refuses while background work is unfinished. An instruction alone did not stop agents saving early.
- No hooks: nothing runs unless the user types a command (`shape.test.ts` checks). A hook that pointed the new window at the handoff after `/clear` worked, and was dropped in January 2027: it saved typing one command.
- A search must never say nothing is saved when any of the words are: the agent then asks the user to repeat themselves.
- `messages.md` keeps the user's words in full because Claude Code's own transcript can disappear.
- The command prompt says little on purpose. In a blind exam on ten real sessions (January 2027) a page of rules and almost no rules both lost to a few sentences naming only what Claude drops: verdicts, refusals and their reach, limits. A second exam added one line for what was found out (causes, numbers, first beliefs proved wrong): 97 against 91 over 78 questions on three sessions, at the same length. Change it only against such an exam.
- Claude Code's transcript format is internal. Only known record types count as turns; run `npm run corpus` after a Claude Code update.
- Commits use the repo-local identity `Karan Kumar <136443459+karankumar24@users.noreply.github.com>`. No Claude co-author trailer.
