import test from "node:test";
import assert from "node:assert/strict";
import { designLocalAssetMediaType, resolveDesignLocalAsset } from "./designLocalAsset";

test("local image and font references resolve relative to their source within assets", () => {
  assert.equal(resolveDesignLocalAsset("Home.dc.html", "./assets/hero.webp"), "assets/hero.webp");
  assert.equal(resolveDesignLocalAsset("styles/site.css", "../assets/fonts/inter.woff2"), "assets/fonts/inter.woff2");
  assert.equal(resolveDesignLocalAsset("components/Header.dc.html", "/assets/Brand Mark.svg"), "assets/Brand Mark.svg");
  assert.equal(designLocalAssetMediaType("assets/hero.JPG"), "image/jpeg");
  assert.equal(designLocalAssetMediaType("assets/font.otf"), "font/otf");
});

test("audio and video files resolve as local assets too", () => {
  assert.equal(resolveDesignLocalAsset("Chat.dc.html", "./assets/chime.wav"), "assets/chime.wav");
  assert.equal(designLocalAssetMediaType("assets/chime.wav"), "audio/wav");
  assert.equal(designLocalAssetMediaType("assets/clip.MP4"), "video/mp4");
  assert.equal(designLocalAssetMediaType("assets/clip.webm"), "video/webm");
  assert.equal(designLocalAssetMediaType("assets/voice.mp3"), "audio/mpeg");
  assert.equal(designLocalAssetMediaType("assets/voice.ogg"), "audio/ogg");
  assert.equal(designLocalAssetMediaType("assets/scan.bmp"), "image/bmp");
});

test("private files, unsupported content and ambiguous URL encodings are not preview assets", () => {
  for (const value of ["../assets/hero.png", "assets/../../.env", "assets/../private.png", "./.env", "assets/page.html", "assets/code.js", "assets/file.constructor", "assets/file.__proto__", "assets/%2e%2e/private.png", "assets/image.png?private=1", "assets\\secret.png", "https://example.test/image.png", "//example.test/image.png", "data:image/png;base64,AA=="])
    assert.equal(resolveDesignLocalAsset("Home.dc.html", value), undefined, value);
});
