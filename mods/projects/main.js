// Projects: the sidebar's top half as a directory tree instead of a list of spaces.
//
// A Herdr space already *is* a folder — it has one its terminals start in, and nearly
// every space is named after it — so this draws the folder and hangs what is running in
// it underneath: terminals and agents, each with its status. A space whose folder sits
// inside another space's folder (a worktree, a sub-project) nests under it.
//
// Nothing here replaces the space model: a folder row is a space, clicking one runs
// `space.select`, and a child row runs `pane.focus`. To go back to the old list, point
// the `spaces` block at `spaces-asks` again in layouts/webstorm.json — this mod is a
// separate folder and changes nothing else.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, shared, setShared, layout, home, props } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Desaturated chips, the same set the spaces list used: eleven terminal-bright squares
// down a grey sidebar were the most colourful thing in the window.
const MARK = { ansi6: "#4a9ba8", ansi3: "#c08a4c", ansi4: "#4e7dd1", ansi5: "#a86ba8", ansi2: "#5c9e6b", ansi1: "#b06060" };
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

const tilde = (path, remote) => {
  const h = home();
  if (!path) return "";
  if (remote || !h) return path;
  return path === h ? "~" : path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
};
const base = (path) => (path || "").replace(/\/+$/, "").split("/").pop();

// Where the projects live. The block can say so — `props: { root: "~/code" }` in the
// layout — and everything under it is written relative to it, so a row reads `herdr`
// rather than `~/Projects/herdr`. A space somewhere else keeps its whole path, which
// is how you spot it. A space on another machine keeps its own too: our root means
// nothing there.
const DEFAULT_ROOT = "~/Projects";
function root() {
  const raw = (props()?.root ?? DEFAULT_ROOT).replace(/\/+$/, "");
  const h = home();
  if (!h) return raw;
  return raw === "~" ? h : raw.startsWith("~/") ? `${h}/${raw.slice(2)}` : raw;
}
function label(path, remote) {
  if (!path) return "";
  if (remote) return path;
  const r = root();
  if (path === r) return base(r);
  if (r && path.startsWith(`${r}/`)) return path.slice(r.length + 1);
  return tilde(path, false);
}

// Asks waiting in a space (mods/tabs-asks/state.js writes the shape).
function waiting(spaceId) {
  const st = shared("asks.state");
  if (!st || !Array.isArray(st.asks)) return 0;
  return st.asks.filter((a) => a.state === "pending" && a.space === spaceId && a.kind !== "UNCLEAR").length;
}

// What a pane is called: a name someone gave it, then the agent's own session title,
// then the program. The same rule as the tab bar and the agents list.
function paneName(p) {
  if (p.name) return p.name;
  const title = (p.title ?? "").trim();
  const own = Boolean(p.program?.agent) && title && title !== p.program?.name
    && title !== p.terminal && !title.startsWith("~") && !title.startsWith("/");
  if (own) return title;
  return p.program?.name || p.mod || base(p.cwd) || "Terminal";
}

export default class Projects extends View {
  init(_props, cx) {
    this.folded = new Set(JSON.parse(localStorage.getItem("projects.folded") ?? "[]"));
    this.pressed = null;
    cx.timer.every(1000, (cx) => cx.notify());
  }

  fold(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    this.remember(cx);
  }

  foldAll(ids, cx) {
    for (const id of ids) this.folded.add(id);
    this.remember(cx);
  }

  unfoldAll(cx) {
    this.folded.clear();
    this.remember(cx);
  }

  remember(cx) {
    localStorage.setItem("projects.folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  // A header button, the size the panel headers use elsewhere.
  tool(id, icon, tip, click, enabled) {
    const t = theme();
    return div().id(id).size(20).flex_none().flex().items_center().justify_center().rounded(4)
      .text_color(enabled ? t.dim : t.unknown).tooltip(tip)
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { if (enabled) click(cx); })
      .child(svg(`mods/projects/${icon}.svg`).size(13));
  }

  // One row per space, labelled by where it actually is — its first terminal's live
  // folder, not `space.folder`, which is only where the space was made (most of these
  // say `~/Projects` or `~`). The panes in it hang underneath.
  //
  // No nesting by containment: with every project under `~/Projects` and a space
  // sitting on `~/Projects` itself, one parent would indent the entire list. Herdr's
  // own order is kept, so ctrl-1…9 still match what you see.
  tree() {
    const ps = panes();
    return spaces().map((s) => {
      const tabs = new Set((s.tabs ?? []).map((c) => c.id));
      const mine = ps.filter((p) => tabs.has(p.tab));
      const path = mine.find((p) => p.cwd)?.cwd || s.folder || "";
      return { s, path, panes: mine, machine: s.machine ?? null, depth: 0, label: label(path, Boolean(s.machine)) };
    });
  }

  colours(list) {
    const ids = new Set(list.map((r) => r.s.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const { s } of list) {
      if (kept[s.id] || s.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[s.id] = PALETTE.reduce((best, c) => (uses(c) < uses(best) ? c : best));
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    return kept;
  }

  dot(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900);
    const colour = status === "blocked" ? t.blocked : status === "done" ? t.done : t.dim;
    return div().size(6).rounded(3).flex_none().bg(colour);
  }

  // A terminal or agent inside a folder.
  child(p, t, depth) {
    // A shell's own glyph is `>_`, which under a folder's chevron reads as a second
    // expander. Shells get a terminal window; agents keep their own icon.
    const pic = p.program?.shell || !p.program?.icon
      ? svg("mods/projects/shell.svg").size(13).flex_none().text_color(t.dim)
      : (p.program.tint ? svg(p.program.icon).size(13).flex_none().text_color(t.dim) : image(p.program.icon).size(13).flex_none());
    const elsewhere = p.cwd && p.cwd !== this.folderOf(p) ? base(p.cwd) : null;
    return h_flex().id(`pane-${p.pane}`).h(22).flex_none().pl(18 + depth * 14).pr(10).gap(7).items_center()
      .text_size(11.5).cursor_pointer()
      .when(p.focused, (el) => el.bg(t.selected))
      .when(!p.focused, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("pane.focus", { pane: p.pane }))
      .tooltip(`${paneName(p)}${p.cwd ? ` — ${tilde(p.cwd, false)}` : ""}`)
      .child(pic)
      .child(div().flex_1().min_w(0).truncate().text_color(p.focused ? t.foreground : t.muted).child(paneName(p)))
      .when(Boolean(elsewhere), (el) => el.child(div().flex_none().max_w(90).truncate().text_size(10.5).text_color(t.dim).child(elsewhere)))
      .child(this.dot(t, p.status));
  }

  folderOf(p) {
    return this._folders?.[p.pane] ?? null;
  }

  row(r, t) {
    const { s } = r;
    const shut = this.folded.has(s.id);
    const n = waiting(s.id);
    const named = s.named && s.name.toLowerCase() !== base(r.path).toLowerCase() ? s.name : null;
    const branch = s.branch && s.branch !== "main" && s.branch !== "master" ? s.branch : null;
    return h_flex().id(`project-${s.id}`).h(26).flex_none().pr(10).gap(7).items_center()
      .pl(10 + r.depth * 14).cursor_pointer()
      .when(s.active, (el) => el.bg(t.selected))
      .when(!s.active, (el) => el.hover((el2) => el2.bg(t.hover)))
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", () => openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: s.id } } }))
      .tooltip(r.machine ? `${r.path} · ${r.machine}` : r.path)
      .child(div().id(`fold-${s.id}`).size(14).flex_none().flex().items_center().justify_center().text_color(t.dim)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.fold(s.id, cx); })
        .child(r.panes.length ? svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11) : div().size(11)))
      .child(div().flex_none().min_w(0).max_w(220).truncate().text_color(t.foreground).child(r.label || s.name))
      .when(Boolean(named), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(named)))
      .when(n > 0, (el) => el.child(div().flex_none().h(16).min_w(16).px(5).rounded(8).flex().items_center().justify_center()
        .text_size(10).font_semibold().bg(t.blocked).text_color(t.background).child(String(n))))
      .child(div().flex_1())
      .when(Boolean(branch), (el) => el.child(div().flex_none().min_w(0).max_w(120).truncate().text_size(11).text_color(t.dim).child(branch)))
      .when(Boolean(r.machine), (el) => el.child(svg("mods/workspace-chrome/server.svg").size(11).flex_none().text_color(t.dim)))
      .when(shut && r.panes.length > 0, (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(String(r.panes.length))));
  }

  // The rail: one chip per folder, as the spaces list did.
  compact(r, t, colours) {
    const colour = colours[r.s.id] ?? "ansi6";
    const fill = colour.startsWith("#") ? colour : (MARK[colour] ?? t[colour]);
    return h_flex().id(`project-${r.s.id}`).h(26).flex_none().items_center().justify_center()
      .tooltip(r.path)
      .when(r.s.active, (el) => el.bg(t.selected))
      .when(!r.s.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: r.s.id }))
      .child(h_flex().size(17).flex_none().rounded(4).bg(fill).items_center().justify_center()
        .text_size(10).font_bold().text_color("#ffffff").child([...(base(r.path) || r.s.name || "?")][0]?.toUpperCase() ?? "?"));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const list = this.tree();
    const colours = this.colours(list);
    this._folders = {};
    for (const r of list) for (const p of r.panes) this._folders[p.pane] = r.path;
    // Only a folder with something in it folds, so the buttons go dim when there is
    // nothing left to do.
    const foldable = list.filter((r) => r.panes.length).map((r) => r.s.id);
    const anyOpen = foldable.some((id) => !this.folded.has(id));
    const anyFolded = foldable.some((id) => this.folded.has(id));
    const rows = [];
    for (const r of list) {
      rows.push(collapsed ? this.compact(r, t, colours) : this.row(r, t));
      if (collapsed || this.folded.has(r.s.id)) continue;
      for (const p of r.panes) rows.push(this.child(p, t, r.depth));
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(12)
      .child(h_flex().h(30).pl(10).pr(6).gap(6).items_center().text_size(12).text_color(t.foreground)
        .when(!collapsed, (el) => el.child(div().flex_none().font_semibold().child(props()?.title ?? "Spaces"))
          .child(div().flex_1())
          .child(div().flex_none().min_w(0).truncate().text_size(10.5).font_normal().text_color(t.dim).child(tilde(root(), false)))
          .child(this.tool("unfold-all", "expand-all", "Expand all", (cx) => this.unfoldAll(cx), anyFolded))
          .child(this.tool("fold-all", "collapse-all", "Collapse all", (cx) => this.foldAll(foldable, cx), anyOpen))))
      .child(v_flex().id("projects-list").flex_1().min_h(0).pt(2).pb(8).overflow_y_scrollbar().mode("always").children(rows));
  }
}
