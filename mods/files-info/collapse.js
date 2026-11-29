// The Info panel's sections: folding them IDE-style, and the Files section's two
// views (the file tree, or the repo's changes). The blocks live in the `panel`
// column of layouts/asks.json; folding resizes a block to its header height, and
// switching views hides one block and shows the other. Both bits of state are
// shared, so every section agrees and it survives a reload.
//
// The same file lives in each section's mod folder (mods import only their own
// folder). Keep the copies identical.
import { shared, setShared, run, panes, layout } from "herdr";

export const KEY = "info.folded";
// The file/diff modal (mods/file-view) that the two views open, over the tab.
export const VIEW_W = 1040;
export const VIEW_H = 720;

export const VIEW_KEY = "info.view";                 // "files" | "diff"

// Each block's header height (what it folds to) and the size it opens back to.
export const HEADERS = { "asks": 30, "files-info": 30, "changes-info": 30, "agent-status": 30, "artifacts-info": 30 };
export const OPEN = {
  "asks": { weight: 1 }, "files-info": { weight: 1 },
  "changes-info": { weight: 1 }, "agent-status": { px: 186 },
  "artifacts-info": { weight: 1 },
};
// Files and Diff are two blocks but one section, so folding follows whichever shows.
export const SECTION = {
  "asks": "asks", "files-info": "files",
  "changes-info": "files", "agent-status": "agent-status",
  "artifacts-info": "artifacts",
};

export const view = () => (shared(VIEW_KEY) === "diff" ? "diff" : "files");
export const blockFor = (v) => (v === "diff" ? "changes-info" : "files-info");
// Diff only makes sense where there is a repo: the focused pane's folder has a branch.
export const inRepo = () => Boolean(panes().find((p) => p.focused)?.branch);

// Where the layout has a tool-window stripe (mods/rail), its buttons open and close
// each section and the headers don't fold: two ways to shut the same thing, one of
// them a chevron the other layout needs. Goat, with no stripe, keeps folding.
function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
export const canFold = () => !findNode(layout(), "rail");

export const folded = (block) => Boolean((shared(KEY) ?? {})[SECTION[block] ?? block]);

export function foldToggle(block, cx) {
  const section = SECTION[block] ?? block;
  const state = { ...(shared(KEY) ?? {}) };
  const shut = !state[section];
  state[section] = shut;
  setShared(KEY, state);
  run("layout.resize", shut ? { id: block, px: HEADERS[block] } : { id: block, ...OPEN[block] });
  cx?.notify();
}

export function setView(next, cx) {
  const from = blockFor(view()), to = blockFor(next);
  if (from === to) return;
  setShared(VIEW_KEY, next);
  run("layout.hide", { id: from });
  run("layout.show", { id: to });
  run("layout.resize", folded(to) ? { id: to, px: HEADERS[to] } : { id: to, ...OPEN[to] });
  cx?.notify();
}
