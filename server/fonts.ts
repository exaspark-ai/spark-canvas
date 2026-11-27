import { createHash } from "node:crypto";
import { isSparkDesignCanvasResourcePath } from "../packages/contracts/src/index";
import { embeddedDesignFonts } from "../web/src/workspace/core/designFontData";
import { DesignCanvasDocumentError } from "./src/design/canvas-document";

interface Font { bytes: Buffer; mediaType: string }
/** Only embedded font bytes from an authorized design CSS file are exposed. */
export function createDesignFontReader(read: (path: string) => Promise<string | undefined>, maximumBytes = 32 * 1024 * 1024) {
  const cache = new Map<string, Font>();
  const loading = new Map<string, Promise<Font>>();
  let bytes = 0;
  return async (file: string, index: string, sha: string): Promise<Font> => {
    if (!isSparkDesignCanvasResourcePath(file) || !file.endsWith(".css") || !/^(0|[1-9]\d{0,2})$/.test(index) || !/^[a-f0-9]{64}$/.test(sha)) throw new DesignCanvasDocumentError("Invalid font reference.");
    const key = `${file}:${index}:${sha}`, cached = cache.get(key);
    if (cached) { cache.delete(key); cache.set(key, cached); return cached; }
    const pending = loading.get(key);
    if (pending) return pending;
    const operation = (async () => {
      const css = await read(`design/${file}`);
      const font = css === undefined ? undefined : embeddedDesignFonts(css)[Number(index)];
      if (!font || createHash("sha256").update(font.dataUrl).digest("hex") !== sha) throw new DesignCanvasDocumentError("The font source changed. Reload the artboard.");
      const [header, encoded] = font.dataUrl.split(",");
      const value = { bytes: Buffer.from(encoded, "base64"), mediaType: header.slice(5).split(";")[0].toLowerCase() };
      if (value.bytes.length > maximumBytes) throw new DesignCanvasDocumentError("The font exceeds the preview budget.");
      for (const [oldKey, old] of cache) { if (bytes + value.bytes.length <= maximumBytes) break; bytes -= old.bytes.length; cache.delete(oldKey); }
      cache.set(key, value); bytes += value.bytes.length;
      return value;
    })();
    loading.set(key, operation);
    try { return await operation; } finally { loading.delete(key); }
  };
}
