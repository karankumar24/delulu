<div align="center">

<img src="docs/banner.png" alt="delulu" width="720">

# delulu is the solulu

**End a Claude Code session, open a fresh one, and pick up right where you stopped.**

<a href="https://github.com/karankumar24/delulu/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/karankumar24/delulu/ci.yml?branch=main&style=flat-square&label=ci" alt="ci"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT license"></a>

</div>

---

Sessions end. The context fills up, you hit a limit, or it's late. The next one starts blank, and you explain everything again. delulu saves the session you're in and hands it to the next one.

<table>
<tr>
<th width="50%">A fresh session</th>
<th width="50%">A fresh session with delulu</th>
</tr>
<tr>
<td valign="top">

> **You:** ok where were we
>
> **Claude:** I don't have any context from previous sessions. Could you tell me what you were working on?

</td>
<td valign="top">

> **You:** /delulu:resume
>
> **Claude:** Picking up the rate limiter from Sep 15: the sliding-window fix is committed but not pushed. Next is the test for a burst that straddles two windows.

</td>
</tr>
</table>

## Two commands

**`/delulu:handoff`** when you're done. If something is still running in the background, it waits for that first. Then it saves the session.

**`/delulu:resume`** in the next session, or in the same window after `/clear`. It loads the latest save, tells you what changed since, and carries on. Add a name to load that one, from any folder: `/delulu:resume rate limiter`.

Kept talking after a handoff? Run `/delulu:handoff` again and it updates the one you made, under the same name.

Forgot to save? The next resume notices, and can rebuild a handoff from the session you left.

Nothing runs in the background, and nothing is added to your project.

## What carries over

- A short summary of what the next session can't work out for itself: what you said about the work, what you turned down and why, the limits you set, how you like to work, and what's next. It loads whole and leaves the new window clear.
- What changed in the repo since the save.
- Every message you sent, word for word. These stay on disk, and the agent searches them instead of asking you to repeat yourself.

[See a full example.](docs/example-handoff.md)

## Install

Needs Node 22 or newer. In Claude Code:

```
/plugin marketplace add karankumar24/delulu
```

```
/plugin install delulu@delulu
```

If the commands don't show up, run `/reload-plugins`.

## Your data

Everything stays on your machine, in `~/.delulu`, which only your account can read. Saves are never deleted, and updating one keeps the version before it; delete any you don't want. Common key and password formats are redacted (images are not), but your messages are copied as you wrote them, so read a handoff before you share it. [SECURITY.md](SECURITY.md) has the details.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers the setup. MIT licensed.
