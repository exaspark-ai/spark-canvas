/** Keep this helper self-contained: it also runs in the serialized iframe runtime. */
export function designLocalAssetMediaType(path: string): string | undefined {
  const mediaTypes: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    webp: "image/webp", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml", ico: "image/x-icon",
    woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf",
    // Audio and video files a design uses are served from the project too.
    mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg",
  };
  const extension = path.split(".").at(-1)?.toLowerCase() ?? "";
  return Object.hasOwn(mediaTypes, extension) ? mediaTypes[extension] : undefined;
}

/** Resolve a design-relative image, font or media file without expanding the design/assets namespace.
 * The isolated runtime supplies its serialized MIME helper explicitly. */
export function resolveDesignLocalAsset(file: string, reference: string, mediaType = designLocalAssetMediaType): string | undefined {
  if (!reference || /[\\%?#\u0000-\u001f\u007f]/.test(reference) || /^[a-z][a-z0-9+.-]*:/i.test(reference) || reference.startsWith("//")) return undefined;
  const parts = reference.startsWith("/") ? [] : file.split("/").slice(0, -1);
  for (const part of reference.replace(/^\//, "").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) return undefined; parts.pop(); }
    else parts.push(part);
  }
  const resolved = parts.join("/");
  return resolved.startsWith("assets/") && mediaType(resolved) ? resolved : undefined;
}
