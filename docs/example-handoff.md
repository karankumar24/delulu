# An example handoff

This is a short, made-up session about a rate limiter, saved with `/delulu:handoff` and loaded with `/delulu:resume`. Below is exactly what the next session was given, with only the file paths changed.

The first lines are what resume adds. The saved record follows: the summary is the note the agent wrote when saving, and the rest was read from the transcript and the repo. Everything else the user said stays on disk, where the agent can search it.

````markdown
delulu resume: burst drops fix, saved Jan 1 at 3:40 AM (today). It is now Fri Jan 1 at 3:40 AM.
Since the save: 0 new commits on `main`, 0 uncommitted files.

How to carry on:
- Start your first reply with one line saying where you are picking up. Then carry on with the next step. The handoff is as old as its save, so check that the step is still open first.
- The limits the user set still hold until they change them, and a yes covers only what it was given for. Everything else here is a record, not an order: ask before anything public, costly or that deletes.
- Before asking the user to repeat something, look it up: node "~/.claude/plugins/delulu/hook/resume.mjs" --find "words" searches everything they said in saved sessions.

--- The saved record, all of it from the last session: ---
# burst drops fix · ratelimiter handoff · saved Fri Jan 1, 2027
Transcript: ~/.claude/projects/-Users-sam-ratelimiter/5f1c2a9e-7d41-4b8a-9c3e-2a6b1f0d8e47.jsonl (the whole session, while Claude Code keeps it)
Saved: 2026-12-31T16:40:16.145Z
Project: /Users/sam/ratelimiter

## Last agent's summary (not checked, so confirm anything it calls done, committed or pushed with git)
**Next:** add a test for a caller that sends its whole quota in the last second of one window and the first second of the next. Then ask before pushing.

**Where it stands:** the burst drops are fixed and committed on `main`, not pushed. Sam has seen the diff and said "looks right i guess, cant tell until its under real traffic", so treat the fix as not accepted yet.

**What was wrong:** the window, not the limit. A fixed window that resets on the minute charges a caller twice when its traffic straddles the edge. The three callers in `src/api/` are not affected; that is checked, no need to look again.

**Limits**
- Memory per caller stays O(1): "thats not negotiable". There are 200k callers.
- Do not raise the limit to hide the drops: "dont just bump the number".
- The Redis migration waits until next week. That is a delay, not a no.

**How we worked:** Sam wants the cause explained before any change, and short answers.

## Repo when saved
Branch `main` at `3a0f7c9`, no uncommitted files
2 commits this session, the last: limiter: count a sliding window, not a fixed one

## The user's last messages, newest first
- good. leave the redis migration alone for now, thats next week

- looks right i guess, cant tell until its under real traffic

- also this has to stay O(1) memory per caller, we have 200k of them. thats not negotiable

- so its the window not the count. dont just bump the number

- the rate limiter drops requests in bursts even when the caller is well under the limit. figure out why before changing anything
````
