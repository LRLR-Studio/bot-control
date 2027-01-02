# Change Bot Control with your AI

Ask what the owner wants. Change only Bot Control's own settings. Work locally and keep private values out of replies. Do not edit Orca’s files, databases, storage, commands or other plugins. Never install anything to make a setting work.

## Before editing

To compare accounts for the same model, expand the provider in the local Usage table or timeline and open **Compare accounts**. Respect `read.usage`, `look.hideUsage` and `usage.hidden`. Account numbers are temporary local aliases. The active mark identifies the current login. Keep last observations separate from verified readings. Never add balances, assign token histories to accounts by model name, request credentials, switch accounts or change worker selection.

For Codex credits, use the local Usage view and expand Codex. Both `read.usage` values `full` and `limits` support this. Respect `off`, `look.hideUsage` and `usage.hidden`. A missing row means the balance is unavailable. Only an explicit zero means zero. Leave `usage.apiCredit`, the remaining file and worker selection unchanged. Never fetch credentials or query a provider to fill a missing balance.

Obtain explicit permission before enabling or widening web access, changing `usage.remainingFile`, reading more data (including prompts, transcripts, paired machines, account queries or background checks), turning on notifications, or deleting any picture or bot entry. Do not infer approval from a request for a different appearance. Never automatically send a message or follow a link in a layout.

On startup after an update from 1.1.1, a one-time import can create or update `layout.json` before the panel opens. It adds only missing preferences with saved, non-default values. If the file appears or changes while you work, read it again and merge your edits before writing.

1. Open `~/.config/bot-control/layout.json` as a plain UTF-8 file. An absent file can start with `{}` after checking it is truly absent. If access fails, JSON is invalid, or a link is involved, stop and report it. Preserve the existing contents. The plugin ships `<plugin>/docs/for-ai.md` and `<plugin>/layout.schema.json`. Its managed copies are `~/.config/bot-control/for-ai.md` and `~/.config/bot-control/layout.schema.json`.
2. Keep a private (0600), dated byte-for-byte backup in this folder. Read before changing. Merge just the requested fields into the original objects and arrays. Leave unrelated and unfamiliar keys intact. Use JSON values, including real booleans, numbers and lists. Do not put CSS, scripts, secrets or absolute image paths here.
3. Write a temporary plain JSON file in the same folder with mode 0600. Run `node "<plugin>/tools/check-layout.mjs" "<temporary-file>" --base "<original-file>" --json` where `<plugin>` is the installed Bot Control folder containing `orca-plugin.json`. The tool only reads. Omitting the filename checks the active layout. Omit `--base` for a new layout. With a base, only identical unfamiliar fields at their original paths are accepted and listed in `preserved`. New typos, changed or removed unfamiliar values, and invalid known values fail. Use the unchanged original backup as the base for the final check. Require exit 0, nonempty parseable JSON, `ok: true`, an empty `issues` array and the intended `effective` values. Stop on empty output or any failure. Effective choices use file defaults for omitted values. Prior restrictions can still be tighter after migration. Never dismiss an unknown field by deleting it.
4. Compare the original bytes again. If another editor changed them, re-read and merge, then validate again. Otherwise atomically rename the temporary file over the original. Keep the file below 256 KB. Validate the result and report just the fields changed.
5. With the panel open, use Reload or wait for the next read (normally within one minute). Startup choices take effect when reopened. Confirm with the owner. Browser appearance is local to that browser.

A broken file leaves the last readable layout on screen. A bad presentation field uses its default. A bad reading choice stops that read. Settings shows a warning. A conflicting panel edit is rejected so the owner can retry. Restore a backup by the same compare, check and rename procedure, keeping unrelated later edits. Check that restored reading and alert choices are still authorised. The panel also keeps the last hand-edited file as `layout.by-hand.json` before replacing it. Undo covers the last 20 panel layout edits during this worker session. Reset look and map preserves reading choices.

## Choices

With `look.language` set to `auto`, the panel uses Orca’s language. After the worker starts, the status bar and desktop notifications can appear in English until a panel opens and provides its locale. The read-only web view follows the browser language by default and keeps its language choice in that browser. Changing the web language does not change the host setting.

Use nested objects. For example `look.theme` means `{"look":{"theme":"dark"}}`. The choices below use the stored spelling. The panel presets change only presentation. Standard and Reset look and map restore all presentation defaults, including text size, map view, list filters, folds and colours. They leave reading choices, identity, status bar and notifications alone. Simple reduces motion and detail. Everything favours details and worker cards. Find a bot temporarily shows the list. Clear the query and press Escape to leave search. Choosing a view explicitly sets the preferred view. For closer rows choose `look.density=compact`. The separate `list.look=compact` selects the one-line format. By default, Usage appears as one shared footer below both Bots and Work; set `look.hideUsage` to `"on"` to hide it or `look.tabOrder` to `"usageFirst"` to place it above both views.

<!-- start choices -->
| Path | Choices | Default | Where | Meaning |
|---|---|---|---|---|
| `outside.enabled` | "on", "off" | `"on"` | menu | Show local activity in the right status bar. |
| `outside.fields` | list of strings | `["decisions","working"]` | file | Choose decisions, working, stuck or limit. |
| `outside.hideZero` | "off", "on" | `"off"` | file | Hide the status item when all chosen counts are zero. |
| `outside.project` | text | `""` | file | Restrict counts to a project id. Empty means all projects. |
| `notifications.enabled` | "off", "on" | `"off"` | menu | Alert on newly observed events. Off until enabled. |
| `notifications.events` | list of strings | `["decision","failure"]` | file | Choose decision, failure, stopped, finished or limit. |
| `notifications.below` | 10, 5, 15, 20, 25, 30, 50 | `10` | file | Notify at or below this percentage of remaining usage. |
| `notifications.quiet` | text | `""` | file | Local time HH:MM-HH:MM. Empty disables quiet hours. |
| `notifications.mutedBots` | list of strings | `[]` | file | Local bot IDs to exclude from alerts. |
| `notifications.mutedProjects` | list of strings | `[]` | file | Project IDs to exclude from alerts. |
| `notifications.titles` | "off", "on" | `"off"` | file | Include sanitised task titles in system alerts. |
| `owner.name` | text | `""` | menu | Override the display name from Orca. Up to 40 characters. |
| `look.language` | "auto", "en", "ko", "ja", "zh-CN", "zh-TW", "es", "fr", "de", "pt", "ru", "tr" | `"auto"` | menu | Follow Orca in the panel and the browser language on the web, or choose a language. Unsupported languages use English. |
| `look.theme` | "orca", "light", "dark" | `"orca"` | menu | Follow Orca or select a theme. |
| `look.motion` | "on", "calm", "off" | `"on"` | menu | Reduce or stop animation. |
| `look.clock` | "24h", "12h" | `"24h"` | menu | Choose the clock format. |
| `look.open` | "last", "bots", "work" | `"last"` | menu | Restore the last tab or start on Bots or Work. |
| `list.look` | "compact", "first", "detailed" | `"compact"` | menu | Use one line, put current work first or add details. |
| `look.botView` | "map", "list" | `"map"` | Bots | The default above 639 pixels. |
| `list.folded` | list of strings | `[]` | Bots | Group keys saved when folding a list. |
| `look.botDetails` | "chats", "tasks" | `"chats"` | menu | Group workers by chat or start with Now. |
| `look.completedPreview` | "10", "5", "20" | `"10"` | menu | Preview the latest completed workers per bot in the last 24 hours. Show more reveals the rest. |
| `usage.view` | "table", "timeline" | `"table"` | menu | Compare providers or show reset times. |
| `usage.display` | "left", "used" | `"left"` | menu | Show rate limits as percentage left or percentage used. |
| `usage.paceGuide` | "off", "on" | `"off"` | menu | In agent details, show how much is left versus an even pace and the average rate allowed until reset. |
| `look.timeline` | "off", "on" | `"off"` | menu | Add a List and Timeline switch to Work: when each bot’s workers ran and what waited for you in the last 24 hours. |
| `look.putOff` | "off", "on" | `"off"` | menu | Leave a waiting decision out for an hour or until tomorrow, also from the status bar and alerts. In this Orca only. Nothing is sent. |
| `look.answerTimes` | "off", "on" | `"off"` | menu | Show how long each decision has waited, and how long your answer took. |
| `look.otherReply` | "on", "off" | `"on"` | menu | Show an inline Other field on question cards to draft, review, copy, and finish in the original Orca item. |
| `map.layout` | "scatter", "orbit" | `"scatter"` | menu | Arrange ungrouped bots. |
| `map.groupCircles` | "on", "off" | `"on"` | menu | Outline groups. |
| `map.projectAreas` | "off", "on" | `"off"` | menu | Colour project areas on All. |
| `map.allTab` | "on", "first", "off" | `"on"` | menu | Show All or open it first. |
| `map.traces` | "10h", "3h", "day" | `"10h"` | menu | Fade single messages after about this long. |
| `map.places` | "file", "auto" | `"file"` | menu | Use the seats file or automatic placement. |
| `read.usage` | "full", "limits", "off" | `"full"` | menu | Full also reads session token records. Off stops the remaining file. |
| `read.prompts` | "on", "off" | `"on"` | menu | Show prompt lines and allow Detailed previews. |
| `look.fontSize` | "normal", "large", "small" | `"normal"` | menu | Scale text outside the fixed map cards. |
| `look.density` | "normal", "compact", "roomy" | `"normal"` | menu | Change list and detail spacing. |
| `look.tabOrder` | "default", "workFirst", "usageFirst" | `"default"` | file | Place Work first in the tabs, or place Usage above Bots and Work. |
| `look.hideWork` | "off", "on" | `"off"` | file | Hide the Work tab. |
| `look.hideUsage` | "off", "on" | `"off"` | file | Hide the Usage footer on Bots and Work without changing background export. Use read.usage to stop reading. |
| `look.hiddenBots` | list of strings | `[]` | file | Bot IDs to omit from Bots. Work and decisions remain available. |
| `look.accent` | #rrggbb or empty | `""` | file | Highlight controls with a six-digit hex colour. |
| `look.needsColor` | #rrggbb or empty | `""` | file | Colour for waiting decisions. |
| `look.workingColor` | #rrggbb or empty | `""` | file | Colour for running work. |
| `look.quietColor` | #rrggbb or empty | `""` | file | Colour for waits. |
| `look.failedColor` | #rrggbb or empty | `""` | file | Colour for failures. |
| `map.pictures` | "on", "off" | `"on"` | file | Show pictures on map cards. |
| `map.task` | "on", "off" | `"on"` | file | Show current tasks on the map. |
| `map.time` | "on", "off" | `"on"` | file | Show elapsed time on cards. |
| `map.workers` | "on", "off" | `"on"` | file | Show worker counts on cards. |
| `map.cardSize` | "normal", "small" | `"normal"` | file | Scale the contents of bot cards. |
| `map.tilt` | "default", "flat", "tilted" | `"default"` | file | Initial map angle. |
| `map.zoom` | "normal", "near", "far" | `"normal"` | file | Initial map zoom. |
| `map.lineWidth` | "normal", "thin", "bold" | `"normal"` | file | Change message line weight. |
| `map.lineMotion` | "on", "calm", "off" | `"on"` | file | On flies along the line. Calm highlights only the destination. Off suppresses both effects. |
| `map.workerCards` | "default", "on", "off" | `"default"` | file | Follow the last choice or force worker cards on or off. |
| `map.quietMinutes` | 30, 10, 15, 45, 60, 90, 120 | `30` | file | Minutes without worker activity before a quiet warning. This does not stop a worker or change command waits. |
| `list.sort` | "layout", "name", "recent" | `"layout"` | menu | Sort within groups. |
| `list.hideIdle` | "off", "on" | `"off"` | menu | Exclude idle bots until searching. |
| `list.hideColumns` | list of strings | `[]` | file | Hide task, counts or time in list rows. |
| `list.filters` | "on", "off" | `"on"` | file | Show activity filters above the list. |
| `usage.order` | list of strings | `[]` | file | Provider IDs to place first. |
| `usage.hidden` | list of strings | `[]` | file | Omit these provider IDs from the limits comparison. |
| `usage.range` | "last", "24h", "7d" | `"last"` | file | Start with this period or restore the last. |
| `usage.warningPercent` | 0, 5, 10, 15, 20, 25, 30, 50 | `0` | file | Highlight limits at this percentage left. Zero disables this warning. |
<!-- end choices -->

## Projects, people, pictures and access

| Path | Meaning |
|---|---|
| owner.names, owner.photo | Up to ten aliases and a picture filename. owner.name overrides Orca’s display name. |
| shared.name, shared.icon | Display title and picture for bots shared by projects. |
| projects | Up to four objects with a name or id, optional short, side (left, right, top, bottom), color (#rrggbb or light and dark), icon, logo, groups and match. Each group needs a name or id. Up to 40 groups and 20 prefix matches per project. |
| bots | Object keyed by stable bot id or name. Each entry can set name, was (earlier names), label, project, group, order, icon, seat and role (manager, ops, member, remote). Use an existing project/group id or shared. Preserve names and ids. |
| seats | A local filename for existing fixed places. Do not invent seat data. |
| usage.marks | Local filenames for claude, codex and gemini. A logo or mark can also be an object with file and style (plain, tint or plate). |
| usage.askGemini | "limits" by default, "no" to stop or "limits and plan" to query the plan too. The latter creates an empty agy conversation. |
| usage.askGrok | "no" by default, or "plan" to run local `grok whoami --format json` and `grok usage --json` only when Orca omits Grok’s plan. Runs in a minimal environment under a shared 8-second cap, verifies exact email before and after `usage` plus period and reset time in memory only, never overrides an Orca-verified plan or usage limits, and never stores emails or raw output. Switching or signing out of only the local `grok` CLI without an Orca account or reset-cycle change is picked up on manual Refresh, reset rollover or cache expiry (up to 6 hours). |
| usage.plans | Optional fallback plan labels keyed by provider id (for example `{"grok":"SuperGrok Heavy"}`, up to 20 entries, 40 characters each, no emails, paths, ids or keys). Can be set, edited or cleared directly from an agent's expanded Usage details in the local Orca panel (verified against the active account from edit start through save, clear and undo, and bound to its opaque fingerprint; unidentifiable accounts or unavailable storage block invalid saves with a reason while preserving existing values and allowing safe clearing; if Orca reports no account cues for a provider, the manual label cannot be separated per account and always stays marked as Custom). Shown locally and marked as Custom only when automatic verification is unavailable; never overrides a provider-verified plan, account switch, error or stale reading, never sends arbitrary text or account keys to the read-only browser view, and is never written to `remaining-usage.json`. |
| usage.apiCredit, usage.notes | Credit has monthlyUsd and an ISO since date. Up to five named notes with ends or note are copied into the remaining file. |
| usage.remainingFile | "auto" updates a pre-existing export. false stops it. true or a safe JSON destination inside the home folder enables writing. Never change without permission. |
| otherComputers | true by default. false stops requests to paired computers. |
| web | Off unless explicitly enabled. Preserve on, devices and usageDetails. Do not configure network access or change this allowlist without approval. |
| web.usageDetails | A boolean in layout.json only. Defaults to false. Obtain explicit approval before enabling per-bot usage in the read-only browser view. Requires web.on and Limits and tokens. The browser receives anonymous chat and worker labels, agents, models and counts. Preserve this choice when editing local usage settings. |

Use existing local pictures only (PNG, JPEG, WebP or SVG up to 128 KB each and 180 KB total). Use plain filenames in this folder. The checker validates fields. The plugin checks actual files when reading or writing. Do not remove image files, even when removing a reference.

## Center tab

In a macOS desktop trial with a development build, opening an empty `.botcontrol` file displayed the map in a center tab. The file stayed empty with its modification time unchanged. A display name change appeared in the tab and side panel. The unsaved-change indicator, Cmd+S, opening chats and answering decisions were not verified. The development approval listed both the editor and status bar item. It did not test a 1.1.1 update or preference import. Shortcut and status bar activation were inconclusive. Orca accepted a notification request, but the trial did not confirm an on-screen alert.

To try it, the owner creates an empty file ending in `.botcontrol` (for example `view.botcontrol`) in a project they choose and opens it in Orca. There is no setting for it in layout.json. Explain these steps. Do not create the file, change `.gitignore` or open a folder in Orca unless the owner asks for exactly that and names the place. Bot Control does not read or write the contents of this file. Keep settings in layout.json. Commands and the status bar item target the side panel.

## Outside the panel

The right status item counts local decisions and working bots. Count each local bot once if a chat is working or a worker is in progress. Count a worker for its identified starter even without an item. Count the running chat for its own bot too. If both belong to one bot, count it once. A current dispatch relationship takes precedence over a closed one. An in-progress worker waiting for a command still counts. A waiting item or a background presence of `resting` alone cannot establish that a worker is running. Compare with the same project scope and exclude paired machines. Panel filters do not change `outside.project`.
The status bar shares recent panel activity and uses read-only database changes even before a panel opens. Ignore ordinary sessions and workers without a bot link when comparing confirmed counts. A workspace warning or an unread chat of an idle bot does not erase known activity. A required read failure, conflicting owners or a missing project for a scoped count can make the result unknown. Before the first complete bot and chat inventory, the count may be low because only confirmed bots count. Running rows with no confirmed bot are insufficient to show zero at that point. A successful read with no running rows can show zero. Set outside.enabled to "off" and notifications.enabled to "off" to stop these reads. An unknown count is a dash. The optional limit uses an existing reading only. The stuck counter counts bots with a waiting item. Project scoping needs known bot IDs. A paired computer is outside these local counts.

Commands, shortcuts and the status bar click target the side panel of `lrlr-studio.bot-control`. A development folder loads as `local.bot-control`. Ask the owner to open that panel from the sidebar. Do not rely on these commands to select the development copy or infer the plugin key from a file path.

Desktop alerts start off. Enable them only with permission. The initial read establishes a baseline, so only new events can alert. Muting uses IDs. Titles are disabled by default. Messages and prompts are never included. Activity that ends while the plugin is stopped is not replayed. To silence the night use "22:00-07:00" for notifications.quiet in local time.

## Work timeline, decisions put off and waiting times

All three start off. They change only what is shown here, never an item or an answer.

- `look.timeline` "on" adds a List and Timeline switch to Work. The timeline covers the last 24 hours from what the panel already has. Striped bars have an approximate time, and a blank means no record. It never means the bot was idle.
- `look.putOff` "on" adds buttons to put a waiting decision off for an hour or until 09:00 tomorrow. It applies to this Orca only. Until then it is not in the decision counts, the status bar, the next decision command or the alerts for new decisions. All windows of this Orca show the same. It returns at that time, when brought back by hand or when the bot asks something else. An alert already shown is not repeated. The bot still waits and nothing is sent. If the list cannot be read, every decision shows. Which decisions are put off is not a setting: do not add them to the file.
- `look.answerTimes` "on" shows how long a decision has waited. "At least" means the time of the question is not known. After an answer sent here it shows how long that took, until the bot moves on.
- `look.otherReply` "on" (default) shows an inline **Other** custom-answer field on question cards in Work and Bot details, alongside multi-question bundles and multi-select choices. Because Orca plugins do not expose an official direct owner-answer API for custom, multi-select or multi-question replies, Bot Control never auto-sends them or disguises a handoff message as a formal answer: it preserves your draft across live updates, formats the reply in Orca’s own format for review and copy, and opens the verified original Orca item (`bot`, item number, task UID, question signature and question event) to finish there. Set `look.otherReply` to `"off"` to hide the inline Other box while keeping multi-question and multi-select review.
- `usage.paceGuide` "on" adds a separate even-pace reference line inside expanded agent details (remaining percentage-point delta versus an even schedule and average percentage points per hour allowed until reset). It stays distinct from the burn-rate estimate and hides whenever a limit is stale, unreadable, loading, not started, past reset, or has an unknown window length.

The browser view can show the timeline and the waiting times. It cannot put a decision off, edit custom answers, copy, or send replies.

## Examples

Each fragment is a narrow merge into existing settings.

1. “Use the dark theme” → `{"look":{"theme":"dark"}}`
2. “Follow Orca again” → `{"look":{"theme":"orca"}}`
3. “Reduce movement on message lines only” → `{"map":{"lineMotion":"calm"}}` keeps a brief highlight at the destination without a moving dot. To calm the whole panel instead, use `{"look":{"motion":"calm"}}`
4. “Use 12-hour time” → `{"look":{"clock":"12h"}}`
5. “Start in Work” → `{"look":{"open":"work","hideWork":"off"}}`
6. “Always open the list” → `{"look":{"open":"bots","botView":"list"}}`
7. “Start details with work” → `{"look":{"botDetails":"tasks"}}`
8. “Show workers by chat” → `{"look":{"botDetails":"chats"}}`
9. “Put current work first” → `{"list":{"look":"first"}}`
10. “Hide idle bots” → `{"list":{"hideIdle":"on"}}`
11. “Sort by name” → `{"list":{"sort":"name"}}`
12. “Make the rows roomier” → `{"look":{"density":"roomy"}}`
13. “Show the timeline” → `{"usage":{"view":"timeline"}}`
14. “Start at seven days” → `{"usage":{"range":"7d"}}`
15. “Warn at ten percent” → `{"usage":{"warningPercent":10}}`
16. “Fade messages sooner” → `{"map":{"traces":"3h"}}`
17. “Stop moving messages” → `{"map":{"lineMotion":"off"}}`
18. “Show every project first” → `{"map":{"allTab":"first"}}`
19. “Stop showing prompt lines” → `{"read":{"prompts":"off"}}`
20. “Stop reading token records” → `{"read":{"usage":"limits"}}` only if currently full. If already off, leave it off.
21. “Wait an hour before a quiet warning” → `{"map":{"quietMinutes":60}}`
22. “Put my research bot first” → after confirming the bot id, merge `{"order":0}` into its existing bot entry and use layout order.
23. “Change the accent” → `{"look":{"accent":"#3175ba"}}`
24. “Show when each bot worked today” → `{"look":{"timeline":"on"}}`
25. “Let me put decisions off until tomorrow” → `{"look":{"putOff":"on"}}`
26. “Show how long decisions wait” → `{"look":{"answerTimes":"on"}}`
27. “Show even-pace reference in usage details” → `{"usage":{"paceGuide":"on"}}`
28. “Hide the inline Other answer box on question cards” → `{"look":{"otherReply":"off"}}`
29. “Label my Grok plan as SuperGrok Heavy when Orca does not report it” → `{"usage":{"plans":{"grok":"SuperGrok Heavy"}}}` (displayed locally as Custom only while automatic verification is unavailable; never inferred from model, spend or usage percent, and never sent to the web view)
