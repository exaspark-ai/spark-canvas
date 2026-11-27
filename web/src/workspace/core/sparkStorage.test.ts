import test from "node:test";
import assert from "node:assert/strict";
import { readSparkStorage } from "../../lib/sparkStorage";
import { persistSparkLocalePreference, readSparkLocalePreference } from "../../lib/localePreference";
import { creativeDraftStorageKey, readCreativeDrafts, removeCreativeDrafts, writeCreativeDrafts } from "./creativeDraftStorage";
import type { SparkCreativeGenerationDraft } from "./creativeWorkspace";

function memoryStorage(entries: [string, string][] = []) {
  const values = new Map(entries);
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
}

test("session values migrate once and canonical empty drafts remain authoritative", () => {
  const key = "spark:design-code-drafts:project-a", legacy = "vv:design-code-drafts:project-a";
  const storage = memoryStorage([[legacy, '{"Main.dc.html":"unsaved"}']]);
  assert.equal(readSparkStorage(storage, key), storage.values.get(legacy));
  assert.equal(storage.values.get(key), storage.values.get(legacy));
  for (const empty of ["", "{}", "null"]) {
    storage.setItem(key, empty);
    assert.equal(readSparkStorage(storage, key), empty);
  }
});

test("legacy values remain usable when the migration write is blocked", () => {
  const storage = { getItem: (key: string) => key === "vv:locale" ? "zh" : null, setItem() { throw new Error("quota"); } };
  assert.equal(readSparkLocalePreference(storage), "zh");
  assert.doesNotThrow(() => persistSparkLocalePreference("en", storage));
  assert.equal(readSparkLocalePreference({ getItem() { throw new Error("disabled"); }, setItem() {} }), "en");
});

test("explicit locale choices survive the rename and new choices take priority", () => {
  const storage = memoryStorage([["vv:locale", "zh"]]);
  assert.equal(readSparkLocalePreference(storage), "zh");
  assert.equal(storage.values.get("spark:locale"), "zh");
  persistSparkLocalePreference("en", storage);
  assert.equal(readSparkLocalePreference(storage), "en");
  assert.equal(storage.values.get("vv:locale"), "zh");
});

const creative: SparkCreativeGenerationDraft = { id: "draft-a", kind: "image", x: 0, y: 0, width: 300, height: 200, zIndex: 1, prompt: "Synthetic landscape", aspectRatio: "3:2", referenceAssetIds: [], revision: 1, phase: "idle" };
const creativeKey = creativeDraftStorageKey("project-a", "canvas-a");
const creativeLegacyKey = creativeKey.replace(/^spark:/, "vv:");
const creativeEnvelope = JSON.stringify({ version: 1, projectId: "project-a", canvasId: "canvas-a", drafts: [creative] });

test("editable generation drafts migrate without reviving cleared legacy entries", () => {
  const storage = memoryStorage([[creativeLegacyKey, creativeEnvelope]]);
  assert.deepEqual(readCreativeDrafts(storage, "project-a", "canvas-a"), [creative]);
  removeCreativeDrafts(storage, "project-a", "canvas-a");
  assert.deepEqual(readCreativeDrafts(storage, "project-a", "canvas-a"), []);
  assert.equal(storage.values.get(creativeLegacyKey), creativeEnvelope);
  const beforeRead = memoryStorage([[creativeLegacyKey, creativeEnvelope]]);
  writeCreativeDrafts(beforeRead, "project-a", "canvas-a", []);
  assert.deepEqual(readCreativeDrafts(beforeRead, "project-a", "canvas-a"), []);
});

test("canonical generation inputs take priority and pending legacy jobs remain excluded", () => {
  const storage = memoryStorage([[creativeLegacyKey, creativeEnvelope]]);
  const newer = { ...creative, prompt: "Updated input" };
  writeCreativeDrafts(storage, "project-a", "canvas-a", [newer]);
  assert.deepEqual(readCreativeDrafts(storage, "project-a", "canvas-a"), [newer]);
  const pending = memoryStorage([[creativeLegacyKey, JSON.stringify({ version: 1, projectId: "project-a", canvasId: "canvas-a", drafts: [{ ...creative, phase: "waiting_review" }] })]]);
  assert.deepEqual(readCreativeDrafts(pending, "project-a", "canvas-a"), []);
});
