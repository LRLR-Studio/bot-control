# Bot Control

A live map of your Orca bots, for macOS. See which ones are working, who is messaging whom, and who is waiting for a decision from you.

[![A 13-second tour: bots of three game projects message each other, the owner answers a decision, opens one project, turns the map and zooms into a group](https://raw.githubusercontent.com/LRLR-Studio/bot-control/media/demo.webp)](https://github.com/LRLR-Studio/bot-control/blob/media/demo.mp4)

Click it for a sharper copy. The five seconds in which you can take an answer back are cut short in this video.

![Thirteen bots and three projects around their owner, two of them waiting for a decision](images/map.png)

The bots and projects in the video and the pictures are made up, and so is Sam, the owner in the pictures.

Bot Control is an unofficial plugin. It is not made, endorsed or supported by the makers of Orca, or by Anthropic, OpenAI or Google.

## Language

Choose **Settings → Language** or set `look.language` in `layout.json`. Auto follows the Orca panel locale or the web browser language. The browser saves its own choice. The status bar and desktop alerts follow the local choice. In Auto they use English until an Orca panel first provides its language after worker startup. After changing Orca’s language, return focus to the panel or reopen it. Orca provides no dedicated language event for the panel. Command names and the Your name field in Orca’s own settings remain in English. Unsupported locales use English.

English, Korean, Japanese, Simplified and Traditional Chinese, Spanish, French, German, Portuguese, Russian and Turkish are available. Some translations still need native review. Please suggest corrections with the language and where you saw the text, omitting private data.

## Outside the panel

The right status bar shows ◆ decisions and ● working bots on this computer. Click to open the next decision.
Each bot counts once, even with several chats and workers running. The panel’s filters do not change this count.
Use `outside.project` to limit the status bar to a project. A worker can count for the bot that started it even
without an item. If the worker runs in another bot’s active chat, both bots count.
Before the panel first loads, the status bar may count only some working bots because it can identify only those
with local links. Unrelated sessions leave confirmed counts alone. A dash means the count is uncertain,
for example because a required read failed or two current records disagree about the worker’s owner.

Use **Bot Control** in Orca’s command palette to open the panel, go to the next decision, find a bot or show Usage.
The proposed defaults are Cmd+Option+Shift+B to open and Cmd+Option+Shift+J for the next decision.
Review or change them in Orca’s keyboard shortcut settings. The status item stays on the right.

**Development folders.** The commands, shortcuts and status bar click target the installed
`lrlr-studio.bot-control` side panel. They may open a different copy or fail when testing `local.bot-control`.
Open the development panel from the sidebar instead.

Turn it off in Settings. Desktop notifications are opt-in. Start with the [guide](docs/for-ai.md) to choose events,
mute bots and projects, or set quiet hours. Orca may also issue its own alerts.
See [what changes when you update](#updating-turning-off-removing) before approving the update.

## What you see

**The map.** You are in the middle and your bots are around you. A card is lit while its bot works, and says how many of its chats and
workers are running. The lines are recent messages, between bots and from you to a bot. A line fades with time: after a single message it is gone in
about ten hours.

**The list.** On **Bots**, choose **List** to see your bots by project and group. Below 640 pixels the panel always shows the list.
It remembers your choice for wider windows, the groups you fold and the look you choose under **List look**.

- **Compact** starts with one row per bot. Click a group to fold it and keep its counts in view.
- **Now first** puts decisions, stuck bots and working bots in a separate pane. While the pointer or keyboard focus is inside,
  new arrivals go to the end and finished rows fade in place.
- **Detailed** adds chat, worker and wait counts on wide screens. Where there is no current task, it can show the first line
  of the latest chat message. Turn off **Your prompts** to hide those lines.

Press `/` to search bot names, old names, chat titles and current worker tasks. Filter by **to answer**, **working** or **stuck**.
Use ↑ and ↓ to select a bot, → and ← to show or hide its chats and workers, Enter to open its Home chat and Esc to clear the search.
Click ◆ to answer in place. The same five seconds to undo apply here.

**Bot details.** Click a bot’s name on the map or its **•••** button in the list to see **Chats**. **Needs you** comes first whenever a decision is waiting. Open a chat by its
title or a worker by its name. Use the arrow beside a chat to fold its workers. Tab moves between controls, Enter or Space activates
one, and Escape returns to the map or Work. **Open home chat** and the bot’s name in the heading go to Home.

The active chat count includes chats where the bot is answering. A chat can be idle while its workers run. Work counts each bot
with an active chat once. The panel lists up to 16 open chats per bot, including idle chats. It puts Home first and prioritises
known activity and direct chats over idle automation runs. A worker with no clear parent appears under **Other workers**.
A worker in a project may open its folder when Orca cannot select the tab. Check the message after you click.

**Now** includes work without a worker. Expand **Queue** for waiting items or **Activity** for messages, sessions and completed work.
Choose **Settings → Look → Bot details → Tasks** for the previous task view. Bot Control remembers this choice.

**Decisions.** When a bot waits for your answer, the **Work** tab says "needs you". The question is at the top of that list, with its options. Pick
one to send the bot a message from the plugin. You have five seconds to take it back. The item can still be waiting after delivery.
To reply in your own words as the owner, choose **Write in Orca**. This opens the original item without copying or sending anything.
Review the current question there, type your reply and submit it in Orca.

![A question from a bot, with two answers to pick from](images/decision.png)

**Work.** Items, workers and decisions in one list. Click a row to see its workers and steps, and to open the item or the bot's chat in Orca.

**Usage.** Limits and pace estimates for every agent connected in Orca (switchable between a compact Table view and a 7-day Timeline view), token counts from local session files grouped by agent and model over the last 24 hours or 7 days, and a **By bot** breakdown — click any bot to filter the chart and inspect its chats, workers, and models.

Expand Codex in either local Usage view to see credits left or an unlimited balance when Orca reports one for the active account. This also works with **Limits only**. [How credit readings stay local](docs/what-it-reads.md).

**Compare accounts.** Expand Claude, Codex or Antigravity in the local table or timeline. When several accounts are available, compare limits and reset times by account and model pool. Look for the active marker and each reading’s timestamp. A last observation can be out of date. Only the active account drives recommendations, alerts and exports. This view never switches accounts or combines their allowances.

**Projects.** If your bots belong to different projects, give each one a colour, its own tab and its place on the map in the settings.

![The settings beside the map: your name and picture, and three projects](images/settings.png)

| Point at a bot to see its chats and workers | Usage |
|---|---|
| ![The card of one bot, with lines from its chats to the workers they started](images/hover.png) | ![Limits, pace estimates, and tokens by agent, model and bot](images/usage.png) |

## Install

You need macOS and Orca 1.4.310 or later.

In Orca, open **Settings → Plugins**, search for **Bot Control** and choose **Install**. The
[plugin's page](https://orca.dev/plugins/lrlr-studio/bot-control) also has an **Open in Orca** button.
If the community catalog is missing, choose **Add marketplace** and add
`https://github.com/stablyai/orca-community-plugins.git` with the ref `main`.

From a terminal, install from the community catalog with

```sh
orca plugin install lrlr-studio.bot-control --catalog community
```

For a new install, review the access listed with `approval_required` before running the command Orca prints with `--approve`.

If the catalog fails to load, `orca plugin install LRLR-Studio/bot-control` installs directly from GitHub.
Orca labels direct Git installs **Unverified** because they have no catalog source. They follow Git tags on update.

### Before you approve

Bot Control runs as a normal program on your computer (`trusted-worker`). It could read your files, use the network and start other programs,
whatever the list in Orca says. This is what it does:

- **It reads** Orca's own data about your bots, what you typed to them in Claude Code in the last 24 hours, and the token counts in the session files of
  Claude Code, Codex, Gemini and OpenCode.
- **It writes** a backup of your preferences and state in Orca’s plugin storage. Settings, pictures and a backup of hand edits
  live in `~/.config/bot-control/`. On startup after an update from 1.1.1, a [one-time import](docs/layout-file.md#updating-from-111)
  can create or update `layout.json` before you open the panel. It adds only missing preferences with saved, non-default values.
  The plugin also places managed copies of `for-ai.md` and `layout.schema.json` there once per version.
  **Change it with your AI** copies instructions only when pressed. Paste them into the assistant you choose.
  For examples and the read-only checker, see [the AI guide](docs/for-ai.md). Browser choices stay on that device.
  The optional remaining usage file keeps its separate destination checks.
- **It starts** the `orca` command, and `agy` for your Gemini limits if you have it. An optional **Grok plan** check (off by default) can run local `grok whoami --format json` and `grok usage --json` only when Orca omits Grok’s plan, verifying email, period and reset time in memory. When you press something, it can start `open` to open an item or
  `pbcopy` to put text on your clipboard. `tailscale` and `lsof` run only in the unsupported browser view.
- **It sends nothing to the internet itself.** `agy` asks Google for your limits, and `grok` asks xAI only if you turn **Grok plan** on. If you have bots on a paired computer, Orca asks that computer.

You can turn off the prompts, the token counts, the Gemini limits, the Grok plan check and the questions to paired computers in the settings, under **What is read**.
The full list of files, programs and times is in [what it reads](docs/what-it-reads.md).

| Orca asks for | Why |
|---|---|
| `workspace:read` | To read the map again when a workspace is created, changed or removed |
| `agent:read` | To notice when an agent starts or stops |
| `settings:own` | To keep your name in Orca's plugin settings |
| `storage:own` | The last map (with titles, questions and message beginnings), your choices and a few caches. It stays until you uninstall |
| `notifications:show` | To show desktop notifications for events you choose. Notifications start off. |

## First steps

Open **Bot Control** in Orca's right sidebar, or run `orca plugin open lrlr-studio.bot-control`. Your bots are scattered around you, and there is
nothing you must set up. The settings button at the top right (two sliders) opens a page beside the map; in a narrow panel it takes the map's place, and
**Back** returns to it:

1. **You**: your name and a picture, instead of "You".
2. **+ Add project**: a name, a colour, and a tick for each bot that belongs to it. If the names of your bots begin alike (`SHOP-…`), it offers them as
   projects, all in one press.
3. Click a project for its pictures, its side of the map and its groups, or **All bots** to sort bots and change the name or symbol on a card.

Every change shows at once. **Undo** takes back changes to projects, bots and pictures.

The other way is a file, `~/.config/bot-control/layout.json`. The settings write the same file, so you can use both:

```json
{ "projects": [{ "name": "Cookbook" }], "bots": { "Search": { "project": "Cookbook" } } }
```

The map follows a change of the file within a minute; **Reload** shows it at once. Everything it can say is in [the layout file](docs/layout-file.md).
[`example/`](example/) is a larger one to copy; put your bots' names in it.

### In a center tab

In a macOS desktop trial with a development build, the map appeared in the center tab when we opened an empty
`view.botcontrol` file. Its size and modification time stayed the same. A display name change appeared in both views.
We did not verify the unsaved-change indicator, Cmd+S or answering decisions in the tab.

To try it, create an empty file whose name ends in `.botcontrol`, such as `view.botcontrol`, in a project you already have in Orca
and open it there. The tab and the side panel are designed to keep separate views and share settings and answers.

- Bot Control never creates the file and never reads or changes what is in it. It is a normal file of your project: Git shows it as new until you
  ignore or delete it.
- Opening a bot's chat can bring you to another workspace. The tab stays in the workspace of its file.
- The commands and the status bar item use the side panel. The tab needs the Orca desktop app.

## What does not work

- Windows and Linux.
- Lines from you to bots that do not run on Claude Code. Everything else about those bots is shown.
- Bots on a paired computer show only whether they work, their chats and their messages: no items, no decisions, no lines from you.
- More than four projects.
- Thousands of items at once. The panel shows some of them and says how many there are.
- An Orca data folder set with `ORCA_USER_DATA_PATH`.
- The view in a browser. The code is there, but it is off and not supported yet. Leave it off on a Mac that other people have accounts on:
  [why](docs/what-it-reads.md).

## Updating, turning off, removing

**Updating from 1.3.0 to 1.4.0.** This update adds no Orca permissions, commands, shortcuts or panels.
Usage now appears as one shared footer below both **Bots** and **Work** by default, **Others** reply drafts start on (copying drafts to review and submit in Orca), and the optional **Grok plan** local CLI check starts off. See the [changelog](CHANGELOG.md#140) for details.

**Updating from 1.2.0 to 1.3.0.** This update adds no Orca permissions, commands, shortcuts or panels.
The new **Even pace guide** starts off. **Completed workers** shows the ten most recent completions per bot
in the last 24 hours by default. See the [changelog](CHANGELOG.md#130) for details.

**Updating from 1.1.1 to 1.2.0.** Orca’s update policy requires your approval. The only new permission is
`notifications:show`. Desktop notifications stay off until you enable them. The update adds four commands
(Open panel, Next decision, Find a bot and Show usage), two [shortcuts](#outside-the-panel) and one status bar item.
It also registers a [center tab editor](#in-a-center-tab) for `.botcontrol` files. The editor adds no further permission.
Orca listed the editor and status bar item during approval of the macOS development build.
The review screen and preference import for an update from the installed 1.1.1 remain unverified.
The trial also left keyboard shortcuts, the status bar click and desktop alert delivery unconfirmed.
Orca accepted one notification request, but we could not confirm that a banner appeared.

```sh
orca plugin update lrlr-studio.bot-control
orca plugin disable lrlr-studio.bot-control
orca plugin enable lrlr-studio.bot-control
orca plugin uninstall lrlr-studio.bot-control
```

Turning it off keeps your choices and the saved map; turning it on again asks for your approval again. Uninstalling deletes them, and your name with
them. `~/.config/bot-control/` is yours and stays in both cases.
[What else can stay behind](docs/what-it-reads.md#after-removing-it).

## When something is wrong

If a bot's card says "Not read", Orca gave no answer for that bot. It is asked again with every read, at least once a minute while the panel is open.

If the panel says "Sync failed", press **Reload**. If that does not help, [open an issue](https://github.com/LRLR-Studio/bot-control/issues) with
the line that starts with "Last error" and the output of this command. Read it first and take out names you do not want to share.

```sh
orca plugin logs lrlr-studio.bot-control
```

## Changing it

[AGENTS.md](AGENTS.md) says how the code is divided and which rules it keeps.

## License

[MIT](LICENSE)

Agent symbols in `src/usage-logos.js` are original minimal geometric marks authored for Bot Control (no third-party brand logos bundled); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

All product names and trademarks belong to their respective owners. Their display identifies the corresponding agents connected in Orca and does not imply any affiliation with or endorsement by their owners. Bot Control is made independently of them and of the makers of Orca.
