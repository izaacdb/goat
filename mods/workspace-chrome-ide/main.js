import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, openOverlay } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

export default class WorkspaceChrome extends View {
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, icon, label, dim, action) => h_flex().id(id).h(22).px(10).gap(7).items_center().rounded(4)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(label))
        .text_color(dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(action).child(svg(`mods/workspace-chrome-ide/${icon}.svg`).size(14))
        .when(!collapsed, el => el.child(label));
      const ready = div().size(6).rounded_full().bg(t.accent);
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(0).pt(4).pb(6).text_size(11.5)
        .when(collapsed, el => el.px(0).items_center())
        .child(row("settings", "settings", "Settings", false, () => run("app.settings"))
          .when(Boolean(updates().app.ready), el => el.child(collapsed ? ready.absolute().top(5).right(6) : ready)))
        .child(row("machine", "plus", "Add machine", true, () => run("mod.open", { name: "machine-add" })));
    }
    // The full-width toolbar: the band above everything, as an IDE has. The traffic
    // lights sit in it, so it pads for them whatever the sidebar is doing. No
    // collapse button: the left stripe (mods/rail) opens and closes the sidebar,
    // and the narrow rail it used to collapse to never looked right here.
    if (props()?.toolbar) {
      const mac = window()?.platform === "macos" && !window()?.fullscreen;
      return h_flex().size_full().bg(t.chrome).pl(mac ? 76 : 10).pr(8).gap(2).items_center().text_size(12)
        .child(h_flex().gap(7).items_center()
          .child(image("frame/welcome/herdr.png").size(16).rounded(4))
          .child(div().font_semibold().text_color(t.foreground).child("Goat")))
        .child(div().flex_1());
    }
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 10).pr(8).gap(2).items_center().text_size(12)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center().child(image("frame/welcome/herdr.png").size(16).rounded(4)).child(div().font_semibold().text_color(t.foreground).child("Goat"))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/workspace-chrome-ide/search.svg").size(15), () => run("mod.open", { name: "picker-named" }))))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/workspace-chrome-ide/sidebar.svg").size(15), toggleSidebar)));
  }
}
