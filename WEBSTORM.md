# WebStorm

A second Herdr layout in this repo, next to [Goat](RECIPE.md). Same idea — a window
for working beside coding agents — wearing JetBrains' New UI: two horizontal bands
(toolbar, status bar) with four vertical ones between them (tool-window stripe,
sidebar, editor, tool-window stripe), square corners everywhere, and tool windows
that are a *lighter* surface than the editor rather than cards floating on it.

Goat keeps Herdr's own shape and adds an Info panel. This one rebuilds the window:
`layouts/webstorm.json`, the `jetbrains` theme, two new mods, and a list of edits to
clones of the shipped mods.

## What you see

```
root   column   toolbar(30) · body · status(24)
body   row      rail-left(32) · sidebar(262) · work · panel(334) · rail(32)
work   column   tabs(30) · main
```

The two things to copy from an IDE are both structural. **The status bar is the
window's**, not the editor's, so it runs the full width under everything. **The tab
strip is the editor's**, so it stops at the editor — the sidebar and the right panel
start under the toolbar and are the same height as each other. Getting this wrong is
what makes a layout look like a terminal with panels bolted on: a tab bar that spans
the window, or a status bar that stops where the sidebar begins.

| Block | What it is |
|---|---|
| `toolbar` | 30px, `workspace-chrome-ide` with `props: {toolbar: true}`, `window_drag`. The product name and icon, and on macOS 76px of left padding so the traffic lights sit inside it. Nothing else — every button that was here moved. |
| `rail-left` | 32px, `rail` with `props: {side: "left"}`. New (+), Go to (magnifier), then Spaces and Agents. |
| `sidebar` | 262px, `chrome`, not resizable: `spaces` (the `projects` mod) over `agents`, both weight 1, min 90. |
| `work` | `tabs` (30px, `tabs-asks`) over `main`, the active tab's panes. |
| `panel` | 334px, `chrome`, gap 0: `asks`, `files-info`, `changes-info` (hidden), `artifacts-info` (hidden), `agent-status` (186px). Herdr's Info panel from Goat, flattened. |
| `rail` | 32px, `rail` with no props: Questions, Directory, Changes, Status, Artifacts. |
| `status` | 24px, `workspace-status-ide`. |

**One line, one pixel.** `root`, `body`, `work` and `panel` each carry
`"divider": {"width": 1, "color": "border"}`, and **no mod draws a border on an edge
it shares with another block** — every one that did (the panel sections' `border_t`,
the tab strip's, the status bar's, the stripes' `border_l`/`border_r`) put a second
hairline beside the divider. Worth measuring rather than eyeballing: on a 2x display a
correct line is a 2px run of the border colour, and a doubled one is 4px.

The pane frame is `radius 0`, `border {width: 0}`, `gap 1`, `veil 0.15` and
`focus {width: 1, color: "#3574f0b3"}`, with Goat's `pane-chat` header pinned under the
pane at 24px. Three goes at "which pane has the keyboard" landed there: a grey hairline
ring sat beside the window's own divider and read as a 2px smudge; the header alone
(raised, lit name, the others dim) left split panes with nothing between them; accent at
70% reads as a blue line beside a grey one, and `gap 1` separates the panes themselves.
Herdr ignores `lone` where `focus` is concerned, so a tab's only pane is ringed too.

## The look

`themes/jetbrains.json` is New UI dark measured off a WebStorm window: editor
`#1e1f22`, tool windows and chrome `#2b2d30`, raised `#393b40`, borders `#393b40`,
accent `#3574f0`, text `#dfe1e5` over muted `#a9adb5` and dim `#6f737a`. Selection in
a list is `#2b3548` — a wide full-bleed band in the saturated navy that looks right on
a thin pill is overbearing. The theme is named after neither the layout nor the IDE
feature it mimics, so Herdr offers it on any layout; a theme named `webstorm` would
only be offered on this one.

Fonts: `"font": "JetBrains Mono"`, `"ui_font": "Inter"`. Inter is not usually
installed — drop `Inter-Regular/Medium/SemiBold/Bold.ttf` into any mod's `fonts/`
folder (this layout uses `mods/workspace-chrome-ide/fonts/`) and Herdr loads them at
start and on the next look change. To check a font really loaded rather than fell
back, render the same frame with each name and compare the crops; the fallback is
silent.

Sizes are written at zoom 1 and the window runs at `settings.json` `"zoom": 1.1`.
Zoom belongs to the person, not the layout, so it scales every other layout and the
terminals too.

Density, measured off WebStorm and worth matching: list rows 22–26 (two-line rows 38),
section headers 30, tab strip 31, stripe 32 with 24px buttons, radius 4 on anything
that has one, text 11–12.5. Herdr's own defaults — 30px rows, 8px gaps, radius 10 —
are a good UI and the wrong one here.

## The mods this repo adds

### `mods/rail` — the tool-window stripes

One mod for both edges; `props.side` picks which. `SIDES` holds, per side, the column
the buttons open (`sidebar` or `panel`), the buttons (each a block id, a label and an
icon), and for the left side a list of `actions` — the + and Go to, which run instead
of toggling and never light up.

A button is **lit** when its block and its column are both out. Clicking a lit button
hides the block, and the last one out hides the column too, so the sidebar or the panel
disappears rather than sitting there empty. Clicking an unlit one shows both. It asks
`canFold()` before reading a section's fold state: here nothing folds, and a stale
`info.folded` flag would otherwise leave a button dark beside an open section.

Directory and Changes are two blocks but one section (`collapse.js`), so their buttons
call `setView` instead of showing a block — a stripe that stacked both would be
lying about the panel.

Keep the column one even pitch: 24px buttons, 8px gaps, 4px side padding, 8px top.
A rule between the actions and the toggles carries the gap on both sides and makes
the stripe look uneven.

### `mods/projects` — folders, not space names

The sidebar's top half as a directory tree: a row per folder, the terminals and agents
running in it underneath, each with its status. A folder row is still a Herdr space —
clicking one runs `space.select`, right-click opens the space menu, a child row runs
`pane.focus` — so nothing in the space model is replaced, only how it reads.

Two things to know if you build on it:

- **`space.folder` is where a space was *made*, not where it is.** Nearly every space
  reports `~/Projects` or `~`, which labels ten rows identically and hangs the wrong
  agents under them. The row's folder is its first pane's live `cwd`, falling back to
  `space.folder`.
- **No nesting by containment.** With a space sitting on `~/Projects` and every project
  inside it, one parent indents the whole list. Herdr's own order is kept, so
  `ctrl-1…9` still match what you see.

`props.root` (default `~/Projects`) is what paths are written against, so a row reads
`herdr`; the root itself sits dim in the header, and anything outside it — or on another
machine — keeps its whole path. The header also carries Expand all and Collapse all,
each dim when it would do nothing. A shell child draws the mod's own `shell.svg`: the
program table's shell glyph is a bare `>_`, which under a folder's chevron reads as a
second expander.

### `mods/artifacts` — the Artifacts section

The pages and docs published to claude.ai, newest first, with a document or page icon,
the date, and `exec("open", [url])` on click.

Nothing on the machine can list them — there is no CLI for it — so the panel reads a
file an agent writes, `mods/artifacts/list.json`, which this repo does not ship:

```json
{ "updated": "2026-11-29T11:48:00+00:00",
  "artifacts": [
    { "title": "Project Index",
      "url": "https://claude.ai/artifact/…",
      "kind": "page",
      "edited": "2026-11-25" }
  ] }
```

Ask a Claude session with the Artifact tool to refresh it. The mod watches its own
folder, so the panel follows the write with no reload; the ↻ in the header re-reads
the file by hand.

## What the shipped mods needed

Herdr's mods belong to Herdr: `mod.clone` first, and expect an update to overwrite the
copy. Goat's recipe covers `asks`, `files-info`, `changes-info`, `spaces-asks`,
`tabs-asks` and `pane-chat`; this layout adds three more clones and changes several of
the same files again.

Those clones are **in this repo** under `mods/`, so the layout can be installed rather
than rebuilt by hand — see [Install](#install). They keep their `cloned_from` in
`mod.json`: everything but `rail`, `artifacts`, `agent-status`, `file-view` and
`chat-log` started as someone else's mod, Herdr's own or the Asks author's, and the
table below is what changed in each.

| Clone | From | What changed |
|---|---|---|
| `workspace-chrome-ide` | `workspace-chrome` | A `props.toolbar` branch: the brand, 76px of lights padding on macOS, nothing else. No collapse button — the left stripe opens and closes the sidebar, and the 76px narrow rail it used to collapse to never looked right. |
| `workspace-status-ide` | `workspace-status` | `px(10)`, `gap(14)`, 11px, 12px icons; Add machine and Settings at the right beside the palette hint, with an accent dot on the gear when an update is waiting. They used to be a footer under the agents list; in an IDE they are the app's own footer. |
| `picker-named` | `picker` | Names a tab the way the tab bar does instead of printing its position: a pane renamed by hand, then the agent's own session title, then the folder. The typed filter searches the drawn name too. Point `keys.json`'s `cmd-p` and the stripe's magnifier at the clone. |

And in the clones Goat already has:

- **`tabs-asks`** — rectangular full-height tabs, `bg(raised)` when active with a 2px
  accent bar welded to the bottom, no radius, no gap, and no border of its own (the
  `work` column's divider rules the strip off from the editor). The focused pane's
  split-right, split-down and zoom buttons sit at the head of the strip, left of the
  tabs. The Info button and the tab-strip + stand down here: the stripe has a button
  per section, and the + lives in the stripe. Both go by what the layout contains
  (`find(root, "rail")`, `find(root, "toolbar")`), so the Goat layout keeps them.
- **`spaces-asks`** — Goat's space list, which `mods/projects` replaced here; it is
  still in the repo for that layout and as a one-line fallback (point the `spaces`
  block back at it). 26px square full-bleed rows (no side padding on the list, or the
  selection band floats), the folder under each name at 10.5px dim, and chips in a
  desaturated set rather than the terminal's ANSI colours: eleven bright squares down
  the sidebar were the most colourful thing in a grey window. `props: {bare: true}`
  makes its header a title, because the + moved to the stripe.
- **`agents-asks`** (a clone of `agents`) — the same density; a pane's own name
  (`pane.rename`) beats anything the title heuristics would guess; and a row reads
  **name · space**, what the agent calls itself in full colour and where it lives dim
  after it, rather than the other way round.
- **The panel sections** — `rounded(10)`, the border and `bg(background)` all go: a
  tool window is flush and lighter than the editor, and the column's divider draws the
  lines between them. Their headers don't fold either: with the stripe opening and
  closing each section, a chevron on every header is a second way to shut the same
  thing. They ask `canFold()` (in `collapse.js`, true only where the layout has no
  `rail` block) before drawing the chevron, before making the header clickable and
  before honouring a stored fold — so Goat, with no stripe, folds as it always did.
- **`pane-chat`** — the bar under each pane marks focus as well: raised with a lit name
  on the focused pane, sunk into the terminal background and dim on the others.

## Install

Everything the layout needs is here except one file. From a clone of this repo, with
Herdr not running or on another layout:

```sh
H=~/.config/herdr-app
cp -R mods/* "$H/mods/"            # overwrites same-named mods
cp themes/jetbrains.json "$H/themes/"
cp layouts/webstorm.json "$H/layouts/"
herdr-app do layout.switch '{"name":"webstorm"}'
```

Then three settings, none of which travel with a layout:

- `settings.json`: `"zoom": 1.1` — the window is designed at zoom 1 and run at 1.1.
- `keys.json`: `"cmd-p": "mod.open:picker-named"`, so the key opens the clone that
  names tabs rather than numbering them.
- `asks.json`: `{"label": "Questions", "text_scale": 1.08}`, as Goat's recipe says.

Inter travels: the four static weights are in `mods/workspace-chrome-ide/fonts/` with
their OFL licence, and Herdr loads a mod's `fonts/` folder at start.

The missing file is `mods/artifacts/list.json` — it is a list of someone's own
artifacts, so it is not in the repo. Until an agent writes one, the Artifacts section
says so rather than rendering empty.

## Watch out

- **Every copy of `collapse.js` must agree.** One per section mod plus the stripe's —
  six here. A new section needs its block in `HEADERS`, `OPEN` *and* `SECTION`, in all
  of them, or it folds in one place and not another. The copy in `mods/artifacts` is
  the five-section version; `mods/agent-status` in this repo is Goat's four.
- **A section that is not in `OPEN`** must skip the resize after showing: `run("layout.resize", {id})` with no `px` or `weight` is an error, and `{...undefined}` hides it.
- **`.mode()` on a scrollbar takes `scrolling`, `hover` or `always`.** Not `auto`.
- **`toLocaleString` ignores its options** in the mod engine and hands back the whole
  date. Format off the string.
- **Zoom is not the layout's.** Write sizes at zoom 1; `"zoom": 1.1` in `settings.json`
  is the person's and follows them to every layout.
- **`herdr-app check mods/<name>` runs from the Herdr home**, not from inside `mods/`.
- **A mod reaching another mod's files** works for assets (`svg("mods/x/y.svg")`) but
  not for JavaScript: imports resolve inside the mod's own folder, which is why
  `collapse.js` is copied rather than shared.
- **The traffic lights are the OS's.** `herdr-app shot` captures the app's surface
  without them, so a screenshot showing a 76px gap at the top left is right.

## Done when

- `herdr-app check mods/rail mods/artifacts` passes, `layout.switch {name:
  "webstorm"}` shows the window, and `herdr-app status` reports no errors.
- The window reads as two horizontal bands: the status bar runs the full width, and
  the tab strip starts where the editor does.
- Both stripes light their button when a tool window is open and clear it when it is
  closed; closing the last section on a side closes that side's column.
- Spaces and Agents close the sidebar entirely rather than squeezing it to a rail.
- A tab reads as its session title, in the strip and in `cmd-p`, never as `1`.
- Each space row shows its folder under its name, and its branch still fits on the
  first line.
- The Artifacts section lists what is in `list.json` and opens one in a browser; with
  no file it says so instead of rendering empty.
- Settings, Add machine and the palette hint are in the status bar; the split controls
  are at the head of the tab strip; + and Go to are at the top of the left stripe.
- The Spaces list reads as folders under `~/Projects`, each with its terminals and
  agents; Expand all and Collapse all work and go dim when they would do nothing.
- Every line in the window measures one point: sample a row and a column of a
  screenshot and look for 4px runs of the border colour.
