# What Bot Control reads, writes and starts

Everything is read on the computer that runs Orca. The plugin itself opens no connection to the internet and sends no file anywhere. The programs
it starts do what they always do: Orca's own command answers from the running Orca, and Google's `agy` asks Google for your limits with your own
sign-in. It is given no text of yours.

If a bot on your map lives on another **paired computer**, Orca asks that computer too. Each Orca you have saved is asked for its list of bots until
the bot is found. The one that has it is then asked for its workspaces, that bot's chats and the newest mail there: up to 1000 messages **of all bots
there**, not only of those on your map. "Bots on paired computers: Off" in the settings stops this (`"otherComputers": false` in the layout file).

When you choose **Detailed** under **List look** and leave **Your prompts** on, the panel can show the first line
of the last message in each bot’s most recently active chat, up to 160 characters. It comes from the chat list
Orca already returns. The plugin leaves this preview out of saved maps and live updates. Compact and Now first
receive no preview. Turning off **Your prompts** removes the preview from Detailed too.
The status bar starts enabled. It watches local database revisions and reads the open decisions, waiting items,
active dispatches and chat turn identifiers needed for counts. For the working count it reuses recent panel data and live
updates. Without a recent panel read it matches running turns and dispatches to local bots. When a link is missing it checks
existing bot work, creator and worker session IDs, and chat and dispatch links on items in the same four databases.
It reuses the same starter relationships for workers without an item. An ordinary session or worker without a bot
connection does not erase known activity. A failed lookup needed to identify the starter or a conflict between
owners makes the count uncertain. It does not read chat text for this count. Turning off the working field stops these activity lookups.
While decisions can be put off, it also reads when each open decision was asked
and last changed, from the same file, to tell the same question from a new one. It never requests a full panel snapshot. If desktop
notifications are enabled, it also checks recent worker outcomes and stores a bounded set of event digests to avoid repeats.
Titles are opt-in. The optional quota field and quota alerts share Usage readings. With Usage enabled and no remaining file,
they check connected account limits at most once per minute without reading token histories or running agy. Disable both features to stop these background checks.
After an update from 1.1.1, Bot Control can create or update `~/.config/bot-control/layout.json` at startup, even before
you open the panel. The [one-time import](layout-file.md#updating-from-111) copies only saved preferences that differ from
their defaults and are missing from the file. If none qualify, the import leaves the file alone.

Bot Control updates private copies of `for-ai.md` and `layout.schema.json` once per version. Only pressing the AI button requests clipboard text.
A Bot Control command can invoke the local Orca CLI to open its own sidebar panel.

The browser never receives these chat previews, even when its list uses Detailed.

The view in a browser is not supported in this version. It does not start unless your layout file turns it on. When on, it serves only read-only requests (`status`, `snapshot`, `messages`, `usage`, `usageBot`, `saved`, `art`, `plans`) through an allow-list in `src/web.mjs`, aliasing chat tokens and stripping paths. Per-bot usage details (`usageBot`) in the browser view are **off by default** (`web.usageDetails: false`): when off, the server refuses `usageBot` with `403` before invoking the worker and opens no files. Only when you explicitly set `web.usageDetails: true` in `layout.json` can the browser view request `usageBot` (rate-limited), and the server minimizes the response to anonymous labels (`Home`, `Chat 1`, `Worker 1`), agent/model names and token counts—never chat titles, past titles, worker task titles, raw dispatch/session IDs, paths or secrets (only a bot's live Home chat keeps its aliased token for the already-permitted Mac link). Inside the Orca app panel, clicking a bot under Usage asks the worker on demand (`usageBot`) for that bot's chat titles, worker task titles, agent/model names, status and token counts, using the in-memory session totals and a stat-cached read-only lookup of Orca's local databases (`agent-session-domain.db`, `orchestration.db`, `bot-work.sqlite`; no message bodies or specs).

**Who can open the browser view.** The server listens on `127.0.0.1` only, and Tailscale Serve is meant to be the one way in. Every request must
carry your own Tailscale sign-in and come from a device named in `web.devices`. An empty or unreadable list, or an identity that cannot be read, lets
nobody in. One limit remains: **if other people have accounts on this Mac, leave the view off.** A program run by another macOS account can connect to
`127.0.0.1` directly and forge the headers Tailscale sets. Bot Control refuses such programs of your own account, but its check (`lsof`, run as you) cannot
tell a program of another account from Tailscale. That person would need to know your Tailscale sign-in, this Mac's name and the address of a listed device. They
could read what the view shows, and could not answer, open or change anything.

**What a browser keeps.** The page keeps no copy of the map or the messages. It keeps your look choices, the places of the bots on the map and the
pictures you chose in that browser's `localStorage`, and a session cookie until the browser drops it. Taking a device off `web.devices` stops its
access from the next request on and ends its open page, but does not delete these. Clear the site's data in that browser to remove them, above all on a
device you give away. What was on the screen, or in a screenshot, stays with whoever has it.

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

**Compare accounts** uses the existing local account list and Orca’s usage history in both enabled Usage modes. Claude and Codex can include inactive readings. Antigravity can supply cached readings for saved Google accounts. A separate Gemini CLI or OpenCode Go meter cannot identify the owner of an OpenCode profile. OpenCode profiles show their active marker without borrowed quotas.

Bot Control checks the provider, local host, account slot, pool and time window before estimating pace. It labels old or history-only values with the last observation time and withholds forecasts. A reading loses its current status at reset or after 20 minutes. The comparison ignores observations older than 14 days. For a system login, it requires matching identities in the same response and never uses the shared slot’s history. Account numbers last only in memory and can change after a restart. No extra account requests are made. The comparison stays out of the browser, logs, saved data, exports, notifications and status bar.

With either Usage mode enabled, expand Codex in the local table or timeline to see the active account’s credit balance or an explicit unlimited allowance. Bot Control uses only the existing Orca account response, with no extra request. A reported zero appears as 0. A missing, failed, mismatched or expired reading leaves the row out. Readings expire after 20 minutes or sooner if Orca reports an earlier expiry.

Credits are separate from money, quota percentages and reset counts. Bot Control keeps them in memory only and excludes them from the browser view, logs, saved data, remaining-usage.json, alerts and worker selection.

### Places that are written

| Place | What | Stops with |
|---|---|---|
| The plugin's own storage in Orca | The last map: names of bots and chats, titles, questions and wait notes of items, worker titles, and subjects and beginnings of recent messages (with prompts while they are on). It is replaced while you use the plugin, and has no expiry: it stays while the plugin is off or unused, until you uninstall. For each decision you put off, the plugin stores the item ID, a hash of the question and timestamps. The reminder record omits the question text. Also your answers, your choices, the views of the panel and of the center tab; token counts per session file, with its path, working folder and session id; when workers started and ended; places of the prompt lines (no text); where the bots stand on the map; the Gemini plan's name and the id of `agy`'s empty conversation, with a short hash that shows whether the `agy` account changed; the last good layout file; hashes of the layout texts the settings wrote, to know a file of yours from one of theirs | Usage: Limits only or Off deletes the token counts, Off also the plan's name (the conversation's id stays, so that no second one is made). Your prompts: Off deletes the places and takes the prompts out of the map |
| The plugin's settings in Orca | Your name | Only written when you change it |
| The panel's `localStorage` | A copy of the map when it is larger than about 60 KB, the pictures, theme and motion | Your prompts: Off takes the prompts out |
| `~/.config/bot-control/remaining-usage.json`, or the place the layout file names | What is left of your limits, for other programs | Usage: Off, or `remainingFile: false`. It is only made if the layout file has `usage.remainingFile: true` or a place; otherwise it is written only where it is there already. If the layout file is gone, its last `usage` part still counts here |
| `~/.config/bot-control/layout.json` | Projects, groups, bots, picture references, names, display and reading choices, status bar and notification settings | When you change these settings or when the one-time import from 1.1.1 adds missing non-default preferences |
| `~/.config/bot-control/layout.by-hand.json` | A backup of your hand-edited layout | Before a settings change or the one-time import replaces a hand-edited file |
| `~/.config/bot-control/screen-*.webp` (`.png`, `.jpg`) | Pictures you chose in the settings, made small | Only written when you choose one; never deleted |
| `<temp folder>/bot-control-agy/` | An empty folder, open to your account only, that `agy acp` is started in. If it is a link, belongs to somebody else or others can write in it, `agy acp` is not started and the plan has no name | Gemini limits: Limits, or Off |
| `<temp folder>/bot-control-grok/` | An empty folder, open to your account only, that `grok` is started in. If it is a link, belongs to somebody else or others can write in it, `grok` is not started and no Grok CLI plan is read | Grok plan: Off (the default), or Usage: Off |

### Programs that are started

| Program | When | Stops with |
|---|---|---|
| `orca` (reading: `bot`, `worktree ps`, `orchestration`, `automations list`, `environment list`) | While a panel or browser page is open | Closing it |
| `orca account list` | With Usage, at most every 30 seconds, and at each press of Refresh usage. Reads the limits, status and plan names of all agents connected in Orca; emails and account ids are discarded in the worker and never sent to the panel | Usage: Off |
| `orca … --environment <name>` | Only when a bot of the map lives on another computer: `bot list` on each saved Orca until it is found, then `worktree ps`, its chats and the newest mail there, up to 1000 messages | Bots on paired computers: Off |
| `agy usage` | With Usage, at most every 5 minutes, where `agy` is at `~/.local/bin/agy` | Usage: Off, or Gemini limits: Off |
| `agy acp` | Only with Gemini limits: Limits and plan, once a day, hourly while it gives no name, and at each press of Refresh usage. Leaves one empty conversation in `agy`, and another when the account changed or that one is gone | Usage: Off, or Gemini limits: Limits (the default) |
| `grok whoami --format json`, `grok usage --json` | Only when Grok plan is set to Plan (off by default) and Orca omits Grok’s plan. Runs with a minimal environment (excluding `ORCA_PAIRING_CODE`, `ORCA_ENVIRONMENT` and unrelated variables) under a single shared 8-second cap across subcommands, checks exact account email before and after `usage` plus period and reset time in memory only, never reads auth files or tokens, never overrides an Orca-verified plan or usage limits, and never writes emails or raw output to disk, logs or the browser view. Cache limitation: while the in-memory plan cache (up to 6 hours, bounded by `resetsAt`) is active for an unchanged Orca account and reset cycle, switching or signing out of only the local `grok` CLI is not detected until the next manual Refresh, reset-cycle change or cache expiry | Usage: Off, or Grok plan: Off (the default) |
| `tailscale` (`status`, `serve status`), `lsof` | Never, unless the layout file turns on the view in a browser | Taking `web` out of the layout file |
| `orca bot chats open`, `worktree activate`, `terminal switch`, `tab`, `window`; `open`, `pbcopy` | Only when you press something that opens a chat, worker, item or window | Not pressing it |
| `orca orchestration send` | Only when you answer a decision | Not pressing it |

If the environment Orca was started in sets `ORCA_CLI_COMMAND`, `AGY_CLI_COMMAND` or `GROK_CLI_COMMAND`, the program named there is started instead of `orca`, `agy` or `grok` (for `grok`, only a verified trusted local executable path is accepted).
Normally none of them is set.

When a command fails, its name, exit code and Orca's own error message (up to 300 characters, with home paths and what looks like a secret taken out)
go to the plugin's log and the panel. An answer that cannot be read is told by its length only.

SQLite may put its own empty helper files (`-shm`, `-wal`) beside a database that is read.

### When

- **Before the first panel is opened**: only the layout file, the names of Orca's Claude profile folders, whether Orca's four databases are there (`orchestration.db`,
  `bot-items.sqlite`, `bot-work.sqlite`, `agent-session-domain.db`), what the status bar and the notifications need (above), and Usage where `remaining-usage.json` is in use, so that it stays fresh for the programs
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
