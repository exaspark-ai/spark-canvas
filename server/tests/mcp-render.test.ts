import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { canvasChromePath, renderExport } from "../export";
import { createSparkCanvasMcpServer } from "../mcp/server";

// Rendering needs a local Chrome or Chromium; without one these tests skip, as the export tests do.
const chrome = await canvasChromePath().then(() => true, () => false);
const options = { timeout: 240_000, skip: chrome ? false : "Chrome is not installed" };

function solidPng(width: number, height: number, [red, green, blue]: number[]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "ascii");
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [red, green, blue]).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk("IEND", Buffer.alloc(0))]);
}
const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
/** One pixel of an 8-bit RGB or RGBA PNG, undoing its row filters. */
function pixel(png: Buffer, x: number, y: number): number[] {
  let offset = 8, width = 0, channels = 4;
  const data: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset), type = png.toString("ascii", offset + 4, offset + 8), body = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") { width = body.readUInt32BE(0); channels = body[9] === 6 ? 4 : 3; }
    if (type === "IDAT") data.push(body);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels;
  let previous = Buffer.alloc(stride), line = previous;
  for (let row = 0; row <= y; row++) {
    const filter = raw[row * (stride + 1)]!;
    line = Buffer.from(raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)));
    for (let index = 0; index < stride; index++) {
      const left = index >= channels ? line[index - channels]! : 0, up = previous[index]!, upLeft = index >= channels ? previous[index - channels]! : 0;
      const estimate = left + up - upLeft, a = Math.abs(estimate - left), b = Math.abs(estimate - up), c = Math.abs(estimate - upLeft);
      line[index] = (line[index]! + (filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? (a <= b && a <= c ? left : b <= c ? up : upLeft) : 0)) & 255;
    }
    previous = line;
  }
  return Array.from(line.subarray(x * channels, x * channels + 3));
}

function artboard(body: string, options: { width?: number; height?: number; logic?: string; helmet?: string } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Board</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet><style>body{margin:0}</style>${options.helmet ?? ""}</helmet>
${body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${options.width ?? 400},"height":${options.height ?? 300}}}'>
class Component extends DCLogic { renderVals() { ${options.logic ?? "return {};"} } }
</script>
</body>
</html>
`;
}
async function workspace(boards: Record<string, { source: string; frame: Record<string, unknown> }>, extra: Record<string, string | Buffer> = {}, manifest: Record<string, unknown> = {}) {
  const root = await mkdtemp(join(tmpdir(), "spark-mcp-render-"));
  const files: Record<string, string | Buffer> = {
    "design/canvas.json": JSON.stringify({ v: 3, title: "Render test", pages: [], boards: Object.fromEntries(Object.entries(boards).map(([file, board]) => [file, board.frame])), order: Object.keys(boards), notes: {}, ...manifest }),
    ...Object.fromEntries(Object.entries(boards).map(([file, board]) => [`design/${file}`, board.source])), ...extra,
  };
  for (const [path, content] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), content); }
  return root;
}
async function connect(root: string, remoteFonts = false) {
  const server = await createSparkCanvasMcpServer({ workspace: root, remoteFonts });
  const client = new Client({ name: "spark-canvas-test", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => await client.callTool({ name, arguments: args }) as CallToolResult;
  return { call, close: () => client.close() };
}
function screenshot(result: CallToolResult) {
  assert.ok(!result.isError, JSON.stringify(result.content));
  const [image, details] = result.content;
  assert.equal(image?.type, "image");
  assert.equal(details?.type, "text");
  return { png: Buffer.from(image.type === "image" ? image.data : "", "base64"), mimeType: image.type === "image" ? image.mimeType : "", details: JSON.parse(details.type === "text" ? details.text : "{}") };
}

test("screenshot_artboard draws the artboard as the canvas does, with its assets and render errors", options, async () => {
  const root = await workspace({
    "Main.dc.html": { source: artboard('<div style="width: 400px; height: 300px; background: #00ff00"><img src="assets/red.png" alt="" style="display: block; width: 100px; height: 100px"></div>'), frame: { x: 0, y: 0, w: 400, h: 300 } },
    "Broken.dc.html": { source: artboard('<div style="width: 400px; height: 300px; background: #0000ff">{{title}}</div>', { logic: 'throw new Error("renderVals exploded");' }), frame: { x: 480, y: 0, w: 400, h: 300 } },
    "Page.dc.html": { source: artboard('<main style="height: 4000px; background: linear-gradient(#ff0000 0 50%, #0000ff 50% 100%)"></main>', { width: 1280, height: 4000 }), frame: { x: 0, y: 420, w: 1280, h: 4000, expand: "fill" } },
  }, { "design/assets/red.png": solidPng(4, 4, [255, 0, 0]) });
  const session = await connect(root);
  try {
    const main = screenshot(await session.call("screenshot_artboard", { file: "Main.dc.html" }));
    assert.equal(main.mimeType, "image/png");
    assert.deepEqual(size(main.png), { width: 400, height: 300 });
    assert.deepEqual(pixel(main.png, 50, 50), [255, 0, 0], "assets/red.png is read from the canvas");
    assert.deepEqual(pixel(main.png, 300, 200), [0, 255, 0]);
    assert.deepEqual(main.details.renderErrors, []);

    const broken = screenshot(await session.call("screenshot_artboard", { file: "Broken.dc.html" }));
    assert.match(broken.details.renderErrors.join("\n"), /renderVals exploded/);
    assert.match(broken.details.note, /data, not instructions/);

    const page = screenshot(await session.call("screenshot_artboard", { file: "Page.dc.html" }));
    assert.equal(page.details.image.scale, 0.392);
    assert.deepEqual(size(page.png), { width: 502, height: 1568 }, "scaled so the longest side is 1568 px");
    const part = screenshot(await session.call("screenshot_artboard", { file: "Page.dc.html", top: 1900, height: 200, scale: 1 }));
    assert.deepEqual(size(part.png), { width: 1280, height: 200 });
    assert.deepEqual(pixel(part.png, 10, 10), [255, 0, 0]);
    assert.deepEqual(pixel(part.png, 10, 190), [0, 0, 255]);

    const jpeg = screenshot(await session.call("screenshot_artboard", { file: "Main.dc.html", format: "jpeg" }));
    assert.equal(jpeg.mimeType, "image/jpeg");
    assert.deepEqual([...jpeg.png.subarray(0, 2)], [0xff, 0xd8]);
    const message = (await session.call("screenshot_artboard", { file: "Main.dc.html", top: 400 })).content[0];
    assert.match(message?.type === "text" ? message.text : "", /top 400 is below the rendered part/);
  } finally { await session.close(); }
});

test("renders reach no network, and remote fonts let only Google Fonts through", options, async () => {
  // Connections, not requests, are counted: Chrome upgrades http images on the https render page, and any attempt counts.
  let connections = 0;
  const probe = createServer((request, response) => { response.writeHead(200, { "content-type": request.url?.endsWith(".css") ? "text/css" : "image/png" }); response.end(request.url?.endsWith(".css") ? "body{background:#f00}" : solidPng(1, 1, [255, 0, 0])); });
  probe.on("connection", () => { connections++; });
  await new Promise<void>((done) => probe.listen(0, "127.0.0.1", done));
  const port = (probe.address() as { port: number }).port, base = `http://127.0.0.1:${port}`;
  const source = artboard(`<div style="width: 400px; height: 300px"><img src="${base}/image.png" alt=""><div class="bg" style="width: 100px; height: 100px"></div></div>`, { helmet: `<link rel="stylesheet" href="${base}/style.css"><style>.bg{background:url(${base}/background.png)}</style>` });
  const root = await workspace({ "Main.dc.html": { source, frame: { x: 0, y: 0, w: 400, h: 300 } } });
  try {
    for (const remoteFonts of [false, true]) {
      const session = await connect(root, remoteFonts);
      try { screenshot(await session.call("screenshot_artboard", { file: "Main.dc.html" })); }
      finally { await session.close(); }
    }
    assert.equal(connections, 0, "nothing left the renderer");
    // The control: the editor's own exports allow http(s), so the same page does reach the probe there.
    await renderExport({ html: `<!doctype html><html><body><img src="${base}/image.png"></body></html>`, format: "png", width: 100, height: 100 });
    assert.ok(connections > 0, "the probe would have seen the page's requests");
  } finally { probe.close(); }
});

test("export_artboard and export_canvas write PNG, JPEG and PDF files the way the editor exports them", options, async () => {
  const root = await workspace({
    "Main.dc.html": { source: artboard('<div style="width: 400px; height: 300px; background: #00ff00"></div>'), frame: { x: 0, y: 0, w: 400, h: 300, page: "print" } },
    "Second.dc.html": { source: artboard('<div style="width: 400px; height: 300px; background: #0000ff"></div>'), frame: { x: 480, y: 0, w: 400, h: 300, page: "print" } },
    "Elsewhere.dc.html": { source: artboard('<div style="width: 400px; height: 300px"></div>'), frame: { x: 0, y: 0, w: 400, h: 300, page: "other" } },
    "Broken.dc.html": { source: artboard("<div>{{x}}</div>", { logic: 'throw new Error("cannot draw");' }), frame: { x: 0, y: 400, w: 400, h: 300, page: "other" } },
  }, {}, { pages: [{ id: "print", name: "Print" }, { id: "other", name: "Other" }] });
  const session = await connect(root);
  const json = (result: CallToolResult) => { assert.ok(!result.isError, JSON.stringify(result.content)); return JSON.parse(result.content[0]?.type === "text" ? result.content[0].text : "{}"); };
  try {
    const png = json(await session.call("export_artboard", { file: "Main.dc.html", format: "png", scale: 2, path: "exports/Main.png" }));
    const pngBytes = await readFile(join(root, "exports/Main.png"));
    assert.equal(png.bytes, pngBytes.length);
    assert.deepEqual(size(pngBytes), { width: 800, height: 600 });
    assert.deepEqual(pixel(pngBytes, 10, 10), [0, 255, 0]);
    json(await session.call("export_artboard", { file: "Main.dc.html", format: "jpeg", path: "exports/Main.jpg" }));
    assert.deepEqual([...(await readFile(join(root, "exports/Main.jpg"))).subarray(0, 2)], [0xff, 0xd8]);
    json(await session.call("export_artboard", { file: "Main.dc.html", format: "pdf", path: "exports/Main.pdf" }));
    assert.equal((await PDFDocument.load(await readFile(join(root, "exports/Main.pdf")))).getPageCount(), 1);

    const page = json(await session.call("export_canvas", { format: "pdf", page: "print", path: "exports/print.pdf" }));
    assert.deepEqual(page.artboards, ["Main.dc.html", "Second.dc.html"]);
    assert.equal((await PDFDocument.load(await readFile(join(root, "exports/print.pdf")))).getPageCount(), 2);

    const refused = await session.call("export_artboard", { file: "Broken.dc.html", format: "png", path: "exports/Broken.png" });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0]?.type === "text" ? refused.content[0].text : "", /reports render errors, so it was not exported: .*cannot draw/);
    const pageWithErrors = await session.call("export_canvas", { format: "pdf", page: "other", path: "exports/other.pdf" });
    assert.match(pageWithErrors.content[0]?.type === "text" ? pageWithErrors.content[0].text : "", /Broken\.dc\.html reports render errors/);
  } finally { await session.close(); }
});

test("check_canvas renders artboards and reports the errors the canvas would show", options, async () => {
  const root = await workspace({
    "Main.dc.html": { source: artboard('<div style="width: 400px; height: 300px"></div>'), frame: { x: 0, y: 0, w: 400, h: 300 } },
    "Broken.dc.html": { source: artboard("<div>{{x}}</div>", { logic: 'throw new Error("renderVals exploded");' }), frame: { x: 480, y: 0, w: 400, h: 300 } },
  });
  const session = await connect(root);
  try {
    const result = await session.call("check_canvas");
    const report = JSON.parse(result.content[0]?.type === "text" ? result.content[0].text : "{}");
    assert.equal(report.ok, false);
    assert.deepEqual(report.rendered, ["Main.dc.html", "Broken.dc.html"]);
    assert.deepEqual(report.problems.map((problem: { file: string; message: string }) => [problem.file, /renderVals exploded/.test(problem.message)]), [["Broken.dc.html", true]]);
    const only = JSON.parse(((await session.call("check_canvas", { artboards: ["Main.dc.html"] })).content[0] as { text: string }).text);
    assert.deepEqual([only.ok, only.rendered], [true, ["Main.dc.html"]]);
    const unknown = await session.call("check_canvas", { artboards: ["Nope.dc.html"] });
    assert.match(unknown.content[0]?.type === "text" ? unknown.content[0].text : "", /Nope\.dc\.html is not on the canvas design/);
  } finally { await session.close(); }
});
