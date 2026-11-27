import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DesignFontResourcePool } from "./designFontResourcePool";
import { createDesignFrameHtml } from "../design/designRuntime";

test("frames share font preparation, CSS revisions invalidate it, and portable exports keep embedded bytes", async () => {
  let digests = 0;
  const pool = new DesignFontResourcePool("http://127.0.0.1:4317/api/projects/test/design/font", async value => { digests++; return createHash("sha256").update(value).digest("hex"); });
  const dataUrl = "data:font/woff2;base64,AAECAw==";
  const source = '<x-dc><helmet><link rel="stylesheet" href="assets/fonts.css"></helmet><p>Text</p></x-dc>';
  const files = { "Main.dc.html": source, "assets/fonts.css": `@font-face{font-family:Local;src:url("${dataUrl}")}` };
  const results = await Promise.all(Array.from({ length: 10 }, () => pool.prepare({ ...files })));
  assert.equal(digests, 1);
  assert.ok(results.every(result => result["assets/fonts.css"] === results[0]["assets/fonts.css"]));
  assert.ok(results[0]["assets/fonts.css"].includes("?file=assets%2Ffonts.css&index=0&sha="));
  assert.equal(results[0]["assets/fonts.css"].includes(dataUrl), false);
  assert.equal(files["assets/fonts.css"].includes(dataUrl), true);
  assert.ok(createDesignFrameHtml(source, { files, boardId: "Main.dc.html", channel: "export", editToken: "export", editing: false, standalone: true }).includes(dataUrl));
  const changed = await pool.prepare({ ...files, "assets/fonts.css": files["assets/fonts.css"].replace("AAECAw==", "BAUGBw==") });
  assert.equal(digests, 2);
  assert.notEqual(changed["assets/fonts.css"], results[0]["assets/fonts.css"]);
  const plain = { "plain.css": "p{color:red}" };
  assert.equal(pool.prepare(plain), plain);
  pool.clear(); await pool.prepare(files); assert.equal(digests, 3);
});

test("frames get their fonts from the host: faces point at the endpoint and each font is read once", async () => {
  const endpoint = "http://127.0.0.1:4317/api/projects/test/design/font";
  const pool = new DesignFontResourcePool(endpoint, async value => createHash("sha256").update(value).digest("hex"));
  const css = '@font-face{font-family:"Geist";src:url("data:font/woff2;base64,AAECAw==");font-weight:100 900;font-display:block}'
    + '@font-face { font-family: Icons; src: url("data:font/otf;base64,BAUGBw==") format("opentype"); }'
    + '@font-face{font-family:Remote;src:url("https://example.com/remote.woff2")}';
  const files = await pool.prepare({ "fonts.css": css, "Main.dc.html": "<x-dc></x-dc>" });
  const faces = pool.faces(files);
  assert.deepEqual(faces.map(face => [face.family, face.weight, face.style]), [["Geist", "100 900", "normal"], ["Icons", "normal", "normal"]]);
  assert.ok(faces.every(face => face.url.startsWith(`${endpoint}?file=fonts.css&index=`)));
  assert.equal(pool.faces(files), faces);
  let loads = 0;
  const load = async () => { loads++; return new Response(new Uint8Array([1, 2, 3])); };
  const blobs = await Promise.all(Array.from({ length: 5 }, () => pool.read(faces[0].url, load)));
  assert.equal(loads, 1);
  assert.ok(blobs.every(blob => blob === blobs[0]));
  const failed = () => Promise.resolve(new Response(null, { status: 404 }));
  await assert.rejects(pool.read(faces[1].url, failed));
  await pool.read(faces[1].url, load);
  assert.equal(loads, 2);
});

test("fonts named by a project path are read by the host too, relative to the board or to their stylesheet", () => {
  const pool = new DesignFontResourcePool("http://127.0.0.1:4317/api/projects/test/design/font");
  const base = "http://127.0.0.1:4317/api/projects/test/design/resource/";
  const source = '<x-dc><helmet><style>@font-face{font-family:"CupertinoIcons";src:url("assets/CupertinoIcons.ttf") format("truetype");font-display:block}'
    + '@font-face{font-family:Embedded;src:url("data:font/otf;base64,AAEC")}@font-face{font-family:Remote;src:url("https://example.com/r.woff2")}</style></helmet></x-dc>';
  const files = { "Main.dc.html": source, "app-fonts.css": '@font-face{font-family:Geist;src:url("assets/Geist.ttf");font-weight:100 900}',
    "styles/nested.css": "@font-face{font-family:Nested;src:url('../fonts/N.woff2')}" };
  const faces = pool.localFaces(files, source, base);
  assert.deepEqual(faces.map(face => [face.family, face.url, face.weight]), [
    ["CupertinoIcons", `${base}assets/CupertinoIcons.ttf`, "normal"],
    ["Geist", `${base}assets/Geist.ttf`, "100 900"],
    ["Nested", `${base}fonts/N.woff2`, "normal"],
  ]);
  assert.deepEqual(pool.localFaces(files, "<x-dc></x-dc>", base).map(face => face.family), ["Geist", "Nested"]);
});
