import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createDesignFontReader } from "../fonts";

test("shared fonts are immutable decoded font bytes with validated paths, indices and hashes", async () => {
  const font = "data:font/woff2;base64,AAECAw==", hash = createHash("sha256").update(font).digest("hex");
  let reads = 0, css = `@font-face{src:url('${font}')}p{background:url('data:text/html;base64,AAEC')}`;
  const reader = createDesignFontReader(async path => { assert.equal(path, "design/assets/fonts.css"); reads++; return css; });
  const fonts = await Promise.all(Array.from({ length: 10 }, () => reader("assets/fonts.css", "0", hash)));
  const first = fonts[0];
  assert.ok(fonts.every(font => font === first));
  assert.deepEqual([...first.bytes], [0, 1, 2, 3]);
  assert.equal(first.mediaType, "font/woff2");
  css = "p{color:red}";
  assert.equal(await reader("assets/fonts.css", "0", hash), first);
  assert.equal(reads, 1);
  for (const [file, index, sha] of [["../outside.css", "0", hash], ["Main.dc.html", "0", hash], ["assets/fonts.css", "-1", hash], ["assets/fonts.css", "01", hash], ["assets/fonts.css", "0", "invalid"], ["assets/fonts.css", "1", hash], ["assets/fonts.css", "0", "f".repeat(64)]]) await assert.rejects(() => reader(file, index, sha));
  css = `@font-face{src:url('${font}')}`;
  await assert.rejects(() => createDesignFontReader(async () => css, 3)("assets/fonts.css", "0", hash));
});
