import assert from "node:assert/strict";
import test from "node:test";
import { copyDesignClipboardSelection, designClipboardIntent, readDesignClipboardMenuIntent, type DesignSystemClipboard } from "./designClipboard";
import { createDesignSceneState, designSceneReducer } from "./designScene";

test("external clipboard content replaces a previously copied canvas selection", () => {
  const copied = "Spark Canvas selection (old-selection)";
  assert.deepEqual(designClipboardIntent(copied, 0, copied), { kind: "selection" });
  assert.deepEqual(designClipboardIntent(" https://example.com/photo.png\n", 0, copied), { kind: "url", url: "https://example.com/photo.png" });
  assert.deepEqual(designClipboardIntent("", 1, copied), { kind: "files" });
  assert.deepEqual(designClipboardIntent("a new sentence", 0, copied), { kind: "none" });
  assert.deepEqual(designClipboardIntent("", 0, copied), { kind: "none" });
});

test("only this editor's current copy can restore its in-memory selection", () => {
  assert.deepEqual(designClipboardIntent("other-editor-selection", 0, "this-editor-selection"), { kind: "none" });
  assert.deepEqual(designClipboardIntent("old-selection", 0), { kind: "none" });
  assert.deepEqual(designClipboardIntent("data:image/png;base64,AA==", 0), { kind: "none" });
  assert.deepEqual(designClipboardIntent("javascript:alert(1)", 0), { kind: "none" });
});

test("denied or unavailable system clipboard still permits Copy then canvas-menu Paste", async () => {
  const denied = async () => { throw new Error("Clipboard permission denied"); };
  const systems: Array<DesignSystemClipboard | undefined> = [undefined, {}, { writeText: denied }, { readText: denied }, { writeText: denied, readText: denied }];
  for (const system of systems) {
    const state = designSceneReducer(createDesignSceneState(), { type: "note.add", id: "source", note: { x: 0, y: 0, w: 200, h: 100, text: "Keep this note" } });
    const selection = { document: state.document, selection: ["note:source"], media: state.media };
    let retained: typeof selection | undefined;
    const marker = await copyDesignClipboardSelection(selection, value => { retained = value; }, system);
    assert.equal(retained, selection);
    assert.equal(marker, undefined, "a failed system write must not establish a native-paste marker");
    const intent = await readDesignClipboardMenuIntent(system, marker);
    assert.equal(intent.kind, "selection");
    assert.ok(retained);
    const pasted = designSceneReducer(state, { type: "selection.paste", ...retained, suffix: "copied" });
    assert.equal(pasted.document.manifest.notes["source-copied"]?.text, "Keep this note");
    assert.equal(Object.keys(pasted.document.manifest.notes).length, 2);
    assert.equal(Object.keys(designSceneReducer(pasted, { type: "undo" }).document.manifest.notes).length, 1);
  }
});

test("Copy retains the latest selection immediately while the system write is pending", async () => {
  let finish!: () => void;
  let retained = "previous selection", written = "";
  const pending = copyDesignClipboardSelection("latest selection", value => { retained = value; }, { writeText: value => { written = value; return new Promise<void>(resolve => { finish = resolve; }); } });
  assert.equal(retained, "latest selection");
  finish();
  const marker = await pending;
  assert.equal(marker, written);
  assert.deepEqual(await readDesignClipboardMenuIntent({ readText: async () => written }, marker), { kind: "selection" });
});

test("readable external clipboard contents take priority over the internal copy, including after a denied write", async () => {
  const marker = await copyDesignClipboardSelection("new selection", () => {}, { writeText: async () => { throw new Error("Denied"); } });
  assert.deepEqual(await readDesignClipboardMenuIntent({ readText: async () => "https://example.com/new.png" }, marker), { kind: "url", url: "https://example.com/new.png" });
  assert.deepEqual(await readDesignClipboardMenuIntent({ readText: async () => "new external text" }, marker), { kind: "none" });
  assert.deepEqual(designClipboardIntent("", 1, marker), { kind: "files" }, "native image paste must never fall back to the internal selection");
  assert.deepEqual(designClipboardIntent("", 0, marker), { kind: "none" }, "native paste without matching evidence must not restore a stale selection");
});
