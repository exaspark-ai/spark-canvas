import assert from "node:assert/strict";
import test from "node:test";
import { designEmbeddedAssets, designLocalAssetPaths } from "./designExportAssets";

test("local asset references are found in templates, stylesheets, scripts and notes, relative to the file that holds them", () => {
  const paths = designLocalAssetPaths({
    "canvas.json": '{"notes":{"n":{"type":"image","src":"assets/photo.jpg"},"m":{"type":"image","src":"https://example.com/assets/remote.png"}}}',
    "Home.dc.html": `<x-dc><img src="assets/logo.png" alt=""><img src=assets/bare.webp><video poster='./assets/poster.avif' src="/assets/clip.mp4"></video>
      <div style="background:url(assets/bg.svg) no-repeat, url( 'assets/second.png' )"></div><p>The assets/ folder is described here.</p><img src="assets/My File.png">
      <p>Don't miss it</p><img src="//cdn.example.com/assets/y.png"><img src="https://example.com/assets/z.png"><img src="assets/%63over.png"><script src="assets/app.js"></script><img src='assets/after-apostrophe.png'></x-dc>
      <script type="text/x-dc" data-dc-script>class Component extends DCLogic { renderVals() { return { hero: 'assets/hero.webp', other: "../assets/escape.png" }; } }</script>`,
    "parts/Card.dc.html": '<x-dc><img src="../assets/card.png"><img src="assets/not-under-parts.png"></x-dc>',
    "brand.css": "@font-face{font-family:A;src:url(assets/a.woff2) format('woff2'),url(\"assets/a.ttf\")}",
    "plain.txt": "nothing to see",
  });
  assert.deepEqual(paths, [
    "assets/My File.png", "assets/a.ttf", "assets/a.woff2", "assets/after-apostrophe.png", "assets/bare.webp", "assets/bg.svg", "assets/card.png", "assets/clip.mp4", "assets/hero.webp", "assets/logo.png", "assets/photo.jpg", "assets/poster.avif", "assets/second.png",
  ]);
  assert.deepEqual(designLocalAssetPaths({}), []);
});

test("a long data URI does not slow the search or hide the reference after it", () => {
  const blob = "data:image/png;base64," + "QUJD/".repeat(400_000);
  const started = Date.now();
  assert.deepEqual(designLocalAssetPaths({ "Home.dc.html": `<x-dc><img src="${blob}"><img src="assets/after.png"></x-dc>` }), ["assets/after.png"]);
  assert.ok(Date.now() - started < 1000);
});

test("a path that leaves the assets directory, has an unknown type or carries a query or escape is not an asset", () => {
  assert.deepEqual(designLocalAssetPaths({ "Home.dc.html": '<x-dc><img src="assets/../secret.png"><img src="other/assets/x.png"><img src="assets/data.bin"><img src="assets/dir/"></x-dc>' }), []);
});

test("only image, font, video and audio data URIs under asset paths are embedded", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.deepEqual(designEmbeddedAssets({
    "assets/a.png": png, "assets/f.woff2": "data:font/woff2;base64,d09GMg==", "assets/v.mp4": "data:video/mp4;base64,AAAA", "assets/s.mp3": "data:audio/mpeg;base64,//uQ",
    "assets/html.png": "data:text/html;base64,PHNjcmlwdD4=", "assets/plain.png": "data:image/png,not-base64", "assets/url.png": "https://example.com/a.png", "assets/num.png": 3, "img/a.png": png, "assets/a.js": png, "assets/%61.png": png,
  }), { "assets/a.png": png, "assets/f.woff2": "data:font/woff2;base64,d09GMg==", "assets/v.mp4": "data:video/mp4;base64,AAAA", "assets/s.mp3": "data:audio/mpeg;base64,//uQ" });
  assert.deepEqual(designEmbeddedAssets(undefined), {});
  assert.deepEqual(designEmbeddedAssets({ "assets/a.png": png, "assets/b.png": png }, ["assets/b.png", "assets/c.png"]), { "assets/b.png": png }, "only the referenced paths that were embedded");
});
