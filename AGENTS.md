# Working on Bot Control

For people and coding agents who change this plugin. What it does for its users is in [README.md](README.md).

It is an Orca plugin (`orca-plugin.json`) in two halves. A **worker** (`src/worker.mjs`, Node) reads Orca's files and command and makes one
**snapshot**. A **panel** (`src/panel.html` and classic `<script>` files) draws it. There is no build step and no package to install.
Version numbers below 1.1.1 in comments and test names are from before the first public version.

```sh
orca plugin types .       # writes Orca's types for plugins into the folder
orca plugin dev watch .   # loads the folder into Orca, shows its logs and loads it again after each change
orca plugin validate .
orca plugin test .
```

The whole suite takes many minutes; run the files for the place you changed first (the table under Tests).

## Rules that hold everywhere

- **No names in the code.** Who belongs to which project, group, role, seat or colour stands only in the user's layout file
  (`~/.config/bot-control/layout.json`; its form is at the top of `src/layout.js`). Tests use made-up bots.
- **Orca's files and databases are only read.** Never print the content of tokens or sign-in files.
- **A file of the user is somebody else's text.** Show it only through `safe` or `textContent`. Without the file, or with parts of it missing,
  the screen still has to come up.
- **What cannot be read is not the same as "nothing there".** Orca's storage does not throw on a failed read (`get` gives null, `keys` gives [],
  only `set` throws), so null never means "a new user". Fake storages in tests behave the same way.
- **One owner for each state.** Hover: `setHover`. Project tab: `projectTo` (`ui.project` is set nowhere else; `quiet` changes it
  without a move). Camera and size of the map: `map3d.js`. Which worker belongs to which item: `linkWorkers`. Line width and comets: `traceWidth`, `cometStyle`. Held presses: `holdPresses`. No new global variables.
- **Nothing jumps.** When a bot or worker changes its state, the other cards and the map's height stay where they are (0px).
- `orca-plugin.json` is the only place of the version. A change of its permissions or settings asks every user for approval again: say so in
  the change.
- New code that replaces old code removes the old in the same change. Code kept for compatibility says when it can go.
- A feature of more than 150 lines, or with a state of its own, gets a file of its own. Before a file passes 1500 lines or a function 150, see
  whether it should be divided; the ones that already did should not grow.
- Tests look at the screen and at results. A test of the source text is only for rules that never change. Test files are named after behaviour.

## Reading (the worker)

`src/worker.mjs` reads and makes the snapshot. It decides no wording and no looks. Reading is divided; put new reading into one of these
instead of adding another way to read everything:

| File | Its part |
|---|---|
| `src/db-files.mjs` | The only judge of whether a database of Orca was replaced, or went and came back. A new number (`turn`) makes the others drop what they hold |
| `src/changes.mjs` | Finds out what changed in Orca's files, no values. null: it could not tell, so read everything |
| `src/reads.mjs` | Reads only what changed through the command and keeps the rest; now and then reads all (`WHOLE_MS`) |
| `src/put-off.mjs` | The decisions put off (`putOff:v1`): the only writer, for every window and `outside.mjs`. Whether it is still the same question: `stillPutOff` in `state.js`, for the panel and the status bar alike |
| `src/quick.mjs` | When to read at once instead of waiting: grouping, gaps, commands per minute. What to read is `quick()` in `worker.mjs` |
| `src/peers.mjs` | Bots on another paired computer. Reading this computer never waits for it |
| `src/live.mjs` | Notices a changed database by `PRAGMA data_version`. `fs.watch` misses writes to `-wal` on macOS, so it is not used |
| `src/words.mjs` | Orca's texts and times: everything that goes to the panel as words goes through `text()` |
| `src/mail.mjs` | Messages: who wrote to whom, which request a reply belongs to, what is open. For the full read and the live changes alike |
| `src/items.mjs` | One item as the panel gets it, from the command and from Orca's file alike |
| `src/worker-rows.mjs` | Workers' states as the panel names them, who took over from whom |
| `src/worker-open.mjs` | Opens a worker's tab in Orca: every press on a worker ends there |
| `src/fit.mjs` | Makes an answer that is over Orca's limit smaller, in a fixed order |
| `src/mac-only.mjs` | On anything but macOS the worker answers from here: it opens no file and starts no program |
| `src/saver.mjs` | Writes to storage now and then. Answers to decisions do not go through it: they are written at once |
| `src/paths.mjs` | Every local path and program, and whether a place named in the layout file may be written (`remainingFileAt`) |
| `src/usage.mjs`, `src/usage-*.mjs` | Limits and token counts. `usage-accounts.mjs` picks the active account; emails and account numbers never leave that file. `usage-agy-plan.mjs` gets the plan's name and sends no question |

- A worker that waits for a command (`held` in the code) counts as working. Only `countLive` counts, only `workerWords` words it. The text of the
  command is neither stored nor sent.
- `remaining-usage.json` is read by other programs. Do not change its form.
- What Orca gave no answer for is named in the snapshot: `unread` holds those bots, and what was known of them stays. What was left out because
  there is too much is counted in `part`. The panel says both; from neither may it conclude that something is closed or gone.
- A bot's items have one base, `botItems` in `reads.mjs`: the last good list, with what the live files said since laid over it. A list that fails, or
  was asked for before the live news, takes nothing back.
- A bot this worker never read stands on the saved map. Those items carry `unsure`: they are shown, but no answer to them is sent until Orca has
  answered, because they may be over.
- **While nobody looks, nothing is read** (`watched` in `activate`: no request of a panel for `LOOKING_MS`, and no browser page). The live source
  only notes which files changed and reads them with the next request. Work that must also be done then does not belong into the live source.

### When Orca changes

Orca promises no form for its files. Look here first:

| What changed | Where |
|---|---|
| The words Orca puts around a person's prompt | `stripOrcaBlocks` in `src/prompts.mjs` |
| A table or column | `NEEDS` in `src/changes.mjs` and `EXPECTED` in `src/live.mjs`, with the statements beside them. If something is missing, the plugin reads by the command and one line in the log names it |
| The state of a worker or an item | `src/worker-rows.mjs`, `src/items.mjs`, and what `src/state.js` makes of them |
| Where Orca's command is | `orcaCliPlaces` in `src/paths.mjs` |

If a row of the snapshot changes its places, raise `SCHEMA` in `src/state.js`: a map saved in the old form is then not used.

### In a fork

An answer to a decision is sent in this plugin's name. Orca gives an installed plugin the key `plugin:<owner of the repository>.<id>`, so in a
fork change `ANSWER_FROM` in `src/worker.mjs` to your own: otherwise the answers carry a key that is not your plugin's.

## The layout file

- `src/layout.js` is the only place that says what the file means: `read` (check), `classifyBots` (each bot's `meta`), `view` (what goes with the
  snapshot), `arrange` (which side a project stands on). It knows neither files nor the page.
- `src/layout-file.mjs` reads the file, its pictures and its seats file, only when they changed. If that fails, the last good one stays (also in
  storage, `lastLayout`) and one line says so. A map made while the file cannot be read is not saved. It opens nothing outside the folder, no
  links and no large files.
- `src/layout-edit.mjs` makes one change of the settings on the file's content, without files and without Orca. `layout-write.mjs` alone writes in
  the folder: one change at a time, each only on the text it was made on, and what a person wrote by hand is kept in `layout.by-hand.json`.
  `layout-side.mjs` is their place in the worker. What the settings write must mean the same to `read` as before, but for the change itself.
- A test that can write takes a folder of its own (`side` in `src/setup-helper.ts`), never the one in the home folder.
- `src/panel-projects.js` puts it on the screen: tabs, colours, pictures. Pictures come by a request of their own (`art`), again only when the
  file's `rev` changes.

## Choices (the settings)

- Add a row to LIST in src/prefs.js. Run node tools/options.mjs and keep the generated guide and schema in sync.
  Use the shared revision-checked writer for local preferences. Preserve the prefs:v1 migration backup and local browser choices.
- `src/prefs.js` says what can be chosen and what a stored value means. A strange value for looks is the default; for reading it is null, and
  null means "do not read". `src/prefs.mjs` loads and stores; only the worker writes.
- They stand in the column of the details; `asideOn` in `src/panel.js` says who is in it. Projects and pictures are not among them: those are the
  layout file's (above), and `src/panel-setup.js` asks the worker to write them.
- **Not reading is enforced in the worker**, not on the screen (`choose` in `createUsageRunner`; `choosePrompts` and `allowed` in `activate`). A new
  way to read or a new place to store must follow both choices and be added to `src/what-is-read.test.ts`.

## The panel

| File | Its part |
|---|---|
| `src/state.js` | States, relations and line formulas from the snapshot; the owner's name (`ownerText`); time zones. Does not read the page |
| `src/panel.js` | Shared state and helpers, the Work list, details, decisions, notices, the live connection, the start (`bootPanel`) |
| `src/tab.html`, `src/tab.js` | The same page in an editor tab, opened with a `.botcontrol` file. Loads `panel.html` and sets `data-surface="tab"` (`inTab` in `panel.js`): a view of its own in storage, no panel commands. Never use `orca.document` there: the file is somebody else's |
| `src/list-rows.js` | Pure projection of hover facts, group order, counts, search and the Now queue |
| `src/panel-list.js`, `src/list-looks.js` | Shared list controls and markup for all three looks. Add interface text to all `src/lang-*.js` files and use `BotState.i18n` at render time. Keep answer payloads and search inputs independent of the language |
| `src/panel-arrival.js` | The only judge of when a bot is shown as working: a bot that a message started lights up when its line lands. It only delays the picture, never longer than `NEWS_MAX`. Cards, lists and numbers all ask `working()` |
| `src/panel-usage.js`, `src/panel-tabs.js`, `src/panel-settings.js` | The Usage card; tabs and swipes; the settings page, theme and motion |
| `src/panel-owner.js` | The owner's card and its pencil |
| `src/panel-setup.js` | In the settings: fields, lists and pages; you, projects, a project, a new one, names that begin alike. Its top says when something is drawn again and when not |
| `src/panel-setup-bots.js` | In the settings: all bots, moving them, groups, one bot, the bots of all projects |
| `src/panel-picture.js`, `src/palette.js` | Choosing and cutting a picture; the colours of projects |
| `src/panel-detail.js` | Chats in bot details, worker grouping and control identity during a redraw |
| `src/panel-later.js` | Decisions put off in this Orca (`putOff`) and waiting times. `deriveState` gets `putOff` as it gets `answering`: such a task is on the axis `putoff` and no longer on `decision`, so counts and lines follow by themselves. Asks the worker for each change and stores nothing itself |
| `src/day-rows.js`, `src/panel-day.js` | The timeline under Work: what is known of each bot's last 24 hours (pure), and its page. It asks for nothing and stores nothing. A time nobody gave stays unknown |
| `src/panel-hover.js` | The hover card (`#peek`), pointer and focus on the map. The last script: it calls `bootPanel()` |

- `botView`, `listLook` and `listFolded` use the existing preferences path. Below 640px, force List without writing a preference.
- Keep roster positions fixed across live updates. In Now first, keep finished rows until pointer and focus leave the queue.
- Send `lastSaid` only on a Detailed snapshot request with prompts enabled. Leave it out of storage and live posts.
- What cannot be seen is not drawn: a closed Work list (`drawWork`), a hidden panel (`lateRender`). It is drawn once when it opens.
- Relations of workers and items come from `state.js` only. Do not compare item numbers elsewhere.
- `--c-decision` (purple) means "waits for a decision" and nothing else. Warnings and failures do not use it.

### Finding a chat or a worker

- Use the bot’s name on the map or **•••** in the list to open its details. Answer only the decision shown under **Needs you**, using its own choices. If the question changes,
  read it again. Keep the original item for ambiguous choices. The panel offers Undo for five seconds.
- The usage view uses `prefs:v1.usageView` (table or timeline). Keep the range, agent rows and selected bot across switches.
  Only request `usageBot` when opening a bot breakdown. Keep web responses within the explicit read-only allowlists.
- Settings → Look → Bot details switches between **Chats** (default) and **Tasks**. It uses `prefs:v1.botDetails`,
  resets with Look and Map and writes look.botDetails in layout.json.
- **Chats** counts answering sessions. Work counts bots with an active chat. An idle chat can have busy workers.
  Find items without workers in **Now**, then expand **Queue** or **Activity** as needed.
- Use the actual open chat token or worker dispatch id. Never select by displayed title or use Home as a substitute.
  The list has at most 16 open chats. Check Orca for omitted sessions and ambiguous workers under **Other workers**.
  The browser remains read-only and only supported Home links may open there.

## The map

The files call each other only from the top down. A bot's place does not depend on its state. On an open map seen from the front its card does not
either: whole, one line or icon comes with the plan. Only in a tab with `seats`, and on a map that is turned or near, a bot that starts work gets its
whole card in a group shown as one line or as icons, if there is room; that card moves within the circle to find it, its neighbours stay (0px), and of
several at work the one that began first has the better place.

| File | Its part |
|---|---|
| `src/panel-map.js` | Between panel and map: which bots, lines, chats and workers are shown, the map's height, what a press does. A map file added or removed also goes into `MAP_FILES` |
| `src/map3d.js` | Holds the map's state: camera, mouse, wheel, keys, hover, comets, and one loop that runs only while something moves |
| `src/map-draw.js` | Draws one frame. Changes nothing it remembers |
| `src/map-scene.js` | Brings the places of an open map into its space, a few ms at a time; draws project names, areas and orbits |
| `src/map-open.js` | Works out who stands where on an open map. Knows neither page nor states |
| `src/map-fit.js` | Keeps a group's cards inside its circle: full card, one line, or icon |
| `src/map-layout.js` | Geometry: camera, seats, spheres, where lines meet cards |
| `src/map-open-seats.js` | Precomputed places for maps without projects (generated by a script not in this repository). If you edit it by hand, check with the `map-open` and `lines` tests |

- **Lines:** one line per pair, straight, from the middle of one card's side to the other's. The owner's lines do not cross a manager's card.
- **Two kinds of map.** A tab whose layout file has `seats` uses those fixed places. Everything else, and always the All tab, is an *open map*.
- **Who is there stays there.** With `seats`, a bot that comes or goes neither moves nor resizes the card of a bot that has one. Its group's
  circle grows for it to the side where there is room (`swell`), it stands around the others (`apartIn` in `map-fit.js`), and only those whose name
  would find no room there get a second circle of the same name (`split` in `map3d.js`, tried anew for each size).
  When only the size changes and others go there, all places are looked for anew, or the map would not be that of a fresh start; not when somebody comes.
  A circle without a place takes free room inside the frame, smaller if need be, and moves no other (`stepAside`, `createShape`).
  An open map looks for a free place, then lets the circle grow, then steps back a little (`fartherBy`). It is arranged anew only for a new project,
  when many bots change groups at once, or when there is still no room. When those who came leave again, the map from before comes back.
- **The small cards of running workers keep off the project names** (`spots` in `map-layout.js`; `measureOpen` gives it the names). The name never
  moves for a card.
- **A map at rest depends only on what is there now**: window size, open details, places. It must not look at the frame before; two
  such rules can answer each other and flicker for ever (tests `rest at …`). Dragging, or making the window small and large again, ends at the
  same picture as a fresh start.
- **Places are stored by the worker** (`src/plans.mjs`), one plan per page, layout and window shape. If storage cannot be read (`plans: null`), the
  panel uses places of its own and stores none. A plan that was refused is not sent again.
- **Tall windows:** seats exist once, for the wide window; `createShape` moves whole groups to their tall places (`tall`). Take camera values from
  `frame`, not from `ASIDE` or `OX`.
- After a change of the card widths (`.c3`, `.m3` in `panel.html`), look at the seats in `src/two-projects.ts` again.
- The map's choices (`layout`, `groupCircles`, `projectAreas`, `allTab`) come in only through `useMapPrefs`.

## The view in a browser

It is **not supported in this version**. The code is there and stays off: without `web` in the layout file no port is opened, neither `tailscale`
nor `lsof` is started, and the menu has no row for it.

- `src/web-side.mjs` is its place in the worker: on or off, for whom, the server while it runs. `webCheck` there alone decides, at each
  request. If the file cannot be read or `web` is odd, it is off; the last good file is not
  used here. A device that is taken out of the list is refused from the next request on, and its open connection is closed.
- It only shows. `src/web.mjs` serves exactly the files in `STATIC`. The requests a page may make stand in two places that must be equal:
  `READ_REQUESTS` in `web.mjs` and `READS` in `web.js`. `usageBot` is gated by an explicit opt-in (`web.usageDetails`, default `false`): when off, the server refuses `usageBot` before invoking the worker and opens no files; when on, `usageBot` is rate-limited and minimized to anonymous labels (`Home`, `Chat N`, `Worker N`) and numeric totals with no chat/task titles or raw dispatch IDs. Chats are opened by an `orca://bot/<id>` link in the page; the server opens nothing.
- `src/web-open.mjs` opens it in an Orca window. The address comes from `tailscale serve`, never from the panel.
- The server listens on `127.0.0.1:47632`. Who tries it: put it on the tailnet only with `tailscale serve`, never with Funnel, and not on a Mac
  where other people have an account: their programs cannot be told apart from Tailscale. To stop, turn
  `tailscale serve` off first and take `web` out second, or another program could take the free port under the same address.

## Tests

Run these first:

| You changed | Run |
|---|---|
| Reading: `worker.mjs`, `reads`, `changes`, `quick`, `live`, `peers` | `worker`, `reads`, `quick`, `live`, `shared-reads`, `unreadable`, `kept-items`, `peers`, `big`, `watch` |
| Items, mail, workers' rows | `item-ways`, `worker-items`, `worker-open`, `waiting`, `state` |
| Orca's tables, or a new version of Orca | `orca-tables`, `live`, `prompts`, `env` |
| `prompts.mjs` | `prompts`, `prompt-places`, `what-is-read` |
| `usage*.mjs`, `panel-usage.js` | `usage`, `usage-accounts`, `usage-agy`, `usage-gemini`, `usage-opencode`, `remaining-file` |
| `layout.js`, `layout-file.mjs`, `panel-projects.js` | `layout`, `layout-file`, `layout-screen`, `first-screen`, `first-use` |
| `layout-edit.mjs`, `layout-write.mjs`, `layout-side.mjs` | `layout-edit`, `layout-write`, `layout-side`, `what-is-read`, `web-guard` |
| `panel-setup.js`, `panel-setup-bots.js`, `palette.js`, `panel-owner.js` | `your-name`, `setup-projects`, `setup-sides`, `setup-bots`, `setup-alike`, `setup-bot`, `palette`, `owner-card` |
| `panel-picture.js` | `your-picture`, `setup-pictures`, `setup-frame` (under the rules of the frame Orca shows a plugin in) |
| `prefs.*`, `panel-settings.js` | `settings-column`, `settings-menu`, `look-rows`, `read-rows`, `map-choices`, `what-is-read` |
| Answers, notices, places kept, saver, motion | `answers-and-details`, `notices`, `plans`, `saver`, `motion`, `worker-press` |
| `state.js` | `state`, `worker-items`, `other-versions` |
| `day-rows.js`, `panel-day.js`, `panel-later.js`, `put-off.mjs` | `day-rows`, `day-view`, `put-off`, `outside`, `list-answer`, `answer-news`, `languages` |
| `list-rows.js`, `list-looks.js`, `panel-list.js` | `list`, `list-view`, `list-keys`, `list-steady`, `list-news`, `what-is-read` |
| `panel.js`, `panel-arrival.js` | `panel-scripts`, `boot-order`, `panel`, `press`, `restore`, `quiet-draw`, `arrival`, `told`, `strange-names`, `all-tab`, `decisions-line`, `owner-card`, `pictures-and-notices`, `chat-token` |
| `panel-detail.js`, `panel-choices.js` | `detail-chats`, `chat-token`, `answer-motion`, `answer-news`, `answer-windows`, `answer-target`, `press`, `webui` |
| `panel-hover.js`, `panel-tabs.js` | `hover`, `hover-card`, `hover-grow`, `hover-and-header`, `panel-steady` |
| The map's files | `map`, `map-layout`, `map-open`, `map-fit`, `map-names`, `map-still`, `map-moves`, `map-newcomers`, `map-files`, `map-front`, `map-grow`, `map-read`, `map-size`, `map-tall`, `map-turned`, `lines`, then `changes`, `changes-projects`, `changes-mixed`, `changes-chrome`, `changes-chrome-groups`, `changes-chrome-known`, `changes-chrome-plain` |
| `tab.html`, `tab.js`, or how two open surfaces share a state | `center-tab`, `answer-windows` |
| `web*.mjs`, `web.js` | `web`, `web-boot`, `web-guard`, `web-open`, `webui` |
| `tools/no-names.mjs` | `no-names` |

- `orca plugin test` takes a folder, not a file. For a few files, copy the plugin to another folder and leave only those `*.test.ts` there.
- **A skipped test has checked nothing.** The tests of the screen need Google Chrome (or name another with `BOT_CONTROL_CHROME`) and are skipped
  without it. Look at the number after `skipped`: unless it is 0, nobody has looked at the screen.
- `src/made-up.ts`: made-up bots, 0 to 45 of them, with up to four projects. `src/two-projects.ts`: two projects with seats and shared bots;
  it guards that a map with fixed places stays as it is.
- `src/panel-helper.ts` opens the real panel in Chrome (`src/chrome-helper.ts` starts and closes it). `src/map-rig.ts` runs the real map files without
  a browser.
- A test that starts the worker imports `src/no-agy.ts` first: it keeps the test away from `agy` and from your real `remaining-usage.json`.
- When something new on the screen can change while it is up (a size, a choice in the menu, a kind of news), add one row for it to the table in
  `src/changes.ts`. The `changes*.test.ts` files play every row after every other and compare with a panel opened that way.
- A test of map places always includes 2128 (just above 2098, where the details begin to open beside the content)
  and 2560 (very wide).
- Before you publish: `node tools/no-names.mjs . --general-only` looks for emails, home folders, tailnet names and ids. With `--words <file>` it also
  looks for private words of your own; keep that file outside the repository. It looks at the old commits too: with a git folder every file any
  commit ever held is published.
