import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import type { DesignEditorDraft } from "./designEditorDraft";

const legacyName = "vv:design-editor-drafts", canonicalName = "spark:design-editor-drafts";
const makeDraft = (projectId: string, token = "edit-1"): DesignEditorDraft => ({ version: 1, projectId, token, baselineRevision: "base", updatedAt: 1, document: { revision: "base", manifest: { v: 3, title: "Synthetic canvas", pages: [{ id: "page-1", name: "Page" }], boards: { "Main.dc.html": { x: 0, y: 0, w: 390, h: 844 } }, order: ["Main.dc.html"], notes: {} }, files: { "Main.dc.html": "<x-dc>Unsaved</x-dc>" } } });
let instance = 0;
function storageModule(): Promise<typeof import("../design/designDraftStorage")> {
  return import(`${new URL("../design/designDraftStorage.ts", import.meta.url).href}?instance=${instance++}`);
}
function seed(factory: IDBFactory, name: string, drafts: unknown[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "projectId" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, transaction = db.transaction("drafts", "readwrite");
      for (const draft of drafts) transaction.objectStore("drafts").put(draft);
      transaction.oncomplete = () => { db.close(); resolve(); };
      transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
}
function installFactory() {
  const factory = new IDBFactory();
  Object.defineProperty(globalThis, "indexedDB", { value: factory, configurable: true });
  return factory;
}

test("legacy recovery drafts migrate atomically without replacing an existing Spark draft", async () => {
  const factory = installFactory(), legacy = makeDraft("legacy-only"), canonical = makeDraft("shared", "new-edit");
  await seed(factory, legacyName, [legacy, makeDraft("shared", "old-edit")]);
  await seed(factory, canonicalName, [canonical]);
  const storage = await storageModule();
  assert.deepEqual(await storage.readDesignEditorDraft("legacy-only"), legacy);
  assert.deepEqual(await storage.readDesignEditorDraft("shared"), canonical);
  assert.equal((await factory.databases()).find(db => db.name === canonicalName)?.version, 2);
});

test("clearing a migrated draft stays cleared after reload while another draft remains recoverable", async () => {
  const factory = installFactory(), first = makeDraft("project-a"), second = makeDraft("project-b");
  await seed(factory, legacyName, [first, second]);
  const storage = await storageModule();
  await storage.removeDesignEditorDraft(first.projectId, first.token, first.baselineRevision);
  const reloaded = await storageModule();
  assert.equal(await reloaded.readDesignEditorDraft(first.projectId), undefined);
  assert.deepEqual(await reloaded.readDesignEditorDraft(second.projectId), second);
  assert.equal((await factory.databases()).some(db => db.name === legacyName), true);
});

test("concurrent tabs migrate once and an older save cannot clear a newer edit", async () => {
  const factory = installFactory(), draft = makeDraft("project-a");
  await seed(factory, legacyName, [draft]);
  const [first, second] = await Promise.all([storageModule(), storageModule()]);
  assert.deepEqual(await Promise.all([first.readDesignEditorDraft(draft.projectId), second.readDesignEditorDraft(draft.projectId)]), [draft, draft]);
  const newer = { ...draft, token: "new-edit", updatedAt: 2 };
  await first.writeDesignEditorDraft(newer);
  await second.removeDesignEditorDraft(draft.projectId, draft.token, draft.baselineRevision);
  assert.deepEqual(await second.readDesignEditorDraft(draft.projectId), newer);
});

test("a fresh browser creates only Spark storage and corrupt legacy drafts remain recoverable data", async () => {
  const factory = installFactory(), fresh = await storageModule();
  assert.equal(await fresh.readDesignEditorDraft("missing"), undefined);
  assert.deepEqual((await factory.databases()).map(db => db.name), [canonicalName]);
  const otherFactory = installFactory();
  await seed(otherFactory, legacyName, [{ ...makeDraft("broken"), document: "invalid" }]);
  const broken = await storageModule();
  await assert.rejects(broken.readDesignEditorDraft("broken"), /Keep this browser's data/);
  assert.equal((await otherFactory.databases()).some(db => db.name === legacyName), true);
});
