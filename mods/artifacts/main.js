// The Info panel's Artifacts section: the pages and docs published to claude.ai, newest
// first. Clicking one opens it in the browser.
//
// Nothing on this machine can list them — there is no CLI for it — so the list is a file
// an agent writes, `mods/artifacts/list.json`:
//   { "updated": "<ISO stamp>",
//     "artifacts": [{ "title": "…", "url": "https://claude.ai/artifact/…",
//                     "kind": "page" | "doc", "edited": "2026-11-25" }] }
// Ask a Claude session with the Artifact tool to refresh it ("refresh my artifacts
// list"); the folder is watched, so the panel follows the file the moment it is written.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { theme, exec, readTextFile, watchFolder, appHome, checking } from "herdr";
import { canFold, folded, foldToggle, HEADERS } from "./collapse.js";

const BLOCK = "artifacts-info";
const FILE = () => `${appHome()}/mods/artifacts/list.json`;
const DIR = () => `${appHome()}/mods/artifacts`;

// "2026-11-25" as "25 Nov", with the year only when it isn't this one. Read off the
// string rather than through toLocaleString: the mod engine ignores its options and
// hands back the whole date.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function when(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "";
  const [, year, month, day] = m;
  const thisYear = String(new Date().getFullYear());
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? ""}${year === thisYear ? "" : ` ${year.slice(2)}`}`;
}

export default class Artifacts extends View {
  init(_props, cx) {
    this.list = [];
    this.updated = null;
    this.error = null;
    if (checking()) return;
    this.reload(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(DIR()); } catch { return; }
        this.reload(cx);
      }
    });
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(FILE());
        const data = text ? JSON.parse(text) : null;
        this.list = Array.isArray(data?.artifacts) ? data.artifacts : [];
        this.updated = data?.updated ?? null;
        this.error = null;
      } catch (e) {
        this.list = [];
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  open(url) {
    if (url) exec("open", [url]).catch(() => {});
  }

  row(a, t) {
    return h_flex().id(`artifact-${a.url}`).h(24).flex_none().px(10).gap(7).items_center()
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${a.title} — ${a.url}`)
      .on_click(() => this.open(a.url))
      .child(svg(`mods/artifacts/${a.kind === "doc" ? "doc" : "page"}.svg`).size(13).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(a.title ?? a.url))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(when(a.edited)));
  }

  render(cx) {
    const t = theme();
    const shut = canFold() && folded(BLOCK);
    const head = h_flex().id("artifacts-head").h(HEADERS[BLOCK]).flex_none().px(10).gap(7).items_center()
      .when(!shut, (el) => el.border_b(1).border_color(t.border))
      .when(canFold(), (el) => el
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => foldToggle(BLOCK, cx))
        .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim)))
      .child(div().flex_none().font_semibold().text_size(12).text_color(t.foreground).child("Artifacts"))
      .child(div().flex_1())
      .when(this.list.length > 0, (el) => el.child(div().text_size(10.5).text_color(t.dim).child(String(this.list.length))))
      .child(div().id("artifacts-reload").size(20).flex_none().flex().items_center().justify_center().rounded(4)
        .text_color(t.dim).tooltip(this.updated ? `Listed ${when(this.updated)} · re-read the file` : "Re-read the file")
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.reload(cx); })
        .child(svg("mods/artifacts/refresh.svg").size(12)));

    const shell = v_flex().id("artifacts").size_full().min_h(0).overflow_hidden()
      .bg(t.chrome).text_size(12);
    if (shut) return shell.child(head);
    if (!this.list.length) {
      return shell.child(head).child(div().px(10).py(8).text_size(11.5).text_color(t.dim)
        .child(this.error ? `Couldn't read the list: ${this.error}` : "No artifacts listed yet. Ask Claude to refresh the list."));
    }
    return shell.child(head)
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("artifacts-list").absolute().inset_0().overflow_y_scroll().pt(2).pb(6)
          .children(this.list.map((a) => this.row(a, t))))
        .child(Scrollbar.vertical("artifacts-list").absolute().inset_0()));
  }
}
