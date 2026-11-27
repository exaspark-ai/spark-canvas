import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser } from "linkedom";
import { getDesignLocalMediaReferences } from "../design/designMedia";

test("local media references cover images and videos under assets/ only", () => {
  Object.assign(globalThis, { DOMParser });
  assert.deepEqual(getDesignLocalMediaReferences({
    "Home.dc.html": '<x-dc><img src="assets/a.png"><video src="./assets/clip.mp4" poster="/assets/poster.jpg"></video><img src="https://example.com/x.png"><img src="assets/brand.woff2"><img src="photos/b.png"><img src="{{ item.cover }}"></x-dc>',
    "parts/Card.dc.html": '<x-dc><img src="../assets/a.png"><img src="assets/inside-parts.png"></x-dc>',
    "notes.md": '<img src="assets/ignored.png">',
  }), [
    { reference: "assets/a.png", asset: "assets/a.png", mediaType: "image/png" },
    { reference: "./assets/clip.mp4", asset: "assets/clip.mp4", mediaType: "video/mp4" },
    { reference: "/assets/poster.jpg", asset: "assets/poster.jpg", mediaType: "image/jpeg" },
    { reference: "../assets/a.png", asset: "assets/a.png", mediaType: "image/png" },
  ]);
});
