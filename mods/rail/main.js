// WebStorm's tool-window stripes: a column of icons down the edge of the window. One mod
// serves both — `props.side` picks which. On the right (default) a button opens its section
// of the Info panel, unfolds it if it was folded, and opens the panel column with it; on the
// left the buttons are the sidebar's two tool windows, Spaces and Agents. Clicking the lit
// one closes that section, and the last one out closes the column. Files and Changes are the
// two views of one section (collapse.js), so their buttons switch the view rather than
// stacking two blocks.
import { View, div, svg } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme, run, layout, props, shared, spaces, openOverlay } from "herdr";
import { canFold, folded, foldToggle, setView, view, OPEN } from "./collapse.js";

const SIDES = {
  right: {
    column: "panel",
    buttons: [
      { key: "asks", block: "asks", label: "Questions", icon: "mods/rail/question.svg", badge: true },
      { key: "files", block: "files-info", label: "Directory", icon: "mods/workspace-chrome/folder.svg", view: "files" },
      { key: "diff", block: "changes-info", label: "Changes", icon: "mods/workspace-chrome/git-compare.svg", view: "diff" },
      { key: "status", block: "agent-status", label: "Status", icon: "mods/rail/activity.svg" },
      { key: "artifacts", block: "artifacts-info", label: "Artifacts", icon: "mods/rail/artifact.svg" },
    ],
  },
  left: {
    column: "sidebar",
    // Above the tool windows, the two things you start work with, as the top of a
    // JetBrains stripe has its own actions before the tool buttons.
    actions: [
      { key: "new", label: "New tab, space or agent", icon: "mods/workspace-chrome-ide/plus.svg",
        click: () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }) },
      { key: "go", label: "Go to a tab, space or agent", icon: "mods/workspace-chrome-ide/search.svg",
        click: () => run("mod.open", { name: "picker-named" }) },
    ],
    buttons: [
      { key: "spaces", block: "spaces", label: "Spaces", icon: "mods/workspace-chrome-ide/layers.svg" },
      { key: "agents", block: "agents", label: "Agents", icon: "mods/rail/bot.svg" },
    ],
  },
};

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Pending asks: the count the tab bar's Info button used to carry, now on the Questions
// button, since the stripe replaced that button. The shown space's asks get the number;
// asks waiting in other spaces only get a dot, as the Spaces list names them anyway.
function waiting() {
  const st = shared("asks.state");
  if (!st || !Array.isArray(st.asks)) return { here: 0, elsewhere: 0 };
  const shownSpace = spaces().find((s) => s.active)?.id;
  const pending = st.asks.filter((a) => a.state === "pending" && !a.notice);
  const here = pending.filter((a) => a.space === shownSpace).length;
  return { here, elsewhere: pending.length - here };
}

export default class Rail extends View {
  side() {
    return SIDES[props()?.side === "left" ? "left" : "right"];
  }

  // Shown means the block and the column are both out: with the column closed every button
  // is off, so the next click reopens it. Lit means shown and unfolded.
  shown(root, id) {
    const column = find(root, this.side().column), node = find(root, id);
    return Boolean(column && !column.hidden && node && !node.hidden);
  }

  lit(root, b) {
    if (b.view && view() !== b.view) return false;
    return this.shown(root, b.block) && !(canFold() && folded(b.block));
  }

  click(b, cx) {
    const side = this.side(), root = layout(), id = b.block;
    if (this.lit(root, b)) {
      run("layout.hide", { id });
      if (!side.buttons.some((o) => o.key !== b.key && this.lit(root, o))) run("layout.hide", { id: side.column });
      cx.notify();
      return;
    }
    // Switching view hides the other block for us; otherwise just bring this one out.
    if (b.view && view() !== b.view) setView(b.view, cx);
    else run("layout.show", { id });
    run("layout.show", { id: side.column });
    if (canFold() && folded(id)) foldToggle(id, cx);
    else if (OPEN[id]) run("layout.resize", { id, ...OPEN[id] });
    cx.notify();
  }

  button(t, root, b) {
    const on = this.lit(root, b);
    const n = b.badge ? waiting() : { here: 0, elsewhere: 0 };
    return div().id(`rail-${b.key}`).relative().size(24).flex_none().flex().items_center().justify_center()
      .rounded(4).cursor_pointer().tooltip(b.label)
      .text_color(on ? t.accent_foreground : t.foreground)
      .when(on, (el) => el.bg(t.accent))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.click(b, cx))
      .child(svg(b.icon).size(16))
      .when(n.here > 0, (el) => el.child(div().absolute().top(-3).right(-3).h(14).min_w(14).px(4).rounded(7)
        .flex().items_center().justify_center().text_size(9.5).font_semibold()
        .bg(t.blocked).text_color(t.background).child(String(n.here))))
      .when(n.here === 0 && n.elsewhere > 0, (el) => el.child(
        div().absolute().top(0).right(0).size(6).rounded(3).bg(t.blocked)));
  }

  // An action, not a toggle: it never lights up, it just runs.
  act(t, a) {
    return div().id(`rail-${a.key}`).size(24).flex_none().flex().items_center().justify_center()
      .rounded(4).cursor_pointer().tooltip(a.label).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(() => a.click())
      .child(svg(a.icon).size(16));
  }

  render() {
    const t = theme(), root = layout(), side = this.side();
    const toggles = side.buttons.filter((b) => find(root, b.block));
    const actions = side.actions ?? [];
    // No edge of its own: the `body` row's divider draws every vertical line in the
    // window, so a border here would sit beside it as a second one.
    return v_flex().size_full().bg(t.chrome)
      .pt(8).px(4).gap(8).items_center()
      // One even column: the actions sit on the same 8px pitch as the toggles, with
      // no rule between the groups — the rule's own gaps made the stripe look uneven.
      .children(actions.map((a) => this.act(t, a)))
      .children(toggles.map((b) => this.button(t, root, b)));
  }
}
