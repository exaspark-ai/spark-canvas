import assert from "node:assert/strict";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import test from "node:test";
import { DESIGN_EXPORT_ASSET_BASE } from "../../web/src/workspace/core/designExportAssets";
import { canvasChromePath, renderExport, type DesignExportAssetReader } from "../export";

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

/** One pixel of an 8-bit RGB or RGBA PNG, undoing its row filters. */
function pixel(png: Buffer, x: number, y: number): number[] {
  let offset = 8, width = 0, height = 0, channels = 4;
  const data: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset), type = png.toString("ascii", offset + 4, offset + 8), body = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === "IDAT") data.push(body);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels;
  let previous = Buffer.alloc(stride), line = previous;
  for (let row = 0; row <= y && row < height; row++) {
    const filter = raw[row * (stride + 1)]!;
    line = Buffer.from(raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)));
    for (let index = 0; index < stride; index++) {
      const left = index >= channels ? line[index - channels]! : 0, up = previous[index]!, upLeft = index >= channels ? previous[index - channels]! : 0;
      line[index] = (line[index]! + (filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, upLeft) : 0)) & 255;
    }
    previous = line;
  }
  return Array.from(line.subarray(x * channels, x * channels + channels));
}
function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft, a = Math.abs(estimate - left), b = Math.abs(estimate - up), c = Math.abs(estimate - upLeft);
  return a <= b && a <= c ? left : b <= c ? up : upLeft;
}

test("a raster export loads the design's assets through the server, and only those", { timeout: 60_000 }, async t => {
  try { await canvasChromePath(); } catch { t.skip("Chrome is not installed"); return; }
  const requested: string[] = [];
  const readAsset: DesignExportAssetReader = async path => {
    requested.push(path);
    if (path === "assets/red.png") return { bytes: solidPng(4, 4, [255, 0, 0]), mediaType: "image/png" };
    throw new Error("Design asset not found.");
  };
  const page = (source: string) => `<!doctype html><html><body style="margin:0;background:#00f"><img src="${source}" style="display:block;width:100px;height:100px"></body></html>`;
  const render = async (html: string) => {
    const { dataUrl } = await renderExport({ html, format: "png", width: 100, height: 100, scale: 1 }, readAsset);
    return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  };
  assert.deepEqual(pixel(await render(page(`${DESIGN_EXPORT_ASSET_BASE}assets/red.png`)), 50, 50).slice(0, 3), [255, 0, 0], "the asset is drawn");
  assert.deepEqual(requested, ["assets/red.png"]);
  assert.deepEqual(pixel(await render(page(`${DESIGN_EXPORT_ASSET_BASE}assets/missing.png`)), 50, 50).slice(0, 3), [0, 0, 255], "a file that is not there is just missing");
  assert.deepEqual(requested, ["assets/red.png", "assets/missing.png"]);
  requested.length = 0;
  const without = await renderExport({ html: page(`${DESIGN_EXPORT_ASSET_BASE}assets/red.png`), format: "png", width: 100, height: 100, scale: 1 });
  assert.deepEqual(pixel(Buffer.from(without.dataUrl.slice(without.dataUrl.indexOf(",") + 1), "base64"), 50, 50).slice(0, 3), [0, 0, 255], "without a reader the address is not served");
  assert.deepEqual(requested, []);
});
