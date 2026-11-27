// `npm run package`: writes a source archive of the files package.json lists to releases/, refusing local or
// sensitive files such as node_modules, build output, .env files and keys.
import { lstat, readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { designFilesZip } from "../web/src/workspace/design/designEditorExports.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const packageInfo = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const files = {};
const entries = [...new Set(["package.json", "package-lock.json", "README.md", "LICENSE", ".gitignore", ...packageInfo.files])];
async function collect(path) {
  const info = await lstat(path);
  if (info.isSymbolicLink()) throw new Error("Source archives cannot contain symbolic links.");
  if (info.isDirectory()) {
    for (const entry of (await readdir(path)).sort()) await collect(join(path, entry));
    return;
  }
  const name = relative(root, path).replaceAll("\\", "/");
  if (/(^|\/)(?:node_modules|dist|releases|\.git|\.(?:spark|vv)-canvas)(?:\/|$)/.test(name) || /(^|\/)\.env(?:\.|$)|\.(?:pem|key|p12|pfx|log)$/.test(name)) throw new Error("A local or sensitive file was included in the source package.");
  // Bytes, not text: the archive also carries fonts and images.
  files[`${packageInfo.name}/${name}`] = new Uint8Array(await readFile(path));
}
for (const entry of entries) await collect(join(root, entry));
const destination = join(root, "releases", `${packageInfo.name}-${packageInfo.version}.zip`);
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, new Uint8Array(await designFilesZip(files).arrayBuffer()));
console.log(`Created releases/${packageInfo.name}-${packageInfo.version}.zip (${Object.keys(files).length} source files)`);
