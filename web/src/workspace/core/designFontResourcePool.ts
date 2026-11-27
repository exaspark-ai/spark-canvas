import { embeddedDesignFonts } from "./designFontData";

type PreparedFiles = Record<string, string> | Promise<Record<string, string>>;
export interface DesignFontFace { family: string; weight: string; style: string; unicodeRange: string; url: string }
type Digest = (value: string) => Promise<string>;
const digestFont: Digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, "0")).join("");

/** Preview-only projection. Original sources (and portable exports) retain data fonts. */
export class DesignFontResourcePool {
  private styles = new Map<string, { source: string; prepared: string | Promise<string> }>();
  private documents = new WeakMap<Record<string, string>, PreparedFiles>();
  private faceLists = new WeakMap<Record<string, string>, DesignFontFace[]>();
  private localLists = new WeakMap<Record<string, string>, DesignFontFace[]>();
  private bytes = new Map<string, Promise<Blob>>();
  constructor(private readonly endpoint: string, private readonly digest: Digest = digestFont) {}

  prepare(files: Record<string, string>): PreparedFiles {
    const cached = this.documents.get(files);
    if (cached) return cached;
    const styles = Object.entries(files).filter(([file]) => file.endsWith(".css")).map(([file, source]) => [file, this.stylesheet(file, source)] as const);
    const pending = styles.some(([, value]) => typeof value !== "string");
    const result = pending ? Promise.all(styles.map(async ([file, value]) => [file, await value] as const)).then(resolved => ({ ...files, ...Object.fromEntries(resolved) })) : files;
    this.documents.set(files, result);
    return result;
  }

  clear(): void { this.styles.clear(); this.documents = new WeakMap(); this.faceLists = new WeakMap(); this.localLists = new WeakMap(); this.bytes.clear(); }

  /** The faces of prepared files that point at this pool's endpoint. Frames are sandboxed documents with an opaque
   * origin, and some hosts (embedded browsers) refuse their requests to this server even though CORS allows them,
   * so the host reads each font once (`read`) and hands every frame the same Blob to register itself. */
  faces(files: Record<string, string>): DesignFontFace[] {
    const cached = this.faceLists.get(files);
    if (cached) return cached;
    const faces: DesignFontFace[] = [], prefix = `${this.endpoint}?`;
    for (const [file, source] of Object.entries(files)) {
      if (!file.endsWith(".css") || !source.includes(prefix)) continue;
      faces.push(...fontFaceRules(source).filter(face => face.url.startsWith(prefix)));
    }
    this.faceLists.set(files, faces);
    return faces;
  }

  /** Faces named by a project path instead, such as `assets/CupertinoIcons.ttf` in a board's own <style> or in a
   * stylesheet it links. The frame resolves those against `base` (the resource endpoint) and is refused the same
   * way, so the host reads them too. Paths in a stylesheet are relative to that stylesheet. */
  localFaces(files: Record<string, string>, source: string, base: string): DesignFontFace[] {
    let sheets = this.localLists.get(files);
    if (!sheets) {
      sheets = Object.entries(files).filter(([file]) => file.endsWith(".css"))
        .flatMap(([file, css]) => localOnly(fontFaceRules(css), new URL(file, base).href));
      this.localLists.set(files, sheets);
    }
    const seen = new Set<string>(), faces: DesignFontFace[] = [];
    for (const face of [...localOnly(fontFaceRules(source), base), ...sheets])
      if (!seen.has(face.family + "\n" + face.url)) { seen.add(face.family + "\n" + face.url); faces.push(face); }
    return faces;
  }

  read(url: string, load: (url: string) => Promise<Response> = fetch): Promise<Blob> {
    let bytes = this.bytes.get(url);
    if (!bytes) {
      bytes = load(url).then(response => { if (!response.ok) throw new Error(`Font ${response.status}`); return response.blob(); });
      bytes.catch(() => this.bytes.delete(url));
      this.bytes.set(url, bytes);
    }
    return bytes;
  }

  private stylesheet(file: string, source: string): string | Promise<string> {
    const cached = this.styles.get(file);
    if (cached?.source === source) return cached.prepared;
    const fonts = embeddedDesignFonts(source);
    const prepared = fonts.length ? Promise.all(fonts.map(font => this.digest(font.dataUrl))).then(hashes => {
      let output = "", offset = 0;
      fonts.forEach((font, index) => {
        const query = new URLSearchParams({ file, index: String(index), sha: hashes[index] });
        output += source.slice(offset, font.offset) + `${this.endpoint}?${query}`;
        offset = font.offset + font.dataUrl.length;
      });
      return output + source.slice(offset);
    }) : source;
    this.styles.set(file, { source, prepared });
    return prepared;
  }
}

function fontFaceRules(css: string): DesignFontFace[] {
  const faces: DesignFontFace[] = [];
  for (const [, block] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const value = (name: string) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(block)?.[1].trim() ?? "";
    const url = /url\(\s*["']?([^"')]+)/.exec(value("src"))?.[1];
    if (url) faces.push({ family: value("font-family").replace(/^["']|["']$/g, ""), weight: value("font-weight") || "normal", style: value("font-style") || "normal", unicodeRange: value("unicode-range"), url });
  }
  return faces;
}

/** Project paths only: data, blob, absolute and root-relative URLs are left to the frame. */
function localOnly(faces: DesignFontFace[], base: string): DesignFontFace[] {
  return faces.filter(face => face.family && !/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(face.url)).map(face => ({ ...face, url: new URL(face.url, base).href }));
}
