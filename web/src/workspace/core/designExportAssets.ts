import { resolveDesignLocalAsset } from "./designLocalAsset";

/**
 * Where a PNG, JPEG or PDF export finds the `assets/…` files a board refers to. The renderer has no route to the
 * local server of its own, so the server answers requests under this address from the design's `assets/` directory.
 */
export const DESIGN_EXPORT_ASSET_BASE = "https://spark-canvas-export.invalid/resource/";

const ending = /["'`()<>{}=,;|\\\n\r\t]/;
const extension = /\.(?:png|jpe?g|gif|webp|avif|bmp|svg|ico|woff2?|ttf|otf|mp4|webm|mp3|wav|ogg)(?![A-Za-z0-9_])/i;

/**
 * The `assets/…` images, fonts and media that design files refer to, as paths under the design directory, sorted.
 * Any text that reaches `assets/…` and ends in a known file type counts, wherever it sits (an attribute, `url(…)`, a
 * script or a note), and is resolved relative to the file that holds it exactly as the preview resolves it. Reading
 * around each `assets/` keeps a long data URI or an apostrophe in the copy from hiding a reference. Whether a file is
 * really there is for the caller to find out.
 */
export function designLocalAssetPaths(files: Readonly<Record<string, string>>): string[] {
  const found = new Set<string>();
  for (const [file, source] of Object.entries(files)) {
    for (let at = source.indexOf("assets/"); at >= 0; at = source.indexOf("assets/", at + 7)) {
      let start = at, end = at + 7;
      while (start > 0 && at - start < 200 && /[\w~%./-]/.test(source[start - 1]!)) start--;
      while (end < source.length && end - at < 300 && !ending.test(source[end]!)) end++;
      const tail = source.slice(at, end), known = extension.exec(tail);
      if (!known) continue;
      const path = resolveDesignLocalAsset(file, source.slice(start, at) + tail.slice(0, known.index + known[0].length));
      if (path) found.add(path);
    }
  }
  return [...found].sort();
}

/**
 * What a preview embeds for a local asset: only a `data:` URI of an image, font, video or audio, under a path the preview
 * can ask for and that its files refer to, so one shared map can serve every preview of an archive.
 */
export function designEmbeddedAssets(assets: Readonly<Record<string, unknown>> | undefined, referenced?: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const path of referenced ?? Object.keys(assets ?? {})) {
    const value = assets && Object.prototype.hasOwnProperty.call(assets, path) ? assets[path] : undefined;
    if (typeof value === "string" && resolveDesignLocalAsset("canvas.json", path) === path && /^data:(?:image|font|video|audio)\/[a-z0-9.+-]+;base64,[a-z0-9+/]*={0,2}$/i.test(value)) result[path] = value;
  }
  return result;
}
