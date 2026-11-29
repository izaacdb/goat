// A pane's header, which the asks layout puts *under* the pane, with the chat's own
// numbers on the right: which model is answering, at what effort, and how full its
// context is. Those are per chat, which is why they live here and not in Status.
//   { "tab": "active", "pane": { "header": { "content": { "mod": "pane-chat" },
//                                            "position": "bottom" } } }
// A clone of the shipped `pane` mod. Props from the app: { pane, terminal }.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, exec, appHome, window as appWindow, checking } from "herdr";

const EVERY_MS = 5000;
const CONTEXT_FULL = 500000;  // the same mark the Status section's bar used
const k = (n) => n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n ?? 0);

// Clock time of an ISO stamp from the transcript; every message carries one, so this
// costs the conversation nothing.
function clock(iso, withSeconds) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}${withSeconds ? `:${pad(d.getSeconds())}` : ""}`;
}

const since = (iso) => {
  const d = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(d)) return "";
  const s = Math.max(0, Math.round((Date.now() - d) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
};

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init(_props, cx) {
    this.hovered = false;
    this.chat = null;       // { model_name, effort, ctx_total } for this pane's agent
    this.busy = false;
    if (checking()) return;
    this.reload(cx);
    cx.timer.every(EVERY_MS, (cx) => this.reload(cx));
  }

  // The agent's model and context, read for this pane's terminal alone.
  reload(cx) {
    const addr = props()?.terminal;
    const p = this.me();
    if (!addr || this.busy || appWindow()?.visible === false) return;
    if (!p?.program?.agent) { if (this.chat) { this.chat = null; cx.notify(); } return; }
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", ["-I", `${appHome()}/mods/agent-status/collect.py`, addr, "--brief"], { timeout: 30000 });
        const d = r.code === 0 && r.stdout.trim() ? JSON.parse(r.stdout) : null;
        this.chat = d?.session ?? null;
      } catch {
        this.chat = null;
      }
      this.busy = false;
      cx.notify();
    });
  }

  // The clock opens this chat's log — every message with the time it was sent — as a tab.
  openLog() {
    const addr = props()?.terminal;
    if (!addr) return;
    run("tab.new", { name: "Chat log", mod: "chat-log", props: { terminal: addr }, focus: true });
  }

  // The bar reads left to right: clock, provider, model, context, directory. Each
  // piece is its own builder so the render can lay them out in that order.
  clockEl(t) {
    const s = this.chat;
    if (!s?.last_reply) return null;
    return div().id(`chat-clock-${props()?.pane}`)
      .flex_none().px(4).rounded(4).cursor_pointer().text_size(11).text_color(t.dim)
      .hover((st) => st.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.openLog(); })
      .child(clock(s.last_reply))
      .tooltip(`Last reply ${clock(s.last_reply, true)} (${since(s.last_reply)}) · last prompt ${clock(s.last_prompt, true)} — click for the chat log`);
  }

  modelEl(t) {
    const s = this.chat;
    if (!s?.model_name) return null;
    return div().flex_none().text_size(11).font_semibold().text_color(t.muted)
      .child(`${s.model_name}${s.effort ? ` · ${s.effort}` : ""}`);
  }

  contextEl(t) {
    const s = this.chat;
    if (!s?.model_name) return null;
    const ctx = s.ctx_total ?? 0, pct = Math.max(0, Math.min(100, (ctx / CONTEXT_FULL) * 100));
    const color = pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.accent;
    return h_flex().flex_none().gap(7).items_center().text_size(11)
      .child(div().w(56).h(3).flex_none().rounded(2).bg(t.raised)
        .child(div().w(`${pct}%`).h(3).rounded(2).bg(color).transition("width", 400)))
      .child(div().flex_none().text_color(pct >= 90 ? t.blocked : t.dim)
        .child(`${k(ctx)} / ${k(CONTEXT_FULL)}`))
      .tooltip(`${ctx} tokens in context · the bar fills at ${k(CONTEXT_FULL)}, where compacting is worth a thought`);
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/pane-chat/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      // Which pane has the keyboard: the frame's accent ring says it, and this bar
      // agrees quietly — raised and lit on the focused pane, sunk into the terminal
      // background on the others. No accent bar of its own; beside the ring it read as
      // a thick double edge next to the clock.
      .bg(p.focused ? t.chrome : t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom, el => el.border_b(1))
      .border_color(t.border)
      .text_size(11)

      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      // clock · provider · model · context · directory
      .when(Boolean(this.clockEl(t)), el => el.child(this.clockEl(t)))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).text_color(p.focused ? t.foreground : t.dim).child(name))
      .when(Boolean(this.modelEl(t)), el => el.child(this.modelEl(t)))
      .when(Boolean(this.contextEl(t)), el => el.child(this.contextEl(t)))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
