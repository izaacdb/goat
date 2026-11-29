# Goat

A Herdr layout for working beside coding agents. The window keeps Herdr's sidebar,
tab bar and status bar; what it adds is a foldable **Info** panel down the right —
Questions, Directory and Status, stacked like an IDE's sections — a one-line bar
under every chat showing the clock, model and context, and files that open as a
modal over the tab instead of stealing a pane.

![Goat](preview.png)

A second layout lives beside this one: [WebStorm](WEBSTORM.md) rebuilds the whole
window in JetBrains' New UI, with a tool-window stripe down each edge. It reuses most
of the mods below.

## What you see

Left to right: Herdr's `sidebar` (268px, spaces over agents), then `work`, a column
of the tab bar (42px), the work body, and the status bar (28px). The work body is a
row with 8px padding and an 8px gap: the active tab's panes, then the `panel`
column (368px, min 280, max 900, 8px gap), hidden until the **Info** button in the
tab bar shows it.

The panel holds four blocks, each a rounded 10px card with a 1px border:

| Block | Header | Open size | Folded |
|---|---|---|---|
| `asks` | chevron, **Questions**, space name, All | weight 1 | 42px |
| `files-info` | chevron, **Directory**, `Files`/`Diff` control, folder | weight 1 | 42px |
| `changes-info` | the same header, plus a file count and ±counts | weight 1 (hidden) | 42px |
| `agent-status` | chevron, **Status** | 186px | 30px |

Section titles are 12.5px semibold. `changes-info` starts hidden: it is the Diff
*view* of the Directory section, not a fifth section.

**Status** is global — nothing in it depends on which chat has focus. Rows, each
with a 58px dim label: `5-hour` and `Week` (and `Opus wk` when the account has one)
as a percentage, a 5px bar — accent, amber past 70%, red past 90% — and `↺` plus the
reset time; `Awake`, a pill toggle reading On/Off with a dim note beside it; and
`MCP`, a coloured dot with `7 up · 1 failed · 1 need auth`, then a line per server
that is down (name in red when failed, amber when it needs authenticating, note
beside it). The right of the MCP summary holds the last check's age, or, while
something is down, a **Reconnect all** pill.

**The pane bar** is a 30px header pinned to the *bottom* of every pane in the active
tab, reading left to right: the clock of the last reply, the program icon and name,
the model and its effort, a context bar with `392k / 500k`, and the folder, then the
working spinner and status mark at the far right, with split/zoom/close buttons on
hover.

**The file modal** is a 1040x720 dialog over the tab: a 34px header with the file's
name, its folder, `Reload`, `Open as tab` and `×`, then either the file (syntax
highlighted, line numbers) or its diff (tinted rows, a raised hunk header).

## How it behaves

- **Folding.** Clicking any section header folds it to its header height and back;
  the state is shared, so it survives reloads and every section agrees. Dragging a
  divider still works — those sizes are "clicks" and land in `layouts/.state/`.
- **Directory.** Clicking a folder expands it. Clicking a file opens the modal on
  that file. `Files` / `Diff` switches the section's view; **Diff only appears when
  the focused pane is in a repo**, and the Diff view drops back to Files within 2s
  of focus moving to a pane that is not.
- **Diff.** Clicking a changed file opens the modal on its diff and selects it in
  the panel. The commit box stays at the foot of the panel.
- **The modal.** Esc or `×` closes it. `Open as tab` reopens the same file as a
  pane and closes the modal.
- **The pane bar.** Each pane's copy reads its own terminal every 5s, and only for
  agent panes — a shell shows its program and folder and nothing else. Clicking the
  clock opens that chat's log as a tab: one row per message, `HH:MM:SS`, who sent
  it, and the first 240 characters, newest 500 messages, with day headings.
- **Status.** Clicking the MCP summary re-checks every server now. **Reconnect all**
  sends `/mcp reconnect all` to the focused agent and presses Enter; it is dead
  unless the focused pane has one. The Awake pill turns KeepingYouAwake on and off,
  the same switch as its menu bar cup, and says `KeepingYouAwake not installed`
  where it isn't. Everything refreshes every 6s, and not at all while the window is
  hidden or the section is folded.
- **Agent status** reaches the panel as Herdr draws it: working panes spin, blocked
  and done panes get a coloured dot, idle panes get nothing. Tabs show the same.
- **Tabs** name themselves after their contents instead of their position: a pane
  you renamed, else an agent's own session title, else the folder, else the program.

## Built from

Layout `layouts/goat.json`, a `row` of `sidebar` (column: `brand` 46px
`workspace-chrome`, `sidebar-lists` column of `spaces` and `agents` at weight 1 and
min 90, `sidebar-footer` 69px `workspace-chrome` with `props: {footer: true}`;
268px, min 44, max 480, `background: chrome`, not resizable) and `work` (column:
`tabs` 42px, `work-body`, `status` 28px `workspace-status`). `work-body` is a row,
padding 8, gap 8, of `main` and `panel`. `main` is `{"tab": "active", "pane":
{"header": {"content": {"mod": "pane-chat"}, "reveal": "always", "height": 30,
"position": "bottom"}, "background": "background", "border": {"width": 1, "color":
"border"}, "focus": {"width": 1, "color": "accent"}, "radius": 10, "gap": 8,
"lone": true}}`. Root: `background: canvas`, `terminal_padding: [14, 12]`,
`divider` 1px border, `titlebar: "none"`, `traffic_lights: [12, 16]`.

Mods in this repo:

- **`agent-status`** — the Status section. Draws only; everything is read by
  `collect.py <terminal> [--brief] [--log] [--force-mcp] [--awake on|off]`, run with
  `python3 -I`. That script reads `hc get <terminal>`, the Claude Code transcript
  under `~/.claude/projects/<slug>/*.jsonl` (picked by folder slug, then by matching
  `aiTitle` against the terminal title, then newest), `cachedUsageUtilization` in
  `~/.claude.json`, `claude mcp list` (cached 180s in
  `data/agent-status-mcp.json`), and KeepingYouAwake's state. Uses `exec`,
  `focused`, `agents`, `appHome`, `window`, `theme`, `checking`, `nextCommand`,
  `hc`, `notify`; commands `agent-status.fold`.
- **`file-view`** — the modal and, when something opens it as a tab, the tab.
  Props `{path, on, root?, mode?: "file" | "diff", overlay?}`. File mode uses
  `EditorState.new({language, readonly, value, syntax})` + `Editor.new`; diff mode
  runs `git --no-optional-locks -c core.fsmonitor=false -c
  diff.autoRefreshIndex=false diff HEAD --no-ext-diff --no-textconv --no-color --
  <path>`, falls back to `diff` without `HEAD`, then to the whole file as `+` lines.
  Uses `openOverlay`/`closeOverlay`, `run("tab.new")`, `run("pane.rename")`.
- **`chat-log`** — one chat's messages as a tab, from `collect.py <terminal> --log`.

Mods to make here, because they are modified copies of someone else's (see
**Watch out**):

- **`files-info`** = `mod.clone {name: "files", as: "files-info"}`, then: `const
  BLOCK = "files-info"`; a header of fold chevron + `Directory` + the `Files`/`Diff`
  segmented control + the folder's basename; clicking a file calls `openOverlay({mod:
  "file-view", kind: "dialog", width: VIEW_W, height: VIEW_H, props: {path, on,
  root, mode: "file"}})` instead of previewing inline; refresh skipped while folded;
  a `nextCommand()` loop for `diff`, `tree` and `toggle`.
- **`changes-info`** = `mod.clone {name: "changes", as: "changes-info"}`, then: the
  same header; its body pulled into a `const head` so a folded render can return the
  header alone; a 2s guard calling `setView("files")` when the focused pane has no
  branch; clicking a file opens the modal in `mode: "diff"`.
- **`pane-chat`** = `mod.clone {name: "pane", as: "pane-chat"}`, then: `clockEl`,
  `modelEl` and `contextEl` builders in place of the shipped status text, rendered
  as clock → icon → name → model → context → folder, with the context bar full at
  500k; a 5s `collect.py --brief` refresh for agent panes; the clock opens the chat
  log.
- **`collapse.js`**, copied identically into `asks`, `files-info`, `changes-info`
  and `agent-status` (a mod may only import from its own folder). It owns the fold
  state (`shared("info.folded")`, keyed by section), the view state
  (`shared("info.view")`), `HEADERS`, `OPEN`, `SECTION`, `VIEW_W`/`VIEW_H`,
  `inRepo()`, `foldToggle()` and `setView()` — the last two drive `layout.resize`,
  `layout.hide` and `layout.show`.

Third party, installed first, not included here:
[`herdr-agent-ask`](https://github.com/sachin-philip/herdr-agent-ask) provides
`asks`, `tabs-asks` and `spaces-asks`. Patch them:

- `asks`: a module-level `SCALE`/`ts()` with every `text_size()` through it, from
  `text_scale` in `~/.config/herdr-app/asks.json`; the header becomes a fold control
  (chevron + title at a literal `text_size(12.5)`, which deliberately skips `ts()`);
  `cx.stop_propagation()` on the All toggle; the empty state reads "No questions
  waiting in …".
- `tabs-asks`: `togglePanel`/`syncPanel` just show and hide `panel`; its three panel
  buttons become one **Info** button; `describe(tab)` names unnamed tabs from their
  panes.

Shipped mods used as they are: `agents`, `workspace-chrome`, `workspace-status`,
and `menu`, `new-menu`, `picker` and `peek` through the chrome.

Config this layout expects: `settings.json` `"font_size": 13`, and `asks.json`
`{"label": "Questions", "text_scale": 1.08}`.

## Watch out

- **A `column` nested in a `stack` doesn't lay out** — the stack draws only its last
  child. The panel's four blocks are siblings in one column for that reason.
- **Herdr docks a new mod folder into the shown layout** the first time it sees it,
  so write `mod.json` with `"place": "none"` *as you create the folder*, or a stray
  block lands in the layout root.
- **`mod.clone` rewrites strings** inside the copy: `mods/pane/` becomes
  `mods/pane-chat/` and `"mod": "pane"` becomes `"mod": "pane-chat"`. Re-read a
  clone before patching it, and don't splice by line number — the shipped `pane`
  mod's `me()` and `button()` methods are easy to delete by accident, and `render`
  then throws `not a function`.
- **Shipped mods belong to Herdr and `asks` to its author.** Clone before editing,
  and expect an update of the Asks mod to overwrite its patches. The clones are in
  this repo too, so a second machine can install rather than rebuild them; each
  keeps its `cloned_from` in `mod.json`, and only `agent-status`, `file-view`,
  `chat-log`, `rail` and `artifacts` were written here.
- **`herdr-app do <mod>.<command>` only works for a command the app knows**, and it
  learns them from `mod.json`'s `palette`. Without an entry there the CLI answers
  `unknown command`, even with the mod loaded and listening.
- **Nothing inserts text into a terminal without running it** except `hc keys
  <terminal> <key>...`, one key name per character, and it has no shift: `G` types
  `g`, and `:`, `@` and `_` are rejected. That is why Reconnect all is one button
  sending `/mcp reconnect all` with `hc send` rather than a per-server command.
- **KeepingYouAwake** holds sleep off by spawning `caffeinate -di -w <its own pid>`,
  so read the state from a `caffeinate` whose *parent* is the app — Claude Code runs
  its own `caffeinate -i -t 300` during a turn. Its bundle id is
  `info.marcel-dierkes.KeepingYouAwake` and it writes no readable prefs domain.
- **Transcripts.** The last assistant reply can sit far from the end of the file
  when images were pasted, so widen the tail read (512KB, then 4x, then 32x) until
  an assistant line with `usage` turns up, or the model reads as `?`.
- **MCP.** Let the `✔`/`✘`/`!` mark decide a server's state. Matching the note for
  the word "auth" mislabels a *failed* server whose error mentions authorization.
- Guard `s.ctx ?? {}` and `s.ctx_total ?? 0`: a fresh chat has no usage yet.
- `.transition("width", 400)` — the second argument is a number, not an object.
- Limits come from Claude Code's cache, so they lag its own `/usage`; say so in the
  tooltip. The chat log is capped at 500 messages and 240 characters each, and the
  diff modal at 3000 lines.

## Done when

- `herdr-app check mods/agent-status mods/file-view mods/chat-log` passes, then
  `layout.switch {name: "goat"}` shows the window with an empty right edge.
- The **Info** button in the tab bar shows and hides the panel; Questions, Directory
  and Status each fold to a header and back when their header is clicked, and are
  still folded after editing a mod file (a reload).
- With a repo pane focused, the Directory header offers `Diff`; focusing a pane that
  is not in a repo drops it back to `Files` within 2 seconds.
- Clicking a file in Directory opens the modal with that file's text; `Open as tab`
  turns it into a pane; Esc closes the modal.
- Clicking a changed file in Diff opens the modal showing `@@` hunks.
- The bar under a Claude Code pane reads a time, `Claude Code`, the model, a context
  bar and the folder; clicking the time opens a chat log tab with per-message times.
- Status shows the 5-hour and weekly percentages, an Awake pill that moves the
  KeepingYouAwake cup in the menu bar, and an MCP line; with a server down, the
  **Reconnect all** pill appears and lands `/mcp reconnect all` in the focused chat.
- A tab that nobody named reads as its session title or folder, never as `1`.
