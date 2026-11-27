// A chat's log: every message with the exact time it was sent. The times and the text
// come from the transcript Claude Code already writes
// (~/.claude/projects/<slug>/<session>.jsonl, read by mods/agent-status/collect.py
// --log), so showing them adds nothing to the conversation and costs no tokens.
//
// Opened as a tab by the chat bar's clock (mods/pane-chat) with props { terminal }.
// Without props it follows the focused agent.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, focused, agents, panes, exec, theme, appHome, run, window as appWindow, checking } from "herdr";

const EVERY_MS = 10000;

const pad = (n) => String(n).padStart(2, "0");

function parts(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return {
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
    day: d.toDateString(),
    full: d.toLocaleString(),
  };
}

const dayLabel = (day) => {
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  return day === today ? "Today" : day === yesterday ? "Yesterday" : day;
};

export default class ChatLog extends View {
  init(p, cx) {
    this.addr = (p ?? props())?.terminal ?? null;
    this.rows = [];
    this.session = null;
    this.error = null;
    this.busy = false;
    this.at = 0;
    if (checking()) return;
    this.namePane();
    this.load(cx);
    cx.timer.every(EVERY_MS, (cx) => {
      if (appWindow()?.visible === false) return;
      this.load(cx);
    });
  }

  // Otherwise the pane header reads "chat-log", the mod's folder name.
  namePane() {
    const pane = focused()?.pane;
    if (!pane || panes().find((p) => p.pane === pane)?.mod !== "chat-log") return;
    run("pane.rename", { pane, name: "Chat log" });
  }

  target() {
    if (this.addr) return this.addr;
    const f = focused();
    if (f?.agent) return f.agent;
    return (agents().find((a) => a.status === "working") ?? agents()[0])?.address ?? null;
  }

  load(cx) {
    const addr = this.target();
    if (!addr || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", ["-I", `${appHome()}/mods/agent-status/collect.py`, addr, "--log"], { timeout: 60000 });
        if (r.code === 0 && r.stdout.trim()) {
          const d = JSON.parse(r.stdout);
          this.rows = d.log ?? [];
          this.session = d.session ?? null;
          this.error = this.rows.length ? null : "No messages in this chat yet";
        } else {
          this.error = (r.stderr || `collect.py exited ${r.code}`).trim().split("\n").pop();
        }
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.busy = false;
      this.at = Date.now();
      cx.notify();
    });
  }

  row(r, t, showDay) {
    const p = parts(r.ts);
    const me = r.role === "user";
    const who = me ? "you" : (r.model ?? "Claude");
    const line = v_flex().w_full().gap(3);
    if (showDay && p) {
      line.child(h_flex().w_full().gap(8).items_center().pt(6)
        .child(div().flex_none().text_size(10.5).font_semibold().text_color(t.dim).child(dayLabel(p.day)))
        .child(div().flex_1().h(1).bg(t.border)));
    }
    return line.child(h_flex().w_full().gap(10).items_start().px(2).py(3).rounded(6)
      .hover((s) => s.bg(t.hover))
      .child(div().w(58).flex_none().text_size(11).text_color(t.dim)
        .tooltip(p?.full ?? "").child(p?.time ?? "--:--:--"))
      .child(div().w(56).flex_none().text_size(11).font_semibold()
        .text_color(me ? t.accent : t.working).truncate().child(who))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).text_color(me ? t.foreground : t.muted).child(r.text))
        .when(Boolean(r.effort || r.chars > 240), (el) => el.child(h_flex().gap(6).text_size(10.5).text_color(t.dim)
          .when(Boolean(r.effort), (e) => e.child(div().child(`${r.effort} effort`)))
          .when(r.chars > 240, (e) => e.child(div().child(`${r.chars} chars`)))))));
  }

  render(cx) {
    const t = theme();
    const rows = this.rows;
    let lastDay = null;
    return v_flex().id("chat-log").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .child(h_flex().h(34).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/tabs-asks/asks.svg").size(13).flex_none().text_color(t.muted))
        .child(div().font_semibold().text_size(12.5).flex_none().child("Chat log"))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim)
          .child(this.session?.title ?? this.target() ?? ""))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`${rows.length} messages`))
        .child(div().id("chat-log-reload").px(6).h(20).flex().items_center().rounded(5).flex_none()
          .text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.load(cx)).child("Reload"))
        .child(div().id("chat-log-close").w(20).h(20).flex().items_center().justify_center().rounded(5).flex_none()
          .text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("tab.close")).child(svg("mods/asks/x.svg").size(11))))
      .child(v_flex().id("chat-log-list").flex_1().min_h(0).overflow_y_scrollbar().px(12).py(6).gap(1)
        .when(Boolean(this.error), (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error)))
        .children(rows.map((r) => {
          const p = parts(r.ts);
          const showDay = Boolean(p && p.day !== lastDay);
          if (p) lastDay = p.day;
          return this.row(r, t, showDay);
        })));
  }
}
