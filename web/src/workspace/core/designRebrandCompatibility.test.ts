import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser } from "linkedom";
import { copyDesignElement, ensureDesignNodeIds, getDesignElementContext, getDesignLayers, pasteDesignElement, updateDesignElement } from "../design/designDocument";
import { formatPreviewSelections, splitPreviewSelections } from "./previewInspect";

Object.assign(globalThis, { DOMParser });

test("legacy node IDs remain stable without rewriting existing source", () => {
  const source = `<x-dc><main data-vv-node='page'><p data-vv-node="title">Original</p></main></x-dc>\n<script>const selector = '[data-vv-node="title"]';</script>`;
  assert.equal(ensureDesignNodeIds(source), source);
  assert.equal(getDesignLayers(source)[0].children[0].id, "title");
  assert.ok(getDesignElementContext(source, "title").includes("Persisted node: title"));
  assert.equal(updateDesignElement(source, "title", { text: "Changed" }), source.replace("Original", "Changed"));
  assert.throws(() => updateDesignElement(source, "title", { attributes: { "data-vv-node": "changed" } }));
  assert.throws(() => updateDesignElement(source, "title", { attributes: { "DATA-SPARK-NODE": "changed" } }));
});

test("mixed node namespaces retain identities and allocate collision-free Spark IDs", () => {
  const source = '<x-dc><p>New</p><p data-vv-node="spark-n0">Legacy</p><p data-spark-node="chosen" data-vv-node="old">Current</p><p data-vv-node="spark-n0">Duplicate</p></x-dc>';
  const stable = ensureDesignNodeIds(source);
  assert.deepEqual(getDesignLayers(stable).map(node => node.id), ["spark-n1", "spark-n0", "chosen", "spark-n2"]);
  assert.equal(ensureDesignNodeIds(stable), stable);
  assert.ok(stable.includes('<p data-vv-node="spark-n0">Legacy</p>'));
  assert.ok(stable.includes('data-spark-node="chosen" data-vv-node="old"'));
});

test("copying legacy nodes removes both ID namespaces and pastes fresh Spark identities", () => {
  const source = '<x-dc><main data-vv-node="page"><p data-spark-node="title" data-vv-node="old"><b data-vv-node="bold">Text</b></p></main></x-dc>';
  const copied = copyDesignElement(source, "title");
  assert.equal(copied, "<p><b>Text</b></p>");
  const pasted = pasteDesignElement(source, copied, "title", "after");
  const children = getDesignLayers(pasted)[0].children;
  assert.equal(children[0].id, "title");
  assert.equal(children[0].children[0].id, "bold");
  assert.match(children[1].id, /^spark-n/);
  assert.match(children[1].children[0].id, /^spark-n/);
  assert.ok(pasted.includes(source.slice(source.indexOf("<p"), source.indexOf("</p>") + 4)));
});

test("saved selection markers from both names render as chips and hide transport metadata", () => {
  const current = formatPreviewSelections([{ id: "current", tag: "p", path: "/new", text: "Current", node: "new-node" }]);
  assert.ok(current.startsWith("<spark-selection "));
  const legacy = '<vv-selection tag="button" path="/old" node="old-node" changes="color: red" newtext="Save &amp; close">Save</vv-selection>';
  const result = splitPreviewSelections(`<vv-design-choice>old</vv-design-choice>\n<vivi-canvas id="old" />\n<spark-design-choice>new</spark-design-choice>\n<spark-canvas id="new" />\n${legacy}\n${current}\nPlease update these.`);
  assert.equal(result.text, "Please update these.");
  assert.equal(result.selections.length, 2);
  assert.equal(result.selections[0].node, "old-node");
  assert.deepEqual(result.selections[0].changes, { style: { color: "red" }, text: "Save & close" });
  assert.equal(result.selections[1].node, "new-node");
  assert.equal(splitPreviewSelections('<vivi-canvas id="old" />\nPlain text').text, "Plain text");
  const malformed = '<vv-selection tag="p">Text</spark-selection>';
  assert.deepEqual(splitPreviewSelections(malformed), { selections: [], text: malformed });
});
