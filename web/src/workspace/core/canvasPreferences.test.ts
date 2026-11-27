import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CANVAS_PREFERENCES, normalizeCanvasPreferences, readCanvasPreferences, persistCanvasPreferences, canvasWheelCamera } from "./canvasPreferences";

test("stored preferences survive reload and an existing theme is retained", () => {
  const values = new Map([["spark:canvas-theme", "dark"]]);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const previous = readCanvasPreferences(storage);
  assert.equal(previous.theme, "dark");
  const next = { ...previous, showMinimap: true, showGrid: true, snapToObjects: false, zoomSpeed: "slow" as const };
  assert.equal(persistCanvasPreferences(next, storage), true);
  assert.deepEqual(readCanvasPreferences(storage), next);
});

test("Spark preferences migrate legacy choices and retain explicit canonical defaults", () => {
  const legacy = JSON.stringify({ theme: "dark", showGrid: true, zoomSpeed: "slow" });
  const values = new Map([["vv:canvas-preferences", legacy]]);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  assert.equal(readCanvasPreferences(storage).showGrid, true);
  assert.equal(values.get("spark:canvas-preferences"), legacy);
  assert.equal(values.get("vv:canvas-preferences"), legacy);
  values.set("spark:canvas-preferences", "{}");
  assert.deepEqual(readCanvasPreferences(storage), DEFAULT_CANVAS_PREFERENCES);
  values.delete("spark:canvas-preferences"); values.delete("vv:canvas-preferences");
  values.set("vv:canvas-theme", "dark");
  assert.equal(readCanvasPreferences(storage).theme, "dark");
  assert.equal(values.get("spark:canvas-theme"), "dark");
});

test("existing preferences preserve page appearance until an override is chosen", () => {
  const values = new Map([["spark:canvas-preferences", JSON.stringify({ theme: "dark", showGrid: true })]]);
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const previous = readCanvasPreferences(storage);
  assert.equal(previous.pageTheme, "original");
  assert.equal(previous.theme, "dark");
  assert.equal(previous.showGrid, true);

  for (const pageTheme of ["light", "dark", "original"] as const) {
    const next = { ...previous, pageTheme };
    assert.equal(persistCanvasPreferences(next, storage), true);
    assert.deepEqual(readCanvasPreferences(storage), next);
  }
});

test("page appearance and canvas theme normalize independently", () => {
  assert.deepEqual(normalizeCanvasPreferences({ theme: "light", pageTheme: "dark" }), {
    ...DEFAULT_CANVAS_PREFERENCES, theme: "light", pageTheme: "dark",
  });
  for (const pageTheme of ["system", "unknown", null, true, 1, {}]) {
    assert.deepEqual(normalizeCanvasPreferences({ theme: "dark", pageTheme }), {
      ...DEFAULT_CANVAS_PREFERENCES, theme: "dark",
    });
  }
  assert.deepEqual(normalizeCanvasPreferences({ theme: "unknown", pageTheme: "light" }), {
    ...DEFAULT_CANVAS_PREFERENCES, pageTheme: "light",
  });
});

test("corrupt and unavailable storage cannot prevent the canvas from opening", () => {
  assert.deepEqual(readCanvasPreferences({ getItem: () => "invalid json", setItem() {} }), DEFAULT_CANVAS_PREFERENCES);
  const blocked = { getItem(): string { throw new Error("disabled"); }, setItem() { throw new Error("disabled"); } };
  assert.deepEqual(readCanvasPreferences(blocked), DEFAULT_CANVAS_PREFERENCES);
  assert.equal(persistCanvasPreferences({ ...DEFAULT_CANVAS_PREFERENCES }, blocked), false);
  assert.deepEqual(normalizeCanvasPreferences({ showMinimap: true, showGrid: "false", theme: "unknown", zoomSpeed: 999, extra: "ignored" }), { ...DEFAULT_CANVAS_PREFERENCES, showMinimap: true });
});

test("wheel panning respects mouse delta units and Shift moves horizontally", () => {
  const camera = { x: 30, y: 40, scale: 1 };
  const input = { deltaX: 2, deltaY: 3, deltaMode: 1, ctrlKey: false, metaKey: false, shiftKey: false, point: { x: 100, y: 80 } };
  assert.deepEqual(canvasWheelCamera(camera, input, { ...DEFAULT_CANVAS_PREFERENCES }, 600), { x: -2, y: -8, scale: 1 });
  assert.deepEqual(canvasWheelCamera(camera, { ...input, deltaX: 0, shiftKey: true }, { ...DEFAULT_CANVAS_PREFERENCES, wheelBehavior: "zoom" }, 600), { x: -18, y: 40, scale: 1 });
});

test("wheel zoom keeps its pointer anchor, pinch overrides pan, and speed changes the zoom amount", () => {
  const camera = { x: 30, y: 40, scale: 1 };
  const input = { deltaX: 0, deltaY: -20, deltaMode: 0, ctrlKey: true, metaKey: false, shiftKey: false, point: { x: 100, y: 80 } };
  const zoomed = canvasWheelCamera(camera, input, { ...DEFAULT_CANVAS_PREFERENCES }, 600);
  assert.ok(zoomed.scale > 1);
  assert.ok(Math.abs((100 - zoomed.x) / zoomed.scale - 70) < 1e-9);
  assert.ok(Math.abs((80 - zoomed.y) / zoomed.scale - 40) < 1e-9);
  assert.deepEqual(canvasWheelCamera(camera, { ...input, ctrlKey: false }, { ...DEFAULT_CANVAS_PREFERENCES, wheelBehavior: "zoom" }, 600), zoomed);
  const slow = canvasWheelCamera(camera, input, { ...DEFAULT_CANVAS_PREFERENCES, zoomSpeed: "slow" }, 600);
  const fast = canvasWheelCamera(camera, input, { ...DEFAULT_CANVAS_PREFERENCES, zoomSpeed: "fast" }, 600);
  assert.ok(slow.scale < zoomed.scale && zoomed.scale < fast.scale);
});
