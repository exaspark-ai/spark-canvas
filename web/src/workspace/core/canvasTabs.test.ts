import test from "node:test";
import assert from "node:assert/strict";
import type { WorkspaceInfo } from "../../lib/projectTypes";
import {
  EMPTY_CANVAS_TABS,
  activateCanvasTab,
  canvasNavigation,
  canvasTabLabels,
  closeCanvasTab,
  findCanvasTab,
  moveCanvasTab,
  openCanvasTab,
  persistCanvasTabs,
  readSavedCanvasTabs,
  replaceCanvasTab,
  type CanvasTabs,
} from "./canvasTabs";

const canvas = (id: string, extra: Partial<WorkspaceInfo> = {}): WorkspaceInfo => ({
  id, name: `folder-${id}`, root: `/work/${id}`, canvasDirectory: "design", canvasRoot: `/work/${id}/design`, ...extra,
});
const ids = (state: { tabs: WorkspaceInfo[] }) => state.tabs.map((tab) => tab.id);

test("opening adds a tab at the end and shows it; opening an open canvas shows its tab", () => {
  let state = openCanvasTab(EMPTY_CANVAS_TABS, canvas("a"));
  state = openCanvasTab(state, canvas("b"));
  state = openCanvasTab(state, canvas("c"));
  assert.deepEqual(ids(state), ["a", "b", "c"]);
  assert.equal(state.active, "c");
  // The same folder and canvas directory is the same tab even if the server gave it a fresh record.
  const refreshed = canvas("a", { canvasTitle: "Renamed" });
  state = openCanvasTab(state, refreshed);
  assert.deepEqual(ids(state), ["a", "b", "c"]);
  assert.equal(state.active, "a");
  assert.equal(state.tabs[0]!.canvasTitle, "Renamed");
  assert.equal(findCanvasTab(state, { root: "/work/b", canvasDirectory: "design" })?.id, "b");
  assert.equal(findCanvasTab(state, { root: "/work/b", canvasDirectory: "design/other" }), undefined);
});

test("replacing navigates the tab in place, but never gives one canvas two tabs", () => {
  let state: CanvasTabs = { tabs: [canvas("a"), canvas("b"), canvas("c")], active: "b" };
  state = replaceCanvasTab(state, "b", canvas("d"));
  assert.deepEqual(ids(state), ["a", "d", "c"]);
  assert.equal(state.active, "d");
  // "c" is open already: show that tab and keep "d" where it is.
  state = replaceCanvasTab(state, "d", canvas("c"));
  assert.deepEqual(ids(state), ["a", "d", "c"]);
  assert.equal(state.active, "c");
  // A tab that closed meanwhile opens the canvas in a new tab instead.
  assert.deepEqual(ids(replaceCanvasTab(state, "gone", canvas("e"))), ["a", "d", "c", "e"]);
});

/** Opens canvases as the window does: each open starts a navigation, and its tab opens only while that is the latest. */
function openingWindow() {
  const navigation = canvasNavigation();
  let state: CanvasTabs = EMPTY_CANVAS_TABS;
  const loading = new Map<string, (error?: Error) => void>();
  async function open(id: string) {
    const latest = navigation.start();
    await new Promise<void>((resolve, reject) => loading.set(id, (error) => {
      loading.delete(id);
      if (error) reject(error);
      else resolve();
    }));
    if (latest()) state = openCanvasTab(state, canvas(id));
  }
  return {
    navigation,
    open,
    /** The canvases loading now. */
    loading: () => [...loading.keys()],
    load: (id: string) => loading.get(id)!(),
    fail: (id: string) => loading.get(id)!(new Error(`${id} is missing`)),
    state: () => state,
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a newer navigation leaves an open still loading stale, so the user's last choice is what opens", async () => {
  const app = openingWindow();
  // A second tile chosen while the first loads.
  const first = app.open("a");
  const second = app.open("b");
  app.load("a");
  app.load("b");
  await Promise.all([first, second]);
  assert.deepEqual(ids(app.state()), ["b"]);
  // A tab chosen, or the project list, while a canvas loads.
  const third = app.open("c");
  app.navigation.start();
  app.load("c");
  await third;
  assert.deepEqual(ids(app.state()), ["b"]);
  // The same holds for a canvas opened with the app.
  const handed = app.navigation.queue(() => app.open("d"));
  await settle();
  app.navigation.start();
  app.load("d");
  await handed;
  assert.deepEqual(ids(app.state()), ["b"]);
});

test("canvases opened with the app take turns, so each gets its tab, also after one that fails", async () => {
  const app = openingWindow();
  const results = ["a", "b", "c"].map((id) =>
    app.navigation.queue(() => app.open(id)).then(() => "opened", (error: Error) => error.message));
  await settle();
  assert.deepEqual(app.loading(), ["a"]);
  app.load("a");
  await settle();
  assert.deepEqual(app.loading(), ["b"]);
  app.fail("b");
  await settle();
  assert.deepEqual(app.loading(), ["c"]);
  app.load("c");
  assert.deepEqual(await Promise.all(results), ["opened", "b is missing", "opened"]);
  assert.deepEqual(ids(app.state()), ["a", "c"]);
  assert.equal(app.state().active, "c");
});

test("closing the shown tab shows its right neighbour, then its left one", () => {
  const start: CanvasTabs = { tabs: [canvas("a"), canvas("b"), canvas("c")], active: "b" };
  let state = closeCanvasTab(start, "b");
  assert.deepEqual([ids(state), state.active], [["a", "c"], "c"]);
  state = closeCanvasTab(state, "c");
  assert.deepEqual([ids(state), state.active], [["a"], "a"]);
  state = closeCanvasTab(state, "a");
  assert.deepEqual([ids(state), state.active], [[], undefined]);
  // Closing a background tab keeps the shown one; unknown ids change nothing.
  assert.equal(closeCanvasTab(start, "a").active, "b");
  assert.equal(closeCanvasTab(start, "zz"), start);
  assert.equal(activateCanvasTab(start, "c").active, "c");
  assert.equal(activateCanvasTab(start, "zz"), start);
});

test("dragging moves a tab to the dropped position and keeps the shown one", () => {
  const start = { tabs: [canvas("a"), canvas("b"), canvas("c"), canvas("d")], active: "b" };
  assert.deepEqual(ids(moveCanvasTab(start, "a", 2)), ["b", "c", "a", "d"]);
  assert.deepEqual(ids(moveCanvasTab(start, "d", 0)), ["d", "a", "b", "c"]);
  assert.deepEqual(ids(moveCanvasTab(start, "c", 99)), ["a", "b", "d", "c"]);
  assert.equal(moveCanvasTab(start, "b", 1), start);
  assert.equal(moveCanvasTab(start, "a", 2).active, "b");
});

test("tabs are named after the canvas, and a shared name gets its folder or worktree branch", () => {
  const labels = canvasTabLabels([
    canvas("a", { canvasTitle: "Landing" }),
    canvas("b", { canvasTitle: "Landing", repository: { commonDirectory: "/r/.git", root: "/r", name: "web", checkoutRoot: "/r", worktree: false, detached: false } }),
    canvas("c", { canvasTitle: "Landing", repository: { commonDirectory: "/r/.git", root: "/w", name: "web", checkoutRoot: "/w", worktree: true, branch: "feature/tabs", detached: false } }),
    canvas("d", { repository: { commonDirectory: "/s/.git", root: "/s", name: "site", checkoutRoot: "/s", worktree: false, detached: false } }),
    canvas("e", { name: "" }),
  ], "Canvas");
  assert.deepEqual(labels, ["Landing · folder-a", "Landing · web", "Landing · feature/tabs", "site", "Canvas"]);
});

test("a reload reopens the same tabs, and an older single remembered canvas becomes one tab", () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  assert.equal(readSavedCanvasTabs(storage), undefined);
  values.set("spark:active-project", JSON.stringify(canvas("old")));
  assert.deepEqual(readSavedCanvasTabs(storage), { tabs: [canvas("old")], active: "old", home: false });
  persistCanvasTabs(storage, { tabs: [canvas("a"), canvas("b")], active: "b" }, true);
  assert.equal(values.has("spark:active-project"), false);
  assert.deepEqual(readSavedCanvasTabs(storage), { tabs: [canvas("a"), canvas("b")], active: "b", home: true });
  // Malformed records are skipped; a stale active id falls back to the first tab.
  values.set("spark:open-tabs", JSON.stringify({ tabs: [{ id: "x" }, canvas("c")], active: "x" }));
  assert.deepEqual(readSavedCanvasTabs(storage), { tabs: [canvas("c")], active: "c", home: false });
  values.set("spark:open-tabs", "{not json");
  assert.equal(readSavedCanvasTabs(storage), undefined);
  persistCanvasTabs(storage, EMPTY_CANVAS_TABS, false);
  assert.equal(values.has("spark:open-tabs"), false);
});
