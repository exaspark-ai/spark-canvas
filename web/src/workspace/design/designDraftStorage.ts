import { SparkDesignCanvasDocumentSchema, type SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import type { DesignEditorDraft } from "../core/designEditorDraft";
const databaseName = "spark:design-editor-drafts";
const legacyDatabaseName = "vv:design-editor-drafts";
const storeName = "drafts";
const migrationsStoreName = "migrations";
let database: Promise<IDBDatabase> | undefined;
/** Serialize each project's writes and conditional deletes, including writes after unmount. */
const operations = new Map<string, Promise<unknown>>();
type DraftWrite = { draft: DesignEditorDraft };
const pendingWrites = new Map<string, { write: DraftWrite; result: Promise<void> }>();

function readLegacyDrafts(): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(legacyDatabaseName);
    // Looking for legacy data must not create an empty legacy database.
    request.onupgradeneeded = () => { request.transaction?.abort(); resolve([]); };
    request.onerror = () => reject(request.error ?? new Error("Previous design recovery storage could not be opened."));
    request.onblocked = () => reject(new Error("Close other outdated editor tabs to migrate design recovery storage."));
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) { db.close(); resolve([]); return; }
      const transaction = db.transaction(storeName, "readonly"), read = transaction.objectStore(storeName).getAll();
      let drafts: unknown[] = [];
      read.onsuccess = () => { drafts = read.result; };
      transaction.oncomplete = () => { db.close(); resolve(drafts); };
      transaction.onerror = transaction.onabort = () => { db.close(); reject(transaction.error ?? new Error("Previous design recovery drafts could not be read.")); };
    };
  });
}

async function migrateLegacyDrafts(db: IDBDatabase): Promise<void> {
  const migrated = await new Promise<boolean>((resolve, reject) => {
    const transaction = db.transaction(migrationsStoreName, "readonly"), request = transaction.objectStore(migrationsStoreName).get(legacyDatabaseName);
    let done = false;
    request.onsuccess = () => { done = request.result === true; };
    transaction.oncomplete = () => resolve(done);
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error("Design recovery migration could not be checked."));
  });
  if (migrated) return;
  const legacyDrafts = await readLegacyDrafts();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([storeName, migrationsStoreName], "readwrite"), drafts = transaction.objectStore(storeName), migrations = transaction.objectStore(migrationsStoreName);
    const check = migrations.get(legacyDatabaseName);
    check.onsuccess = () => {
      // Another tab may have completed migration while this tab read legacy data.
      if (check.result === true) return;
      for (const draft of legacyDrafts) {
        const existing = drafts.get((draft as { projectId: IDBValidKey }).projectId);
        existing.onsuccess = () => { if (existing.result === undefined) drafts.put(draft); };
      }
      // Commit the marker and all copies together. It survives draft deletion,
      // preventing a later reload from bringing cleared legacy drafts back.
      migrations.put(true, legacyDatabaseName);
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error("Previous design recovery drafts could not be migrated."));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("Design recovery storage is unavailable in this browser.")); return; }
    const request = indexedDB.open(databaseName, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName, { keyPath: "projectId" });
      if (!request.result.objectStoreNames.contains(migrationsStoreName)) request.result.createObjectStore(migrationsStoreName);
    };
    request.onerror = () => reject(request.error ?? new Error("Design recovery storage could not be opened."));
    request.onblocked = () => reject(new Error("Close other outdated editor tabs to enable design recovery storage."));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      void migrateLegacyDrafts(db).then(() => resolve(db), (error) => { db.close(); reject(error); });
    };
  }).catch((error) => { database = undefined; throw error; });
  return database;
}
function queue<T>(projectId: string, operation: () => Promise<T>): Promise<T> {
  // Reads and conditional clears are ordering barriers. Later edits must not
  // replace a write that these operations are already waiting to observe.
  pendingWrites.delete(projectId);
  const previous = operations.get(projectId) ?? Promise.resolve();
  const result = previous.catch(() => undefined).then(operation);
  operations.set(projectId, result);
  void result.finally(() => { if (operations.get(projectId) === result) operations.delete(projectId); }).catch(() => undefined);
  return result;
}
export function readDesignEditorDraft(projectId: string): Promise<DesignEditorDraft | undefined> {
  return queue(projectId, async () => {
    const db = await openDatabase();
    return new Promise<DesignEditorDraft | undefined>((resolve, reject) => {
      const transaction = db.transaction(storeName, "readonly"), request = transaction.objectStore(storeName).get(projectId);
      let value: unknown;
      request.onsuccess = () => { value = request.result; };
      transaction.onerror = () => reject(transaction.error ?? new Error("Design recovery draft could not be read."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Design recovery draft read was interrupted."));
      transaction.oncomplete = () => {
        if (!value || typeof value !== "object") { resolve(undefined); return; }
        const draft = value as Partial<DesignEditorDraft>;
        const parsed = SparkDesignCanvasDocumentSchema.safeParse(draft.document);
        if (draft.version !== 1 || draft.projectId !== projectId || typeof draft.token !== "string" || typeof draft.baselineRevision !== "string" || typeof draft.updatedAt !== "number" || !parsed.success) { reject(new Error("A saved recovery draft could not be read. Keep this browser's data until it can be recovered.")); return; }
        const baseline = draft.baseline ? SparkDesignCanvasDocumentSchema.safeParse(draft.baseline) : undefined;
        resolve({ version: 1, projectId, token: draft.token, baselineRevision: draft.baselineRevision,
          ...(baseline?.success && baseline.data.revision === draft.baselineRevision ? { baseline: baseline.data as DesignEditorDraft["document"] } : {}),
          ...(Array.isArray(draft.conflicts) ? { conflicts: draft.conflicts.filter(item => item && typeof item.id === "string" && Array.isArray(item.path) && item.path.length > 0 && ["files", "manifest"].includes(item.path[0]) && item.path.every(key => typeof key === "string")) } : {}),
          document: parsed.data as DesignEditorDraft["document"], updatedAt: draft.updatedAt });
      };
    });
  });
}
async function persistQueuedDraft(projectId: string, write: DraftWrite): Promise<void> {
  if (pendingWrites.get(projectId)?.write === write) pendingWrites.delete(projectId);
  const draft = write.draft;
  const db = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(draft);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Design recovery draft could not be saved."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Design recovery draft save was interrupted."));
  });
}
export function writeDesignEditorDraft(draft: DesignEditorDraft): Promise<void> {
  const projectId = draft.projectId, pending = pendingWrites.get(projectId);
  if (pending) {
    // Keep only the newest not-yet-started document. Every superseded caller
    // still waits for the replacement to be durable, and sees any save error.
    pending.write.draft = draft;
    return pending.result;
  }
  const write = { draft };
  const result = queue(projectId, () => persistQueuedDraft(projectId, write));
  pendingWrites.set(projectId, { write, result });
  return result;
}
/** A completed older save must never remove a newer local edit. */
export function removeDesignEditorDraft(projectId: string, token: string, baselineRevision: string): Promise<void> {
  return queue(projectId, async () => {
    const db = await openDatabase();
    return new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, "readwrite"), store = transaction.objectStore(storeName), request = store.get(projectId);
      request.onsuccess = () => { if (request.result?.token === token && request.result?.baselineRevision === baselineRevision) store.delete(projectId); };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Saved design recovery draft could not be cleared."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Design recovery cleanup was interrupted."));
    });
  });
}

// Separate storage preserves the existing recovery database and Vivi draft migration.
const copyStoreName = "copies", copyLimit = 12;
let copyDatabase: Promise<IDBDatabase> | undefined;
function openCopies(): Promise<IDBDatabase> {
  if (!copyDatabase) copyDatabase = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("Design copy storage is unavailable in this browser.")); return; }
    const request = indexedDB.open("spark:design-canvas-copies", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(copyStoreName, { keyPath: "projectId" }).createIndex("readAt", "readAt");
    request.onerror = () => reject(request.error ?? new Error("Design copy storage could not be opened."));
    request.onblocked = () => reject(new Error("Close other outdated editor tabs to enable design copy storage."));
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); copyDatabase = undefined; }; resolve(db); };
  }).catch(error => { copyDatabase = undefined; throw error; });
  return copyDatabase;
}
/** Copies are scoped by the local workspace and its canvas binding, like recovery drafts. */
interface DesignCanvasCopy { projectId: string; document: SparkDesignCanvasDocument; readAt: number }
/** A complete filesystem read or save; stale copies are only shown until the next read. */
export function readDesignCanvasCopy(projectId: string): Promise<SparkDesignCanvasDocument | undefined> {
  return openCopies().then((db) => new Promise<SparkDesignCanvasDocument | undefined>((resolve, reject) => {
    const transaction = db.transaction(copyStoreName, "readonly"), request = transaction.objectStore(copyStoreName).get(projectId);
    let value: unknown;
    request.onsuccess = () => { value = request.result; };
    transaction.onerror = () => reject(transaction.error ?? new Error("The design copy could not be read."));
    transaction.onabort = () => reject(transaction.error ?? new Error("The design copy read was interrupted."));
    transaction.oncomplete = () => {
      const copy = value && typeof value === "object" ? value as Partial<DesignCanvasCopy> : undefined;
      const parsed = copy?.projectId === projectId ? SparkDesignCanvasDocumentSchema.safeParse(copy.document) : undefined;
      resolve(parsed?.success ? parsed.data as SparkDesignCanvasDocument : undefined);
    };
  }));
}
/** Retain the twelve most recently read canvas bindings. */
export function writeDesignCanvasCopy(projectId: string, document: SparkDesignCanvasDocument): Promise<void> {
  const copy: DesignCanvasCopy = { projectId, readAt: Date.now(), document: { manifest: document.manifest, files: document.files, revision: document.revision } };
  return openCopies().then((db) => new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(copyStoreName, "readwrite"), store = transaction.objectStore(copyStoreName);
    store.put(copy);
    const count = store.count();
    count.onsuccess = () => {
      let extra = count.result - copyLimit;
      if (extra <= 0) return;
      const oldest = store.index("readAt").openKeyCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result;
        if (!cursor || extra <= 0) return;
        if (cursor.primaryKey !== projectId) { store.delete(cursor.primaryKey); extra -= 1; }
        cursor.continue();
      };
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("The design copy could not be saved."));
    transaction.onabort = () => reject(transaction.error ?? new Error("The design copy save was interrupted."));
  }));
}
