---
description: "Save this session so a fresh one picks up where it stopped"
argument-hint: "optional: anything the next session should know"
allowed-tools: Bash(node:*)
---

First check your background work: agents, workflows and commands. If any of it has not finished, do not save yet. Tell the user what is still running, wait for it, take in what it found, and then save. Save early only when the user says to, or for something meant to keep running, such as a dev server: add `--now` after the name, and say in what you write that it was left running. Ask the user nothing else.

Then write what a fresh session needs to carry on exactly here, without the user explaining anything again. Write it your way. Size it to the session: a short one needs little, and a long one with a lot open needs the whole 12,000 characters. Use real dates.

Sessions like you tend to drop these, so make sure they are there:

- What the user said about each thing they were shown: their verdict in their own words, how sure they were and what they had actually seen. If they never reacted, say so.
- What is finished and should not be done or checked again, and what they like and want left alone.
- Each thing turned down, dropped or undone: who decided, the reason given at the time, and how far that reaches.
- What you found out: the biggest problems and what caused them, what tests and measurements showed with their numbers, and what was believed first and then proved wrong.
- Limits the user set, with their exact scope, and yeses that are not carried out yet.
- How you two were working: what they leave to you, how they want things shown and said, the tools and helpers they want used or avoided, and what annoyed them.
- Work in other chats that this one depends on or must not disturb.

If something was never settled, say that instead of guessing. Leave out what git or the code already shows.

If this session was handed off before, this updates that handoff: write the whole summary again, old and new in one.

Send it all in this one command, and show the user what it prints. The name is 2 or 3 plain lowercase words for what the session was about, like `checkout page fix`.

```
node "${CLAUDE_PLUGIN_ROOT}/hook/handoff.mjs" "<name>" <<'DELULU_END_OF_NOTE_7Q4X'
<what you wrote>
DELULU_END_OF_NOTE_7Q4X
```
