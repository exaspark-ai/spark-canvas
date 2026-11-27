import test from "node:test";
import assert from "node:assert/strict";
import { designCodeDraftReducer, canApplyDesignCodeDraft } from "./designCodeDrafts";
test("separate artboard drafts retain their source baselines across switches", () => {
  let drafts = designCodeDraftReducer({}, { type: "edit", file: "One.dc.html", source: "one", value: "edited one" });
  drafts = designCodeDraftReducer(drafts, { type: "edit", file: "Two.dc.html", source: "two", value: "edited two" });
  drafts = designCodeDraftReducer(drafts, { type: "edit", file: "One.dc.html", source: "external one", value: "edited one again" });
  assert.equal(drafts["One.dc.html"]?.base, "one"); assert.equal(drafts["Two.dc.html"]?.value, "edited two");
  assert.equal(canApplyDesignCodeDraft(drafts["One.dc.html"]!, "external one"), false);
  assert.equal(canApplyDesignCodeDraft(drafts["Two.dc.html"]!, "two"), true);
  assert.equal(canApplyDesignCodeDraft(drafts["Two.dc.html"]!, undefined), false);
});
test("discard and restore operate on unapplied drafts without replacing other artboards", () => {
  let drafts = designCodeDraftReducer({}, { type: "restore", drafts: { one: { base: "a", value: "b" }, unchanged: { base: "c", value: "c" }, bad: "string" } });
  assert.deepEqual(drafts, { one: { base: "a", value: "b" } });
  drafts = designCodeDraftReducer(drafts, { type: "discard", file: "one" }); assert.deepEqual(drafts, {});
});
