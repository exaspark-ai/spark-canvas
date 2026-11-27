import assert from "node:assert/strict";
import test from "node:test";
import { IDBFactory } from "fake-indexeddb";
import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import type { DesignEditorDraft } from "./designEditorDraft";
const document: SparkDesignCanvasDocument = { revision: "read", manifest: { v: 3, title: "Synthetic", pages: [{ id: "page", name: "Page" }], boards: { "Main.dc.html": { x: 0, y: 0, w: 400, h: 600 } }, order: ["Main.dc.html"], notes: {} }, files: { "Main.dc.html": "<x-dc>Read</x-dc>" } };
let instance = 0;
async function storage() {
  Object.defineProperty(globalThis, "indexedDB", { value: new IDBFactory(), configurable: true });
  return import(`${new URL("../design/designDraftStorage.ts", import.meta.url).href}?copies=${instance++}`) as Promise<typeof import("../design/designDraftStorage")>;
}
test("complete copies are isolated by workspace and canvas binding and do not replace recovery drafts", async () => {
  const module = await storage();
  const draft: DesignEditorDraft = { version: 1, projectId: "workspace:design", token: "edit", baselineRevision: document.revision, baseline: document, document: { ...document, files: { "Main.dc.html": "<x-dc>Unsaved</x-dc>" } }, updatedAt: 1 };
  await module.writeDesignEditorDraft(draft);
  await module.writeDesignCanvasCopy("workspace:design", document);
  assert.deepEqual(await module.readDesignCanvasCopy("workspace:design"), document);
  assert.equal(await module.readDesignCanvasCopy("workspace:design/project"), undefined);
  assert.equal(await module.readDesignCanvasCopy("other-workspace:design"), undefined);
  assert.deepEqual(await module.readDesignEditorDraft(draft.projectId), draft);
});
test("only the twelve most recently read copies are kept", async () => {
  const module = await storage();
  for (let index = 0; index < 13; index++) await module.writeDesignCanvasCopy(`workspace:${index}`, { ...document, revision: String(index) });
  assert.equal(await module.readDesignCanvasCopy("workspace:0"), undefined);
  for (let index = 1; index < 13; index++) assert.equal((await module.readDesignCanvasCopy(`workspace:${index}`))?.revision, String(index));
});
test("an obsolete or malformed copy is ignored", async () => {
  const module = await storage();
  await module.writeDesignCanvasCopy("workspace:design", { ...document, files: {} });
  assert.equal(await module.readDesignCanvasCopy("workspace:design"), undefined);
});
