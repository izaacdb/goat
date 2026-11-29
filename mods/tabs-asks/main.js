// Herdr's tab bar (mods/tabs, 0.1.13) plus an "Asks" button beside Files and Changes, with a
// count of decisions waiting in the shown space. This copy also runs the Asks engine: it is
// always on screen, so asks are found, understood and toasted before the panel is opened.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, layout, settings, nextCommand, focused } from "herdr";
import { Engine } from "./engine.js";
import { readState, loadConfig } from "./state.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    this.engine = new Engine();
    const config = (cx) => cx.spawn(async (cx) => { this.engine.config = await loadConfig(); this.engine._backend = undefined; this.engine._codex = undefined; cx.notify(); });
    config(cx);
    cx.timer.every(30000, config);
    cx.timer.every(1000, (cx) => this.engine.tick(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "toggle") this.togglePanel("asks", c === "open");
        else if (c === "open") this.togglePanel("asks", true);
        else if (c === "recheck") this.engine.recheck();
        cx.notify();
      }
    });
  }

  togglePanel(_id, forceOpen) {
    const panel = find(layout(), "panel");
    const on = panel && !panel.hidden;
    if (on && !forceOpen) run("layout.hide", { id: "panel" });
    else run("layout.show", { id: "panel" });
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : "info";
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = stored === "info" ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) run("layout.show", { id: "panel" });
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render(cx) {
    this.engine.tick(cx);
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // An unnamed tab is called "2" by its position, which says nothing. Describe it
    // instead: the pane's own name, else what the agent is on, else its folder.
    const describe = (c) => {
      const here = panes().filter(p => p.tab === c.id);
      const p = here.find(x => x.program?.agent) ?? here[0];
      if (!p) return c.name;
      if (p.name) return p.name;                                  // pane.rename, e.g. a file tab
      const folder = p.cwd ? p.cwd.split("/").filter(Boolean).pop() : null;
      const title = (p.title ?? "").trim();
      // Shells title themselves with the folder or the program; only an agent's own
      // title (Claude Code's session title) is worth more than the folder name.
      const ownTitle = Boolean(p.program?.agent) && title && title !== p.program?.name
        && title !== p.terminal && !title.startsWith("~") && !title.startsWith("/");
      return ownTitle ? title : folder ?? p.program?.name ?? p.mod ?? "Terminal";
    };
    const item = (c, i) => {
      const program = panes().find(p => p.tab === c.id && p.program?.agent)?.program ?? panes().find(p => p.tab === c.id)?.program;
      const name = c.named ? c.name : describe(c);
      return h_flex().id(`tab-${c.id}`).relative().h_full().px(12).gap(7).items_center().flex_none().text_size(12)
        .bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .when(c.active, el => el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights && !find(root, "toolbar")
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    // The focused pane's split controls, at the head of the strip: an IDE keeps them
    // by the editor's tabs, not down in the status bar. Only where the layout has a
    // toolbar (the WebStorm one); the Asks layout leaves them on the pane header.
    const hot = panes().find(p => p.focused);
    const paneButton = (id, icon, tip, command, args) => div().id(id).size(22).flex_none().flex().items_center().justify_center()
      .rounded(4).cursor_pointer().text_color(t.dim).tooltip(tip)
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(() => run(command, args))
      .child(svg(`mods/pane-chat/${icon}.svg`).size(13));
    const paneControls = !(hot && find(root, "toolbar")) ? null : h_flex().flex_none().gap(2).items_center().pr(8)
      .child(paneButton("pane-split-right", "split-right", "Split right", "pane.split", { direction: "right", pane: hot.pane }))
      .child(paneButton("pane-split-down", "split-down", "Split down", "pane.split", { direction: "down", pane: hot.pane }))
      .child(paneButton("pane-zoom", hot.zoomed ? "unzoom" : "zoom", hot.zoomed ? "Unzoom pane" : "Zoom pane", "pane.zoom", { pane: hot.pane }));
    const panel = find(root, "panel");
    this.syncPanel(space, panel);
    // One button for the whole side panel: Asks, Files and Status fold inside it.
    // A layout with a tool-window stripe (mods/rail) has a button per section already,
    // so the button and its waiting count stay off there.
    const infoButton = (badge) => {
      const on = panel && !panel.hidden;
      return h_flex().id("panel-info").relative().h_full().px(10).gap(5).flex_none().items_center()
        .text_size(12).bg(on ? t.raised : t.chrome).text_color(on ? t.foreground : t.muted)
        .when(on, el => el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => run(on ? "layout.hide" : "layout.show", { id: "panel" }))
        .child(svg("mods/tabs-asks/asks.svg").size(14)).child("Info")
        .when(Boolean(badge), el => el.child(badge));
    };
    // Pending asks: a count for the shown space, and a dim one when other spaces have some too.
    const pending = readState().asks.filter(a => a.state === "pending" && !a.notice);
    const here = pending.filter(a => a.space === (space?.id ?? focused()?.space)).length, elsewhere = pending.length - here;
    const badge = pending.length ? h_flex().gap(3).items_center()
      .when(here > 0, el => el.child(div().h(16).min_w(16).px(5).rounded(8).flex().items_center().justify_center().text_size(10.5).font_semibold().bg(t.blocked).text_color(t.background).child(String(here))))
      .when(elsewhere > 0, el => el.child(div().text_size(10.5).text_color(t.dim).child(here ? `+${elsewhere}` : `${elsewhere} elsewhere`))) : null;
    return h_flex().size_full().min_w(0).pr(6).pl(lightsPadding).gap(0).items_center().bg(t.chrome).border_t(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .when(Boolean(paneControls), el => el.child(paneControls))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(0).overflow_x_scrollbar().children(shown.map(item)))
      .when(!find(root, "toolbar"), el => el.child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))))
      .when(!find(root, "rail"), el => el.child(infoButton(badge)))
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
