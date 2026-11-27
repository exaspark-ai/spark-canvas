import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser } from "linkedom";
import { getDesignElementContext, getDesignLayers } from "../design/designDocument";

test("questions locate a transient icon using original source without persisting preview IDs", () => {
  Object.assign(globalThis, { DOMParser });
  const source = '<x-dc>\n<a aria-label="Open menu">\n<i class="im-mi">&#xf0172;</i>\n</a>\n</x-dc>';
  const icon = getDesignLayers(source)[0].children[0];
  const context = getDesignElementContext(source, icon.id);
  assert.ok(context.includes("Source line: 3"));
  assert.ok(context.includes('class="im-mi">&#xf0172;</i>'));
  assert.ok(context.includes("Transient preview node:"));
  assert.equal(source.includes("data-spark-node"), false);
  assert.equal(getDesignElementContext(source, "missing"), "");
  const persisted = '<x-dc><i data-spark-node="menu" class="im-mi">&#xf0172;</i></x-dc>';
  assert.ok(getDesignElementContext(persisted, "menu").includes("Persisted node: menu"));
});
