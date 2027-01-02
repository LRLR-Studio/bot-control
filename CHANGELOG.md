# Changelog

## 1.4.0

- Share one **Usage** footer below both **Bots** and **Work** tabs so limits stay visible as you switch tabs (hide it or move it to the top in Settings).
- Show collapsed 5-hour and weekly limits together for Claude, Codex and Antigravity, and distinguish Antigravity's internal GPT pool (dedicated, shared or not reported) from Gemini pools and Codex.
- Switch Usage between **Left** and **Used** displays across Table, Timeline, details and all supported languages without changing alerts or recommendations.
- Draft replies for multi-question decisions, multi-select options and custom **Others** text, then copy the draft to review and submit in the original Orca item. Single-question single-choice quick picks keep existing delivery.
- Show verified plans when Orca reports them, add optional local fallback plan labels in expanded Usage details (kept local and never sent to the browser view or `remaining-usage.json`), and add an optional **Grok plan** local CLI check (off by default) that verifies matching email, period and reset time in memory when Orca omits Grok's plan.

## 1.3.0

- Expand Claude, Codex or Antigravity in Usage to compare available accounts and reset times. The active account still drives recommendations and exports. Codex also shows credits when Orca reports them.
- See separate limits for model pools and when each reading was taken. Turn on the optional **Even pace guide** to compare usage with a steady rate until reset.
- Bot details initially show the ten most recent worker completions per bot in the last 24 hours. Choose five or twenty in Settings, or show the rest on demand.
- Choose **Write in Orca** to open the original decision and reply there. Opening it sends nothing.
- Keep the selected bot in view when opening details moves it to another group circle. Smooth the movement of worker dots as cards change size.

## 1.2.0

- Edit presentation and reading preferences in layout.json or Settings. Search settings, choose a presentation preset or consult the generated guide and schema.
- See local activity in the status bar, find a bot or move to the next decision by command. Optional desktop alerts require notification permission.
- Register a center tab editor for `.botcontrol` files alongside the side panel. The editor itself adds no permission. See [update approval](README.md#updating-turning-off-removing).
- Keep preview text out of browser views. Search folded list groups and distinguish same-name bots by project.

- Find each bot’s workers under their chat, with waiting decisions first. Choose Tasks in Settings to keep the previous detail view.
- Active counts show chats where the bot is answering. Idle chats remain available in the chat list.
- Keep the selected decision and answer together during updates. If the question changes, review it before answering.
- Update the cover with ten bots across three projects.

- A message is drawn from the bot its sender handle belongs to, even if the message names another.
- Characters that draw nothing or turn the text's direction are taken out of titles and shown as � in bot names.
- Very long runs of spaces no longer slow the map. Unreadable answers of a command are told by length, never quoted.
- `agy acp` starts only in a private folder of your own. The browser view refuses everybody when the Tailscale identity cannot be read.
- Say more plainly what is kept, who can reach the browser view, and that the plugin is unofficial.

- Optional Work timeline: when each bot’s workers ran and what waited for you in the last 24 hours. Approximate and unknown times are marked.
- Optionally put a decision off for an hour or until tomorrow, see how many are put off and bring one back at once. The status bar, the next decision command and alerts leave it out until then, in every window. Nothing is sent, and a new question always shows.
- Optionally show how long decisions waited and how long your answer took.
- Switch between Map and List on the Bots tab. The grouped list replaces the old cards below 640 pixels.
- Choose Compact, Now first or Detailed. Find bots by name, chat or running task, filter by activity and answer decisions in place.
- Detailed can show the first line of the last chat message when Your prompts is on. The preview is never saved.
- Usage shows every agent connected in Orca automatically (all 14 rate-limit providers plus OpenCode API credit on its own row), with pace estimates ("Runs out first", "Most room now", "At this pace") from Orca's local history.
- Switch between Table and Timeline usage views in the Usage header or Settings (`Usage view`), keeping the selected range, expanded agent rows, and selected bot.
- Monochrome agent brand marks in circular badges across the table, timeline, tiles, and legend, with letter fallback for agents without a mark.
- Token chart groups by agent then model (up to 7 distinct agent colors; 8th+ grouped under Other agents).
- Clicking a bot under **By bot** filters the token chart to that bot and opens an on-demand breakdown of its chats, workers, unmatched sessions, and models (click again or press Esc to close).

## 1.1.1 (2026-12-27)

First public version. For macOS and Orca 1.4.310 or later.

- A live map of your bots around you, with their chats, workers, recent messages and waiting decisions.
- A Work list with items, workers and decisions; answer waiting decisions from the list with five seconds to take it back.
- Up to four projects with groups, colours, pictures and tabs, managed from the settings screen or `~/.config/bot-control/layout.json`.
- Usage: what is left of your Claude and Codex limits (and Gemini's if `agy` is installed), and token counts from local session files by bot and by model.
- Settings for theme, motion, clock, map layout, line duration and what is read (usage, prompts, Gemini limits and paired computers).
- While the pointer is on a bot's card or its hover card, workers that start or end no longer resize that card or close the hover card.
- The view in a browser is not supported.
