import test from "node:test";
import assert from "node:assert/strict";
import { sparkDesignCanvasDependencies } from "@spark-canvas/contracts";
import { createDesignPreviewDependencySelector } from "./designPreviewDependencies";

test("camera renders and unrelated edits reuse the closure without scanning or serializing it", () => {
  let scans = 0;
  const select = createDesignPreviewDependencySelector((...args) => { scans++; return sparkDesignCanvasDependencies(...args); });
  const source = '<x-dc><link rel="stylesheet" href="fonts.css"><a href="Next.dc.html">Next</a></x-dc>';
  const files = { "Home.dc.html": source, "fonts.css": `@font-face{src:url(data:font/otf;base64,${"A".repeat(2_200_000)})}`, "Next.dc.html": '<x-dc><a href="Home.dc.html">Back</a></x-dc>' };
  const first = select("Home.dc.html", source, files), scanned = scans;
  for (let index = 0; index < 120; index++) assert.equal(select("Home.dc.html", source, files), first);
  assert.equal(select("Home.dc.html", source, { ...files, "Unrelated.dc.html": "<x-dc>Updated</x-dc>" }), first);
  assert.equal(scans, scanned);
  assert.deepEqual(Object.keys(first), ["Home.dc.html", "fonts.css"]);
  const changed = select("Home.dc.html", source, { ...files, "fonts.css": "p{color:red}" });
  assert.notEqual(changed, first);
  assert.equal(changed["fonts.css"], "p{color:red}");
  assert.equal(select("Home.dc.html", "<x-dc>Root changed</x-dc>", files)["Home.dc.html"], "<x-dc>Root changed</x-dc>");
});

test("live previews include imported components and their resources, not the linked navigation graph", () => {
  const select = createDesignPreviewDependencySelector();
  const source = '<x-dc><dc-import name="Card"></dc-import><a href="Next.dc.html">Next</a></x-dc>';
  const files = {
    "Home.dc.html": source,
    "Card.dc.html": '<head><script src="card.js"></script></head><x-dc><link rel="stylesheet" href="card.css"><a href="Other.dc.html">Other</a></x-dc>',
    "card.js": 'import "./helper.js";',
    "helper.js": 'export const enabled = true;',
    "card.css": '@import "tokens.css"; p { color: var(--color); }',
    "tokens.css": ':root { --color: red; }',
    "Next.dc.html": '<x-dc><a href="Other.dc.html">Other</a></x-dc>',
    "Other.dc.html": '<x-dc><a href="Home.dc.html">Home</a></x-dc>',
  };
  const preview = select("Home.dc.html", source, files);
  assert.deepEqual(Object.keys(preview).sort(), ["Home.dc.html", "Card.dc.html", "card.js", "helper.js", "card.css", "tokens.css"].sort());
  assert.equal(select("Home.dc.html", source, { ...files, "Next.dc.html": "<x-dc>Updated destination</x-dc>" }), preview);
  assert.equal(select("Home.dc.html", source, { ...files, "tokens.css": ":root { --color: blue; }" })["tokens.css"], ":root { --color: blue; }");
  assert.ok(sparkDesignCanvasDependencies("Home.dc.html", source).includes("Next.dc.html"), "portable document collection still follows prototype links");
});
test("missing dependencies being added or removed also invalidate the frame", () => {
  const select = createDesignPreviewDependencySelector();
  const source = '<x-dc><dc-import name="Card"></dc-import></x-dc>';
  const empty = select("Home.dc.html", source, {});
  const added = select("Home.dc.html", source, { "Card.dc.html": "<x-dc>Card</x-dc>" });
  assert.notEqual(added, empty);
  assert.equal(added["Card.dc.html"], "<x-dc>Card</x-dc>");
  assert.equal(select("Home.dc.html", source, {})["Card.dc.html"], undefined);
});
