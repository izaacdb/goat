// Agent status: what the focused agent is running on. Model and effort, how full its
// context is, how much of the account's 5-hour and weekly limits are gone, and whether
// every MCP server is up. Everything is read by mods/agent-status/collect.py; this file
// only draws it. Click the MCP summary to re-check the servers now, a server that is down
// to type its fix into the focused pane, the header to fold the section away (see collapse.js).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { focused, agents, exec, hc, notify, theme, appHome, window as appWindow, checking, nextCommand } from "herdr";
import { canFold, folded, foldToggle, HEADERS } from "./collapse.js";

const EVERY_MS = 6000;       // how often the panel refreshes while it is shown
const LABEL_W = 58;
const BLOCK = "agent-status";

// "02:20" today, "Sun 08:00" later in the week.
function resetsAt(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? hhmm : `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${hhmm}`;
}

const held = (ms) => {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
};

const ago = (ms) => {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
};

// Claude Code's own command. Its usage is
// `/mcp [reconnect (<server>|all)|enable|disable [<server>|all]]`; there is no auth
// subcommand, so a server that wants authenticating still needs plain `/mcp`.
const RECONNECT = "/mcp reconnect all";

export default class AgentStatus extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.addr = null;
    this.busy = false;
    this.sending = false;
    if (checking()) return;          // `herdr-app check` loads the mod for real: no polling there
    this.refresh(cx);
    // "agent-status.fold" from keys.json, the palette or `herdr-app do`.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "fold") foldToggle(BLOCK, cx);
        cx.notify();
      }
    });
    cx.timer.every(EVERY_MS, (cx) => {
      if (appWindow()?.visible === false || folded(BLOCK)) return;
      this.refresh(cx);
    });
  }

  // The agent the panel follows: whatever has focus, else the one working, else the first.
  target() {
    const f = focused();
    if (f?.agent) return f.agent;
    const list = agents();
    return (list.find((a) => a.status === "working") ?? list[0])?.address ?? null;
  }

  refresh(cx, opts = {}) {
    const { forceMcp = false, awake = null } = typeof opts === "boolean" ? { forceMcp: opts } : opts;
    const addr = this.target();          // only to read MCP in that agent's folder
    if (this.busy && !forceMcp && awake === null) return;
    this.busy = true;
    const args = ["-I", `${appHome()}/mods/agent-status/collect.py`, addr ?? ""];
    if (forceMcp) args.push("--force-mcp");
    if (awake !== null) args.push("--awake", awake ? "on" : "off");
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", args, { timeout: 70000 });
        if (r.code === 0 && r.stdout.trim()) { this.data = JSON.parse(r.stdout); this.error = null; }
        else this.error = (r.stderr || r.stdout || `collect.py exited ${r.code}`).trim().split("\n").pop();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.addr = addr;
      this.busy = false;
      cx.notify();
    });
  }

  // Sends /mcp reconnect all to the focused agent. `hc send` pastes and presses Enter,
  // and waits out an unfinished draft, so it never garbles something being typed.
  reconnectAll(cx) {
    const term = focused()?.agent ?? null;
    if (!term) {
      notify({ title: "No agent in this pane", body: "Focus a Claude Code pane to reconnect its servers.", level: "warning", timeout: 4000 });
      return;
    }
    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["send", term, RECONNECT]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `hc exited ${r.code}`).trim());
      } catch (e) {
        notify({ title: `Couldn't send ${RECONNECT}`, body: String(e?.message ?? e), level: "error" });
      }
      this.sending = false;
      cx.notify();
    });
  }

  row(t, label, body) {
    return h_flex().w_full().gap(8).items_start()
      .child(div().w(LABEL_W).flex_none().text_size(11.5).text_color(t.dim).child(label))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_size(12.5).children(body));
  }

  // A filled bar: amber past 70% of what it measures, red past 90%.
  meter(t, pct, color) {
    return div().flex_1().min_w(0).h(5).rounded(3).bg(t.raised)
      .child(div().w(`${Math.max(0, Math.min(100, pct))}%`).h(5).rounded(3).bg(color).transition("width", 400));
  }

  // A limit: the percentage, a bar, and when it resets. The numbers are Claude Code's
  // cached ones, so the tooltip says how old they are.
  limit(t, label, v, age) {
    const pct = Math.max(0, Math.min(100, v?.pct ?? 0));
    const color = pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.accent;
    return this.row(t, label, [
      div().w(34).flex_none().font_semibold().text_color(pct >= 90 ? t.blocked : t.foreground).child(`${pct}%`),
      this.meter(t, pct, color),
      div().flex_none().text_size(11).text_color(t.dim).child(v?.resets_at ? `↺ ${resetsAt(v.resets_at)}` : ""),
    ]).tooltip(age ? `Claude Code's cached usage, read ${age}` : "Claude Code's cached usage");
  }

  render(cx) {
    const t = theme();
    const shut = canFold() && folded(BLOCK);
    const d = this.data, m = d?.mcp, lim = d?.limits;
    const bad = m ? m.servers.filter((x) => x.state !== "ok") : [];
    const mcpColor = !m ? t.dim : m.failed ? t.blocked : m.auth ? t.working : t.done;

    const head = h_flex().id("agent-status-head").h(HEADERS[BLOCK]).flex_none().px(12).gap(8).items_center()
      .when(!shut, (el) => el.border_b(1).border_color(t.border))
      .when(canFold(), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => foldToggle(BLOCK, cx)))
      .when(canFold(), (el) => el.child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim)))
      .child(div().font_semibold().text_size(12.5).child("Status"))
      .child(div().flex_1());

    const shell = v_flex().id("agent-status").size_full().min_h(0).overflow_hidden()
      .bg(t.chrome).text_color(t.foreground).child(head);
    if (shut) return shell;

    const body = v_flex().id("status-body").flex_1().min_h(0).overflow_y_scrollbar().mode("always").px(12).py(8).gap(6);

    if (this.error) {
      body.child(div().text_size(11.5).text_color(t.blocked).child(this.error));
    } else if (!d) {
      body.child(div().text_size(12).text_color(t.dim).child("Reading…"));
    } else {
      // Model and context are per chat: they live in each pane's bar, not here.
      const read = lim?.fetched_ms ? ago(lim.fetched_ms) : null;
      if (lim?.five_hour) body.child(this.limit(t, "5-hour", lim.five_hour, read));
      if (lim?.seven_day) body.child(this.limit(t, "Week", lim.seven_day, read));
      if (lim?.seven_day_opus) body.child(this.limit(t, "Opus wk", lim.seven_day_opus, read));

      // The same switch as KeepingYouAwake's menu bar cup, so the two always agree.
      const aw = d.awake, on = Boolean(aw?.on), ready = Boolean(aw?.installed);
      const pill = h_flex().id("agent-status-awake").h(16).px(6).gap(5).flex_none().items_center().rounded(4)
        .text_size(11).font_semibold()
        .bg(on ? t.accent : t.raised).text_color(on ? t.background : ready ? t.muted : t.dim)
        .when(ready, (el) => el.cursor_pointer()
          .hover((s) => s.bg(on ? t.accent : t.hover).text_color(on ? t.background : t.foreground))
          .on_click((_e, cx) => this.refresh(cx, { awake: !on })))
        .child(div().w(6).h(6).rounded(3).flex_none().bg(on ? t.background : t.dim))
        .child(on ? "On" : "Off");
      body.child(this.row(t, "Awake", [
        pill,
        div().min_w(0).truncate().text_size(11).text_color(t.dim).child(
          !aw ? "…"
            : !ready ? "KeepingYouAwake not installed"
              : on ? `holding off sleep${aw.since ? ` · ${held(aw.since)}` : ""}`
                : aw.running ? "sleeps normally" : "app not running · click starts it"),
      ]).tooltip(ready
        ? "KeepingYouAwake's switch: the menu bar cup and this toggle are the same thing. No idle or system sleep while it is on; the display can still switch off and a closed lid still sleeps."
        : "KeepingYouAwake is not in /Applications"));

      // The MCP read-out: the summary line re-checks on click, the server lines are
      // just text, and the button sends Claude Code the reconnect.
      const agentHere = Boolean(focused()?.agent);

      const reconnect = h_flex().id("agent-status-reconnect").h(18).px(7).flex_none().items_center()
        .rounded(9).text_size(10.5).font_semibold().bg(t.raised)
        .text_color(agentHere && !this.sending ? t.muted : t.dim)
        .when(agentHere && !this.sending, (el) => el.cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.reconnectAll(cx); }))
        .child(this.sending ? "Sending\u2026" : "Reconnect all")
        .tooltip(agentHere
          ? `Sends ${RECONNECT} to the focused agent and presses Enter (it waits if you are part-way through typing). A server that needs authenticating wants plain /mcp and its Authenticate button.`
          : "Focus an agent pane to reconnect its servers");

      const summary = h_flex().id("agent-status-mcp").w_full().gap(6).items_center().text_size(12.5)
        .rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.refresh(cx, { forceMcp: true }))
        .child(div().w(7).h(7).flex_none().rounded(4).bg(mcpColor))
        .child(div().min_w(0).truncate().child(m
          ? `${m.ok} up${m.failed ? ` · ${m.failed} failed` : ""}${m.auth ? ` · ${m.auth} need auth` : ""}`
          : "…"))
        .child(div().flex_1())
        // The age sits here while everything is up; when something is down the button
        // takes the slot, which is the only time it is any use.
        .child(bad.length
          ? reconnect
          : div().flex_none().text_size(11).text_color(t.dim).child(m ? ago(m.checked * 1000) : ""))
        .tooltip(`Click to re-check every server now${m ? ` · last checked ${ago(m.checked * 1000)}` : ""}`);

      // Server lines are a read-out, nothing to click.
      const line = (x) => h_flex().w_full().gap(6).items_center().text_size(11).px(3)
        .child(div().min_w(0).flex_none().max_w(150).truncate()
          .text_color(x.state === "failed" ? t.blocked : t.working).child(x.name))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(x.note));

      body.child(h_flex().w_full().gap(8).items_start()
        .child(div().w(LABEL_W).flex_none().text_size(11.5).text_color(t.dim).child("MCP"))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(summary)
          .children(bad.map(line))
          .when(Boolean(m?.error), (el) => el.child(div().text_size(11).text_color(t.blocked).child(m.error)))));
    }

    return shell.child(body);
  }
}
