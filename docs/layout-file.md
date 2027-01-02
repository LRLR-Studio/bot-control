# The layout file and the settings

Projects, groups, pictures and what belongs to a bot are kept in one file. The settings (the button at the top right of the panel) write it for you; you can also write
it yourself, or do both. Without it Bot Control works as it is.

## Updating from 1.1.1

At startup, even with the panel closed, Bot Control checks the preferences it saved in Orca. It imports a preference
only if it can read the saved value, the value differs from the default and the field is missing from
`~/.config/bot-control/layout.json`. For example, if you turned **Your prompts** off in 1.1.1, the import adds
`read.prompts` set to `"off"` unless the file already specifies it.

The import creates the file only if it has something to add. In an existing file, your entries take precedence.
Once the import is complete, removing a field or deleting the file does not repeat it. If you remove
`read.usage` or `read.prompts`, Bot Control can still enforce the previous limit. Review these choices under **What is read**.

## What the settings do with it

- Changes to layout settings rewrite `~/.config/bot-control/layout.json` with two spaces of indentation. Unfamiliar fields
  stay in the file. A bot you had not entered is written by its id alone, so that nothing is lost when it is renamed in Orca; an entry of yours stays
  under the name or id you gave it. If its `name` is an older one of the bot, a new name on the card also brings `name` up to date and puts the old
  one into `was`. `orca bot list` shows which id is which.
- Before the import or a settings change replaces a hand-edited file, Bot Control saves a copy in `layout.by-hand.json`.
  To go back, rename that file to `layout.json`.
- If the file changed while you were in the settings, your next press writes nothing: it shows the new state and says so.
- A file that is not valid JSON is not touched. The settings say what is wrong and wait until it can be read. A `layout.json` that is a link is never
  written.
- Pictures you choose are made small in the panel and saved beside the file as `screen-….webp` (or `.png`, `.jpg`). They are never deleted, so that Undo can bring
  them back. You may delete those that `layout.json` no longer names.
- **Undo** goes back up to 20 changes, until Orca starts the plugin's worker anew. It does not undo the one-time import.

Only the file can set `seats`, `web`, `order`, `usage.apiCredit`, `usage.remainingFile` and `usage.notes`, the `style` of a mark,
`"role": "remote"`, and separate colours for light and dark.

## The file

Put a file at `~/.config/bot-control/layout.json`. The shortest useful one:

```json
{ "projects": [{ "name": "Cookbook" }], "bots": { "Search": { "project": "Cookbook" } } }
```

`Search` is a bot's name (or its id). The map follows within a minute; **Reload** shows it at once. A field that is left out has a default. An unknown
`side`, `color`, `role`, `icon` (a bot's symbol) or `style` (of a logo or a mark), and a `project` or `group` that is not in the file, is
passed over, and a line on the screen names the first one and counts the rest. Field names that are not known are ignored. [`example/`](../example/) has a larger file with pictures.

| Field | What it says |
|---|---|
| `owner.names`, `owner.photo` | Names your bots use for you, as a list (`["Sam"]`), up to 10, so that "waits for Sam" is understood; a picture of you. `owner.name` overrides the name in Orca |
| `shared.name`, `shared.icon` | Title and picture for the bots that belong to every project. Without a title they are **Shared** on the map and in the settings |
| `projects[]` | Up to four. The bots of a fifth stand without a project |
| `projects[].name`, `id`, `short` | Its title; a fixed id; a short title for narrow places. A name or an id is needed |
| `projects[].side` | `left`, `right`, `top` or `bottom` |
| `projects[].color` | `"#rrggbb"`, or `{ "light": …, "dark": … }` |
| `projects[].icon`, `logo` | Pictures. Every bot of the project wears `icon`. `logo` stands on the tab instead of the name: `{ "file": "logo.svg", "style": "plain" }`. `tint` draws it in the text's colour, `plate` puts it on black |
| `projects[].groups[]` | `{ "id", "name" }`: a circle inside the project. Up to 40 |
| `projects[].match` | A list such as `["SHOP-"]`: a bot without an entry goes into the project if its name begins like this. Up to 20 |
| `bots.<id or name>.project`, `group` | Where the bot belongs. `"project": "shared"` for all projects |
| `bots.<…>.role` | For a bot of a project: `manager` stands beside you, and `ops`, and `remote` for a bot on another computer, stand together in a circle named Coordination. For a shared bot (`"project": "shared"`), `manager` and `remote` stand above you and `ops` below you, with no Coordination circle. When there are no projects, `manager` stands beside you and there is no Coordination circle. When projects exist, a bot with no project keeps `member` as its role (though `remote` still gives it a card while nothing is heard from it). These three roles do not use `group`. Default `member` |
| `bots.<…>.label`, `order`, `icon` | The name on the card, the order, and one of the symbols below. The symbol shows only when the bot's project (or `shared`, for a bot of all projects) has no `icon` picture |
| `bots.<…>.name`, `was` | The bot's name, and a list of older ones (`["Old name"]`), to find it again after a rename |
| `seats` | A file with fixed places (advanced; `src/layout.js` says the form) |
| `usage.*` | What is read, written and drawn for Usage: the next table |
| `otherComputers` | `false` asks no paired computer. Default `true` |

Symbols: `bot`, `briefcase`, `calendar`, `code`, `compass`, `doc`, `eye`, `flag`, `flask`, `globe`, `hash`, `inbox`, `lifebuoy`, `map`, `pen`, `phone`,
`pull`, `radar`, `rocket`, `server`, `shield`, `ticket`, `translate`, `users`, `wrench`.

| Field of `usage` | Values | Default |
|---|---|---|
| `askGemini` | `"limits"`: ask `agy` for your Gemini limits. `"limits and plan"`: for the plan's name too (leaves an empty conversation in `agy`). `"no"`: do not ask | `"limits"` |
| `askGrok` | `"no"`: do not call `grok`. `"plan"`: only when Orca omits Grok’s plan, run local `grok whoami --format json` and `grok usage --json`, verify matching email, period and reset time in memory, and show only the verified plan name | `"no"` |
| `apiCredit` | `{ "monthlyUsd": 50, "since": "2026-05-01T09:00:00+02:00" }`: a monthly Claude API credit used through OpenCode, and when it began. Shows a bar with an estimate of what is used | none, no bar |
| `remainingFile` | Whether `remaining-usage.json` is written: what is left of your limits, for other programs. `"auto"`: only while it is there already. `true`, `false`. Or the place to write it, such as `"~/notes/remaining-usage.json"` | `"auto"`, at `~/.config/bot-control/remaining-usage.json` |
| `notes` | `{ "my_trial": { "ends": "2026-12-31", "note": "trial" } }`: lines of your own that are copied into that file. Up to five; a name has `a-z`, `0-9` and `_`; `ends` or `note` (80 letters) may be left out | none |
| `marks` | Pictures of your own for the AIs, instead of the coloured rings: `{ "claude": "claude.svg", "codex": { "file": "codex.svg", "style": "tint" }, "gemini": "gemini.svg" }`. `tint` draws it in the text's colour | none, rings |

A place for `remainingFile` starts with `~/` or your home folder and ends in `.json`. Bot Control writes nothing there, and a line on the
screen says so, when the place is outside your home folder, has `..` in it, leads out through a link, or holds a file that is something else;
an empty file or `{}` is filled.
A folder that is missing is made. When the file cannot be written, a line on the screen says so until it works again. A value of `usage` that is not understood counts as "no"; a mark that cannot be used leaves the ring.

Pictures are plain file names in the same folder: PNG, JPEG, WebP or SVG, 128 KB each, 180 KB together.
An SVG needs `xmlns="http://www.w3.org/2000/svg"`. It is drawn as a picture only, so a script in it does nothing.
The seats file is a plain JSON file name in the same folder, up to 256 KB.

## Rows of the settings

Under your name, the projects and the bots stand these choices. A row shows only where it can change something. Use the [generated choices table](for-ai.md) for all layout paths, presets and the checker.
Panel changes and file edits share the same file. A browser stores only its own presentation choices.

| Row | Choices (first is the default) | Shows |
|---|---|---|
| Theme | Follow Orca, Light, Dark | always |
| Motion | On, Calm, Off | always |
| Clock | 24-hour, 12-hour | always |
| Open on | Where I was, Bots, Work | always |
| Usage view | Table compares agents. Timeline shows their limits over time. Expand an agent in either local view to compare saved accounts. Switching views keeps the range and selected bot. | unless Usage is off |
| Bot details | Chats groups workers by chat. Tasks starts with the work in Now. Both put decisions first. | always |
| Work timeline | Off, On: a List and Timeline switch in Work, for the last 24 hours | always |
| Put off decisions | Off, On: fold a decision away for an hour or until tomorrow, in this Orca only | in Orca, not in a browser |
| Waiting times | Off, On: how long decisions waited and how long your answer took | always |
| Pictures for Claude, Codex, Gemini | The coloured ring, or a picture of yours, for each | unless Usage is off |
| Map layout | Scattered, Orbits | with no project, with one project without groups, or when bots without a project have a tab of their own; not while Places is Fixed, from your file |
| Group circles | On, Off | with groups |
| Project areas | Off, On | with two or more projects, while the All projects tab is not off |
| All projects tab | On, Open first, Off | with two or more projects |
| Lines stay | About 10 hours, About 3 hours, A day: how long the line of a single message can be seen | always |
| Places | Fixed, from your file; Automatic | with a `seats` file |
| Usage | Choose **Limits and tokens** to count tokens across all local AI sessions or **Limits only** to skip session files. Both show available credits in local Codex details. **Off** also stops updates to `remaining-usage.json`. | always |
| Your prompts | Show, Off | always |
| Gemini limits | Limits, Limits and plan, Off | unless Usage is off |
| Grok plan | Plan, Off: optional local `grok whoami` and `grok usage` check only when Orca omits Grok’s plan (email, period and reset verified in memory) | unless Usage is off |
| Bots on paired computers | On, Off | always |

**Web usage details** is a file-only choice. With web access and Limits and tokens enabled, `web.usageDetails` in `layout.json` allows a browser to request per-bot usage with anonymous chat and worker labels. It defaults to `false`. Chat and task titles are excluded.

**Reset look and map** puts the choices of Look and Map back, but not the pictures. With two or more projects, the **All** tab shows everyone together; Shift and the arrow
keys move between pages.
