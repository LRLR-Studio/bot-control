# Bot Control

A live map of your Orca bots, for macOS. See which ones are working, who is messaging whom, and who is waiting for a decision from you.

[![A 13-second tour: bots of three game projects message each other, the owner answers a decision, opens one project, turns the map and zooms into a group](https://raw.githubusercontent.com/LRLR-Studio/bot-control/media/demo.webp)](https://github.com/LRLR-Studio/bot-control/blob/media/demo.mp4)

Click it for a sharper copy. The five seconds in which you can take an answer back are cut short in this video.

![Thirteen bots and three projects around their owner, two of them waiting for a decision](images/map.png)

The bots and projects in the video and the pictures are made up, and so is Sam, the owner in the pictures.

## What you see

**The map.** You are in the middle and your bots are around you. A card is lit while its bot works, and says how many of its chats and
workers are running. The lines are recent messages, between bots and from you to a bot. A line fades with time: after a single message it is gone in
about ten hours.

**Decisions.** When a bot waits for your answer, the **Work** tab says "needs you". The question is at the top of that list, with its options. Pick
one, and the answer goes to the bot as a message. You have five seconds to take it back.

![A question from a bot, with two answers to pick from](images/decision.png)

**Work.** Items, workers and decisions in one list. Click a row to see its workers and steps, and to open the item or the bot's chat in Orca.

**Usage.** What is left of your Claude and Codex limits (and Gemini's, if you have `agy`, the command of Google's Antigravity), and the tokens used on
this computer in the last 24 hours or 7 days, by bot and by model.

**Projects.** If your bots belong to different projects, give each one a colour, its own tab and its place on the map in the settings.

![The settings beside the map: your name and picture, and three projects](images/settings.png)

| Point at a bot to see its chats and workers | Usage |
|---|---|
| ![The card of one bot, with lines from its chats to the workers they started](images/hover.png) | ![Limits that are left, and tokens by model and by bot](images/usage.png) |

## Install

You need macOS and Orca 1.4.310 or later.

From a terminal:

```sh
orca plugin install LRLR-Studio/bot-control
```

This stops with `approval_required`, lists what the plugin gets, and prints the command to run again with `--approve`.

In Orca, open **Settings → Plugins**, search for **Bot Control** and choose **Install**. If it is not there, choose **Add marketplace** first and add
`https://github.com/stablyai/orca-community-plugins.git` with the ref `main`. The
[plugin's page](https://orca.dev/plugins/lrlr-studio/bot-control) has an **Open in Orca** button. If the community catalog fails to load, use the
terminal command above.

### Before you approve

Bot Control runs as a normal program on your computer (`trusted-worker`). It could read your files, use the network and start other programs,
whatever the list in Orca says. This is what it does:

- **It reads** Orca's own data about your bots, what you typed to them in Claude Code in the last 24 hours, and the token counts in the session files of
  Claude Code, Codex, Gemini and OpenCode.
- **It writes** to its own storage in Orca. When you change projects, bots, pictures, other names bots use for you, Gemini limits or paired
  computers in the settings, it writes your layout file, a copy of the one you wrote by hand, and the pictures, all in `~/.config/bot-control/`. It
  writes other files only if your layout file asks for it, or if one that it wrote before is still there.
- **It starts** the `orca` command, and `agy` for your Gemini limits if you have it. When you press something, it can start `open` to open an item or
  `pbcopy` to put text on your clipboard. `tailscale` and `lsof` run only in the unsupported browser view.
- **It sends nothing to the internet itself.** `agy` asks Google for your limits. If you have bots on a paired computer, Orca asks that computer.

You can turn off the prompts, the token counts, the Gemini limits and the questions to paired computers in the settings, under **What is read**.
The full list of files, programs and times is in [what it reads](docs/what-it-reads.md).

| Orca asks for | Why |
|---|---|
| `workspace:read` | To read the map again when a workspace is created, changed or removed |
| `agent:read` | To notice when an agent starts or stops |
| `settings:own` | To keep your name in Orca's plugin settings |
| `storage:own` | The last map, your choices and a few caches |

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

## What does not work

- Windows and Linux.
- Lines from you to bots that do not run on Claude Code. Everything else about those bots is shown.
- Bots on a paired computer show only whether they work, their chats and their messages: no items, no decisions, no lines from you.
- More than four projects.
- Thousands of items at once. The panel shows some of them and says how many there are.
- An Orca data folder set with `ORCA_USER_DATA_PATH`.
- The view in a browser. The code is there, but it is off and not supported yet.
- Languages other than English.

## Updating, turning off, removing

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

Claude, Codex, Gemini, OpenAI and OpenCode are names that belong to their owners. Bot Control is made independently of them and of the makers of Orca.
