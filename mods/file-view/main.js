// One file, read only: a modal over the tab (like a terminal peek) or, when something
// opens it as a tab, a tab. The Directory section opens the file, the Diff section opens
// its changes. Props: { path, on, root?, mode?: "file" | "diff", overlay? }.
// Text only: this previews, it does not edit.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { props, run, theme, readTextFile, settings, checking, focused, panes, exec, closeOverlay } from "herdr";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const MAX = 400000;
const LINES = 3000;
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

export default class FileView extends View {
  init(p, cx) {
    const given = p ?? props() ?? {};
    this.path = given.path ?? "";
    this.on = given.on ?? null;
    this.root = given.root ?? null;
    this.mode = given.mode === "diff" ? "diff" : "file";
    this.overlay = given.overlay ?? null;
    this.code = null;
    this.rows = null;                 // diff mode: [{ text, kind }]
    this.error = null;
    if (checking()) return;
    this.load(cx);
    if (!this.overlay) this.namePane();
  }

  // As a tab, the pane header otherwise shows the mod's name; `tab.new ... focus: true`
  // means the new pane has the keyboard, so rename that one, and only if it is this mod.
  namePane() {
    const pane = focused()?.pane;
    if (!pane || !this.path) return;
    if (panes().find((p) => p.pane === pane)?.mod !== "file-view") return;
    run("pane.rename", { pane, name: this.path.split(/[\\/]/).pop() });
  }

  async close() { this.code?.release(); this.code = null; }

  // The same file as a tab, so it can sit next to the terminal. Closes the modal behind it.
  keepAsTab() {
    run("tab.new", {
      name: this.path.split(/[\\/]/).pop(),
      mod: "file-view",
      props: { path: this.path, on: this.on, root: this.root, mode: this.mode },
      focus: true,
    });
    if (this.overlay) closeOverlay(this.overlay);
  }

  dismiss() {
    if (this.overlay) closeOverlay(this.overlay);
    else run("tab.close");
  }

  load(cx) {
    return this.mode === "diff" ? this.loadDiff(cx) : this.loadFile(cx);
  }

  loadFile(cx) {
    const path = this.path;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(path, { on: this.on });
        if (this.path !== path) return;
        if (text === null) this.error = "This file is no longer available";
        else if (text.includes("\0")) this.error = "Binary file · no text preview";
        else {
          const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
          this.code?.release();
          this.error = null;
          this.code = EditorState.new({
            language: LANG[ext] ?? ext, readonly: true,
            value: text.length > MAX ? `${text.slice(0, MAX)}\n… (file truncated)` : text,
            syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 },
          });
        }
      } catch {
        this.error = "Cannot read this file (binary, too large, or unreadable)";
      } finally {
        cx.notify();
      }
    });
  }

  // `git diff HEAD -- <path>`, or the whole file as additions when git has nothing
  // (a new file, or no commit yet).
  loadDiff(cx) {
    const path = this.path, root = this.root, rel = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
    cx.spawn(async (cx) => {
      try {
        let out = "";
        for (const args of [["diff", "HEAD"], ["diff"]]) {
          const r = await exec("git", [...READ, ...args, "--no-ext-diff", "--no-textconv", "--no-color", "--", rel], { cwd: root ?? undefined, on: this.on });
          if (r.code === 0 && r.stdout.trim()) { out = r.stdout; break; }
        }
        if (this.path !== path) return;
        let lines;
        if (out) {
          const all = out.replace(/\n$/, "").split("\n");
          const first = all.findIndex((l) => l.startsWith("@@"));
          lines = first < 0 ? ["Binary file changed · no text diff"] : all.slice(first);
        } else {
          const text = await readTextFile(path, { on: this.on });
          if (text === null) lines = ["This file is no longer available"];
          else if (text.includes("\0")) lines = ["Binary file · no text diff"];
          else lines = text.replace(/\n$/, "").split("\n").map((l) => `+${l}`);
        }
        this.error = null;
        this.rows = lines.slice(0, LINES).map((text) => ({
          text: text.length > 2000 ? `${text.slice(0, 2000)}… (line truncated)` : text,
          kind: text.startsWith("@@") ? "hunk" : text.startsWith("+") ? "add" : text.startsWith("-") ? "del" : "same",
        }));
        if (lines.length > LINES) this.rows.push({ text: `… ${lines.length - LINES} more lines`, kind: "hunk" });
      } catch (e) {
        this.error = `Cannot read this diff: ${String(e?.message ?? e)}`;
      } finally {
        cx.notify();
      }
    });
  }

  button(id, label, fn) {
    const t = theme();
    return div().id(id).px(6).h(20).flex().items_center().rounded(5).flex_none()
      .text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => fn(cx)).child(label);
  }

  body(t, font) {
    if (this.error) return div().p(12).text_size(12.5).text_color(t.blocked).child(this.error);
    if (this.mode === "diff") {
      if (!this.rows) return div().p(12).text_size(12.5).text_color(t.dim).child("Loading diff…");
      // The same look as the Diff panel: tinted rows rather than coloured text.
      const tint = { add: t.ansi2 + "18", del: t.ansi1 + "18" };
      return v_flex().id("file-view-diff").flex_1().min_h(0).overflow_scrollbar()
        .children(this.rows.map((r) => div().px(12).w_full().flex_none().whitespace_nowrap()
          .font_family(font.font_family).text_size(font.font_size)
          .when(r.kind === "hunk", (el) => el.bg(t.raised).text_color(t.dim))
          .when(r.kind !== "hunk", (el) => el.text_color(t.foreground))
          .when(Boolean(tint[r.kind]), (el) => el.bg(tint[r.kind]))
          .child(r.text || " ")));
    }
    if (!this.code) return div().p(12).text_size(12.5).text_color(t.dim).child("Loading file…");
    return Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0);
  }

  render(cx) {
    const t = theme();
    const font = settings();
    const name = this.path.split(/[\\/]/).pop();
    const folder = this.path.slice(0, Math.max(0, this.path.length - name.length - 1));
    return v_flex().id("file-view").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .child(h_flex().h(34).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg(this.mode === "diff" ? "mods/workspace-chrome/branch.svg" : "mods/files/file.svg").size(13).flex_none().text_color(t.muted))
        .child(div().font_semibold().text_size(12.5).flex_none().child(name))
        .when(this.mode === "diff", (el) => el.child(div().flex_none().px(5).py(1).rounded(4)
          .border_1().border_color(t.border).text_size(10).text_color(t.muted).child("Changes")))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(folder))
        .child(this.button("file-view-reload", "Reload", (cx) => this.load(cx)))
        .when(Boolean(this.overlay), (el) => el.child(this.button("file-view-keep", "Open as tab", () => this.keepAsTab())))
        .child(div().id("file-view-close").w(20).h(20).flex().items_center().justify_center().rounded(5).flex_none()
          .text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.dismiss()).child(svg("mods/asks/x.svg").size(11))))
      .child(this.body(t, font));
  }
}
