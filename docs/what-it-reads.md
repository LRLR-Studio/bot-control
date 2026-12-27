# What Bot Control reads, writes and starts

Everything is read on the computer that runs Orca. The plugin itself opens no connection to the internet and sends no file anywhere. The programs
it starts do what they always do: Orca's own command answers from the running Orca, and Google's `agy` asks Google for your limits with your own
sign-in. It is given no text of yours.

If a bot on your map lives on another **paired computer**, Orca asks that computer too. Each Orca you have saved is asked for its list of bots until
the bot is found. The one that has it is then asked for its workspaces, that bot's chats and the newest mail there: up to 1000 messages **of all bots
there**, not only of those on your map. "Bots on paired computers: Off" in the settings stops this (`"otherComputers": false` in the layout file).

The view in a browser is not supported in this version. It does not start unless your layout file turns it on.

"Usage", "Your prompts", "Gemini limits" and "Bots on paired computers" are in the settings, under **What is read**. The [layout file](layout-file.md) is `~/.config/bot-control/layout.json`.

### Places that are read

| Place | What for | Stops with |
|---|---|---|
| `~/Library/Application Support/orca/`: `orca-profile-index.json`, `orchestration.db`, `bot-items.sqlite`, `bot-work.sqlite`, `agent-session-domain.db`, `profiles/*/profile-state.db` (read-only) | What bots, workers, items and mail do now (mail up to 7 days back, at most 10,000 messages); opening a worker | [Turning the plugin off](../README.md#updating-turning-off-removing) |
| `~/.orca/bots/*/bot.json` | Names of the bots | Turning the plugin off |
| `~/.config/bot-control/` | Your layout file, and the pictures and the seats file it names | Removing the file |
| `~/.claude/projects/*-orca-bots-*/`, and the same in Orca's Claude profiles and in `$CLAUDE_CONFIG_DIR` if that is set | What you typed to your bots (last 24 hours) | Your prompts: Off |
| `~/.claude/projects/`, and the same in Orca's Claude profiles and in `$CLAUDE_CONFIG_DIR` if that is set | Token counts of all Claude Code sessions | Usage: Limits only, or Off |
| `~/.codex/sessions/` | Token counts of Codex | Usage: Limits only, or Off |
| `~/Library/Application Support/orca/agy-sessions/*/conversations/`, `~/.gemini/antigravity/conversations/`, `~/.gemini/antigravity-cli/conversations/` | Token counts of Gemini | Usage: Limits only, or Off |
| `~/.local/share/opencode/opencode.db` (or under `$XDG_DATA_HOME`), and OpenCode accounts kept by Orca | Token counts of OpenCode; API credit used, only with `usage.apiCredit` in the layout file | Usage: Limits only, or Off |
| `~/.claude.json`, or the one of Orca's active Claude account | The plan's name only | Usage: Off |
| `~/Library/Application Support/orca/orca-usage-readings.json` | Limits as Orca last read them | Usage: Off |
| The file named in `usage.remainingFile` | To see that it is Bot Control's own before it is written again | Taking `remainingFile` out of the layout file |

With "Your prompts: Off" and "Usage: Limits and tokens", the bots' Claude chats are still opened, to count tokens.

### Places that are written

| Place | What | Stops with |
|---|---|---|
| The plugin's own storage in Orca | The last map (with prompts while they are on), your answers, your choices, the panel's view; token counts per session file, with its path, working folder and session id; when workers started and ended; places of the prompt lines (no text); where the bots stand on the map; the Gemini plan's name and the id of `agy`'s empty conversation, with a short hash that shows whether the `agy` account changed; the last good layout file; hashes of the layout texts the settings wrote, to know a file of yours from one of theirs | Usage: Limits only or Off deletes the token counts, Off also the plan's name (the conversation's id stays, so that no second one is made). Your prompts: Off deletes the places and takes the prompts out of the map |
| The plugin's settings in Orca | Your name | Only written when you change it |
| The panel's `localStorage` | A copy of the map when it is larger than about 60 KB, the pictures, theme and motion | Your prompts: Off takes the prompts out |
| `~/.config/bot-control/remaining-usage.json`, or the place the layout file names | What is left of your limits, for other programs | Usage: Off, or `remainingFile: false`. It is only made if the layout file has `usage.remainingFile: true` or a place; otherwise it is written only where it is there already. If the layout file is gone, its last `usage` part still counts here |
| `~/.config/bot-control/layout.json` | Your projects, groups, bots, pictures, the other names bots use for you, and the choices Gemini limits and Bots on paired computers | Only written when you change one of these in the settings |
| `~/.config/bot-control/layout.by-hand.json` | The layout file as you last wrote it yourself | Only written when the settings write over a file of yours |
| `~/.config/bot-control/screen-*.webp` (`.png`, `.jpg`) | Pictures you chose in the settings, made small | Only written when you choose one; never deleted |
| `<temp folder>/bot-control-agy/` | An empty folder `agy acp` is started in | Gemini limits: Limits, or Off |

### Programs that are started

| Program | When | Stops with |
|---|---|---|
| `orca` (reading: `bot`, `worktree ps`, `orchestration`, `automations list`, `environment list`) | While a panel or browser page is open | Closing it |
| `orca account list` | With Usage, at most every 30 seconds, and at each press of Refresh usage | Usage: Off |
| `orca … --environment <name>` | Only when a bot of the map lives on another computer: `bot list` on each saved Orca until it is found, then `worktree ps`, its chats and the newest mail there, up to 1000 messages | Bots on paired computers: Off |
| `agy usage` | With Usage, at most every 5 minutes, where `agy` is at `~/.local/bin/agy` | Usage: Off, or Gemini limits: Off |
| `agy acp` | Only with Gemini limits: Limits and plan, once a day, hourly while it gives no name, and at each press of Refresh usage. Leaves one empty conversation in `agy`, and another when the account changed or that one is gone | Usage: Off, or Gemini limits: Limits (the default) |
| `tailscale` (`status`, `serve status`), `lsof` | Never, unless the layout file turns on the view in a browser | Taking `web` out of the layout file |
| `orca bot chats open`, `worktree activate`, `terminal switch`, `tab`, `window`; `open`, `pbcopy` | Only when you press something that opens a chat, worker, item or window | Not pressing it |
| `orca orchestration send` | Only when you answer a decision | Not pressing it |

SQLite may put its own empty helper files (`-shm`, `-wal`) beside a database that is read.

### When

- **Before the first panel is opened**: only the layout file and the names of Orca's Claude profile folders, and Usage where `remaining-usage.json` is in use, so that it stays fresh for the programs
  that read it.
- **While a panel is open**: all of the above.
- **After the panel was closed**: Orca does not tell the plugin. For up to 75 seconds it goes on as with an open panel. After that it only looks
  whether something changed: every 5 seconds in Orca's databases, every minute at your layout file. It reads the rest when you open a panel again.
  Where `remaining-usage.json` is in use, Usage is still read about every 8 minutes.
  It keeps looking while your bots work: Orca stops the plugin's worker only after about five minutes in which nothing happened.
  `orca plugin disable lrlr-studio.bot-control` stops it at once.
- **With the view in a browser turned on in the layout file**: the worker keeps running, and reads as with an open panel while a page is open.

If a choice under "What is read" cannot be read from storage, neither usage nor prompts are read. It is tried again by itself; a stored value this
version does not know needs a new choice.

## After removing it

Orca removes the plugin's files, its approval and the data it saved. These are not part of the plugin's files and can stay:

- `~/.config/bot-control/`: your layout file, the copy of the one you wrote by hand, the pictures, and `remaining-usage.json` if your layout file asked for it. Delete it yourself.
- `remaining-usage.json` at another place, if your layout file named one.
- `bot-control-agy/` in the temporary folder, and an empty conversation in `agy`: only with "Gemini limits: Limits and plan".
