import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { transform } from "esbuild";
const require = createRequire(import.meta.url);
let runtime: Promise<string> | undefined;
function reactRuntime() {
  return (runtime ??= Promise.all([
    readFile(
      join(
        dirname(require.resolve("react/package.json")),
        "umd/react.production.min.js",
      ),
      "utf8",
    ),
    readFile(
      join(
        dirname(require.resolve("react-dom/package.json")),
        "umd/react-dom.production.min.js",
      ),
      "utf8",
    ),
  ]).then((parts) => parts.join("\n").replace(/<\/script/gi, "<\\/script")));
}
export async function systemPreviewHtml(source: string, theme: string) {
  const chunks = [
    ...source.matchAll(
      /<script\b([^>]*)type=["']text\/babel["']([^>]*)>([\s\S]*?)<\/script>/gi,
    ),
  ];
  for (const chunk of chunks) {
    if (/\bsrc=/.test(chunk[1] + chunk[2]))
      source = source.replace(
        chunk[0],
        chunk[0].replace(/type=["']text\/babel["']/i, 'type="text/javascript"'),
      );
    else {
      const js = await transform(chunk[3], { loader: "jsx", target: "es2022" });
      source = source.replace(
        chunk[0],
        `<script>${js.code.replace(/<\/script/gi, "<\\/script")}</script>`,
      );
    }
  }
  const injected = `<script>${await reactRuntime()}</script>`;
  source = source.replace(
    /<html([^>]*)>/i,
    (_match, attributes: string) =>
      `<html${attributes.replace(/\sdata-theme=["'][^"']*["']/gi, "")} data-theme="${/^[\w-]+$/.test(theme) ? theme : "light"}">`,
  );
  return /<head\b/i.test(source)
    ? source.replace(/<head([^>]*)>/i, `<head$1>${injected}`)
    : `<!doctype html><html data-theme="light"><head>${injected}</head><body>${source}</body></html>`;
}
export const SYSTEM_PREVIEW_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
