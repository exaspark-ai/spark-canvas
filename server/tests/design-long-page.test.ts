import assert from "node:assert/strict";
import test from "node:test";
import { SparkDesignCanvasBoardSchema } from "@spark-canvas/contracts";
import { emptyDesignCanvasManifest, readDesignCanvas, saveDesignCanvas } from "../src/design/canvas-document";
import { DesignExportValidationError, ExportSchema, renderExport } from "../export";

test("complete website pages round-trip through the server without clipping their document height", async () => {
  const stored = new Map<string, string>();
  const read = async (path: string) => stored.get(path);
  const initial = await readDesignCanvas(read);
  const manifest = emptyDesignCanvasManifest();
  manifest.boards["Pricing.dc.html"] = { x: 0, y: 0, w: 390, h: 8992 };
  manifest.boards["Landing.dc.html"] = { x: 800, y: 0, w: 1440, h: 32768 };
  manifest.order = ["Pricing.dc.html", "Landing.dc.html"];
  const files = { "Pricing.dc.html": "<x-dc><main>Pricing<header>Plans</header><footer>End of page</footer></main></x-dc>", "Landing.dc.html": "<x-dc><main>Complete landing page</main></x-dc>" };
  await saveDesignCanvas({ expectedRevision: initial.revision, manifest, files }, { read, assertCurrent() {}, beforeWrite() {}, write: async (path, text) => { stored.set(path, text); } });
  const reloaded = await readDesignCanvas(read);
  assert.equal(reloaded.manifest.boards["Pricing.dc.html"].h, 8992);
  assert.equal(reloaded.manifest.boards["Landing.dc.html"].h, 32768);
  assert.deepEqual({ ...reloaded.files }, files);
  for (const invalid of [{ w: 8193, h: 8992 }, { w: 390, h: 32769 }, { w: 390, h: Infinity }]) {
    assert.equal(SparkDesignCanvasBoardSchema.safeParse({ x: 0, y: 0, ...invalid }).success, false);
  }
});

test("long document support preserves raster/PDF export bounds with an actionable validation error", async () => {
  for (const format of ["png", "jpeg", "pdf"]) {
    await assert.rejects(renderExport({ html: "<main>Long page</main>", format, width: 390, height: 8992 }), error => {
      assert.ok(error instanceof DesignExportValidationError);
      assert.match(error.message, /8192 px per side/);
      assert.match(error.message, /HTML/);
      return true;
    });
  }
  assert.equal(ExportSchema.safeParse({ html: "x", format: "png", width: 8192, height: 8192, scale: 2 }).success, false);
  assert.equal(ExportSchema.safeParse({ html: "x", format: "png", width: 1440, height: 8192 }).success, true);
});
