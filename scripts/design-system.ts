// The design-system CLI (`npm run design-system -- <command>`): list, create, import, check, compile, preview, apply
// and export a workspace's design systems through the same store as the workbench. See docs/design-systems.md.
import { parseArgs } from "node:util";
import { readFile, readdir, lstat, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { createCanvasFilesystem } from "../server/filesystem";
import {
  createDesignSystemStore,
  type SystemUpload,
} from "../server/design-systems";
import {
  designSystemStarter,
  isSparkSystemFile,
  isSparkSystemTextFile,
} from "@spark-canvas/contracts";
import { readDesignCanvas } from "../server/src/design/canvas-document";
import { designFilesZip } from "../web/src/workspace/design/designEditorExports";
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    workspace: { type: "string" },
    id: { type: "string" },
    name: { type: "string" },
    from: { type: "string" },
    out: { type: "string" },
    starter: { type: "string" },
    help: { type: "boolean" },
  },
});
const usage =
  "design-system <list|create|import|check|compile|preview|apply|export> --workspace /path/to/workspace --id my-system\nImport: --from /path/to/unpacked/system\nExport: --out /path/to/system.zip\nApply optional: --starter components/Button/preview.html";
if (values.help) {
  console.log(usage);
  process.exit(0);
}
try {
  if (!values.workspace) throw new Error("Specify --workspace explicitly.");
  const fs = await createCanvasFilesystem(values.workspace),
    store = createDesignSystemStore(fs),
    command = positionals[0],
    id = values.id;
  if (command === "list")
    console.log(JSON.stringify(await store.list(), null, 2));
  else {
    if (!id) throw new Error("Specify --id.");
    if (command === "create") {
      const doc = await store.write(
        id,
        null,
        designSystemStarter(values.name ?? id),
      );
      console.log(
        JSON.stringify(await store.compile(id, doc.revision), null, 2),
      );
    } else if (command === "import") {
      if (!values.from) throw new Error("Specify --from.");
      const source = resolve(values.from),
        files: SystemUpload[] = [];
      let bytes = 0;
      async function collect(folder: string, depth = 0) {
        if (depth > 12)
          throw new Error("Package folders are too deeply nested.");
        for (const item of await readdir(join(source, folder), {
          withFileTypes: true,
        })) {
          if (
            item.name.startsWith(".") ||
            ["node_modules", "dist", "build"].includes(item.name)
          )
            continue;
          const path = folder ? `${folder}/${item.name}` : item.name;
          if (item.isSymbolicLink())
            throw new Error("Package symlinks are not supported.");
          if (item.isDirectory()) await collect(path, depth + 1);
          else {
            if (!isSparkSystemFile(path))
              throw new Error(`Unsupported resource: ${path}`);
            const info = await lstat(join(source, path));
            bytes += info.size;
            if (bytes > 12 * 1024 * 1024 || files.length >= 1500)
              throw new Error("Import at most 12 MiB and 1,500 files.");
            const contents = await readFile(join(source, path));
            files.push({
              path,
              content: contents.toString(
                isSparkSystemTextFile(path) ? "utf8" : "base64",
              ),
              encoding: isSparkSystemTextFile(path) ? "utf8" : "base64",
            });
          }
        }
      }
      await collect("");
      console.log(JSON.stringify(await store.write(id, null, files), null, 2));
    } else if (command === "compile") {
      const doc = await store.read(id);
      console.log(
        JSON.stringify(await store.compile(id, doc.revision), null, 2),
      );
    } else if (command === "check") {
      const doc = await store.read(id);
      const issues = [...doc.warnings];
      for (const f of doc.files.filter((f) => /\.(jsx|tsx)$/.test(f.path))) {
        const prefix = f.path.replace(/\.(jsx|tsx)$/, "");
        if (!doc.files.some((f) => f.path === `${prefix}.d.ts`))
          issues.push(`${f.path}: add the props contract .d.ts`);
        if (!doc.files.some((f) => f.path === `${prefix}.prompt.md`))
          issues.push(`${f.path}: add usage notes .prompt.md`);
      }
      console.log(
        JSON.stringify(
          {
            id: doc.id,
            files: doc.files.length,
            components: doc.components.length,
            issues,
          },
          null,
          2,
        ),
      );
      if (issues.length) process.exitCode = 1;
    } else if (command === "preview") {
      const doc = await store.read(id);
      const escape = (value: string) =>
        value.replace(
          /[&<>"']/g,
          (c) =>
            ({
              "&": "&amp;",
              "<": "&lt;",
              ">": "&gt;",
              '"': "&quot;",
              "'": "&#39;",
            })[c]!,
        );
      const source = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="tokens.css"><style>body{background:var(--surface);color:var(--ink);font-family:var(--font-sans);padding:32px;max-width:1100px;margin:auto}section{border:1px solid var(--line);border-radius:16px;margin:24px 0;overflow:hidden}h2{padding:16px;font-size:18px}iframe{width:100%;border:0}pre{white-space:pre-wrap;padding:20px;line-height:1.6}</style></head><body><h1>${escape(doc.name)}</h1><pre>${escape(doc.readme)}</pre>${doc.components.map((c) => `<section><h2>${escape(c.name)}</h2><iframe title="${escape(c.name)}" sandbox="allow-scripts" src="${escape(c.preview)}" height="${Math.min(600, c.height)}"></iframe></section>`).join("\n")}</body></html>`;
      await store.write(id, doc.revision, [
        { path: "preview.html", content: source },
      ]);
      console.log(
        `Saved design/ds/${id}/preview.html. Open it in the workbench Files section.`,
      );
    } else if (command === "apply") {
      const canvas = await readDesignCanvas(fs.read);
      const result = await store.bind(id, canvas.revision, values.starter);
      console.log(
        JSON.stringify({
          revision: result.canvas.revision,
          board: result.boardFile ?? null,
        }),
      );
    } else if (command === "export") {
      if (!values.out) throw new Error("Specify --out.");
      const doc = await store.read(id),
        files: Record<string, Uint8Array<ArrayBuffer>> = {};
      for (const f of doc.files)
        files[`${id}/${f.path}`] = new Uint8Array(
          await store.resource(id, f.path),
        );
      await writeFile(
        resolve(values.out),
        new Uint8Array(await designFilesZip(files).arrayBuffer()),
      );
      console.log(`Exported ${doc.files.length} files.`);
    } else throw new Error(usage);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
