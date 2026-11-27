import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile, symlink, rename, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Script, createContext } from "node:vm";
import {
  compileSystemCss,
  designSystemStarter,
  normalizeSystemTokens,
} from "@spark-canvas/contracts";
import { createCanvasFilesystem } from "../filesystem";
import { createDesignSystemStore } from "../design-systems";
import {
  DesignCanvasConflictError,
  readDesignCanvas,
} from "../src/design/canvas-document";
import {
  readDesignTokenSystems,
  designTokenCss,
} from "../../web/src/workspace/design/designSystemTokens";
async function fixture(
  run: (
    root: string,
    fs: Awaited<ReturnType<typeof createCanvasFilesystem>>,
    store: ReturnType<typeof createDesignSystemStore>,
  ) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "spark-design-system-"));
  try {
    const fs = await createCanvasFilesystem(root);
    await run(root, fs, createDesignSystemStore(fs));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
test("structured tokens retain extensions, resolve themes and aliases, and emit every semantic category", () => {
  const token = normalizeSystemTokens({
    ...JSON.parse(designSystemStarter("Ember")[0].content),
    extension: { keep: true },
  });
  token.color.tokens.push({
    name: "link",
    value: { light: "{accent}", dark: "{accent}" },
  });
  const css = compileSystemCss(token);
  assert.match(css, /--link:#2f6fe4/);
  assert.match(css, /--link:#75a4f9/);
  assert.match(css, /--space-medium:16px/);
  assert.match(css, /--body-size:15px/);
  assert.match(css, /--leading-normal:1.5/);
  assert.deepEqual(token.extension, { keep: true });
  token.color.tokens.push({ name: "loop", value: "{loop}" });
  assert.throws(() => compileSystemCss(token), /Circular/);
  assert.throws(
    () =>
      normalizeSystemTokens({
        ...token,
        space: { tokens: [{ name: "surface", value: 1 }] },
      }),
    /Duplicate/,
  );
});
test("packages preserve binary assets, generate CSS, reject traversal and stale saves", async () =>
  fixture(async (root, fs, store) => {
    const doc = await store.write("ember", null, [
      ...designSystemStarter("Ember"),
      {
        path: "assets/logo.png",
        encoding: "base64",
        content: Buffer.from([0, 1, 255, 42]).toString("base64"),
      },
    ]);
    assert.equal(doc.components[0].name, "Button");
    assert.deepEqual(
      [...(await store.resource("ember", "assets/logo.png"))],
      [0, 1, 255, 42],
    );
    assert.match(
      await readFile(join(root, "design/ds/ember/tokens.css"), "utf8"),
      /--radius-card:12px/,
    );
    await assert.rejects(
      () =>
        store.write("ember", null, [
          { path: "README.md", content: "overwrite" },
        ]),
      DesignCanvasConflictError,
    );
    await assert.rejects(
      () =>
        store.write("ember", doc.revision, [
          { path: "../../secret.txt", content: "no" },
        ]),
      /Unsupported/,
    );
    await assert.rejects(
      () => store.resource("ember", "canvas-snapshot/tokens.json"),
      /Invalid/,
    );
    const updated = await store.write("ember", doc.revision, [
      { path: "README.md", content: "New overview" },
    ]);
    assert.notEqual(updated.revision, doc.revision);
    await assert.rejects(
      () =>
        store.write("ember", doc.revision, [
          { path: "README.md", content: "stale" },
        ]),
      DesignCanvasConflictError,
    );
    assert.equal((await store.read("ember")).readme, "New overview");
    await symlink(
      join(root, "design/ds/ember/tokens.json"),
      join(root, "design/ds/ember/alias.json"),
    );
    await assert.rejects(() => store.read("ember"), /symlinks/);
  }));
test("failed package writes restore existing files and remove only their own new resources", async () =>
  fixture(async (root, fs, store) => {
    const original = await store.write(
      "ember",
      null,
      designSystemStarter("Ember"),
    );
    let count = 0;
    const broken = createDesignSystemStore({
      ...fs,
      async writeBytes(path, content) {
        await fs.writeBytes(path, content);
        if (++count === 2) throw new Error("injected write failure");
      },
    });
    await assert.rejects(
      () =>
        broken.write("ember", original.revision, [
          { path: "README.md", content: "changed" },
          { path: "assets/new.svg", content: "<svg/>" },
        ]),
      /injected/,
    );
    assert.equal((await store.read("ember")).revision, original.revision);
    await assert.rejects(
      () => readFile(join(root, "design/ds/ember/assets/new.svg")),
      /ENOENT/,
    );
  }));
test("compiler bundles real named components and local imports without executing component code", async () =>
  fixture(async (root, fs, store) => {
    let doc = await store.write("ember", null, designSystemStarter("Ember"));
    doc = await store.write("ember", doc.revision, [
      {
        path: "components/Button/helper.ts",
        content: 'export const size = "small";',
      },
      {
        path: "components/Button/style.css",
        content:
          '.extra { padding: 16px; background: url("data:image/svg+xml;base64,PHN2Zy8+"); }',
      },
      {
        path: "components/Button/Button.tsx",
        content:
          'import React from "react"; import {size} from "./helper"; import "./style.css"; export function Extra(){return <button className="extra">{size}</button>;}',
      },
    ]);
    doc = await store.compile("ember", doc.revision);
    const manifest = JSON.parse(
      (await store.resource("ember", "manifest.json")).toString(),
    );
    assert.equal(manifest.namespace, "SparkDesign_ember");
    assert.match(
      (await store.resource("ember", "components/bundle.js")).toString(),
      /padding: 16px/,
    );
    const context = createContext({
      window: {
        React: { createElement: (...args: unknown[]) => args },
        ReactDOM: {},
      },
    });
    new Script(
      (await store.resource("ember", "components/bundle.js")).toString(),
    ).runInContext(context);
    assert.equal(typeof context.window.SparkDesignSystem.Button, "function");
    assert.equal(typeof context.window.SparkDesignSystem.Extra, "function");
    assert.equal(context.window.VvDesignSystem, context.window.SparkDesignSystem);
    doc = await store.write("ember", doc.revision, [
      {
        path: "components/Button/Button.tsx",
        content:
          'import fs from "node:fs"; export function Extra(){return fs.readFileSync("/private");}',
      },
    ]);
    await assert.rejects(
      () => store.compile("ember", doc.revision),
      /local source files/,
    );
  }));
test("canvas application keeps canonical resources, notes and boards, rebases previews and supplies binary fonts", async () =>
  fixture(async (root, fs, store) => {
    let doc = await store.write("ember", null, [
      ...designSystemStarter("Ember"),
      { path: "fonts/sample.woff2", content: "AAECAw==", encoding: "base64" },
      {
        path: "components/fonts.css",
        content:
          "@font-face{font-family:Sample;src:url('../fonts/sample.woff2')}",
      },
    ]);
    doc = await store.compile("ember", doc.revision);
    const original = await store.resource("ember", "components/fonts.css"),
      before = await readDesignCanvas(fs.read);
    const applied = await store.bind(
      "ember",
      before.revision,
      "components/Button/preview.html",
    );
    assert.equal(applied.canvas.manifest.order.length, 1);
    const board = applied.canvas.files[applied.boardFile!];
    assert.match(board, /href="ds\/ember\/canvas-snapshot\/tokens.css"/);
    assert.match(
      board,
      /src="ds\/ember\/canvas-snapshot\/components\/bundle.js"/,
    );
    assert.match(
      applied.canvas.files["ds/ember/canvas-snapshot/components/fonts.css"],
      /data:font\/woff2;base64,AAECAw==/,
    );
    assert.deepEqual(
      await store.resource("ember", "components/fonts.css"),
      original,
    );
    assert.equal((await store.read("ember")).revision, doc.revision);
    assert.match(
      designTokenCss(readDesignTokenSystems(applied.canvas)),
      /--space-medium:16px/,
    );
    await assert.rejects(
      () => store.bind("ember", before.revision),
      DesignCanvasConflictError,
    );
    const repeat = await store.bind("ember", applied.canvas.revision);
    assert.equal(repeat.canvas.manifest.order.length, 1);
    assert.equal((repeat.canvas.manifest.designSystems as unknown[]).length, 1);
  }));

test("legacy canvas templates remain usable after recompiling their design system", async () =>
  fixture(async (_root, fs, store) => {
    let doc = await store.write("ember", null, designSystemStarter("Ember").map(file => ({
      ...file,
      content: file.path === "components/Button/preview.html"
        ? file.content.replaceAll("data-spark-canvas", "data-vv-canvas").replaceAll("SparkDesignSystem", "VvDesignSystem")
        : file.content,
    })));
    doc = await store.compile("ember", doc.revision);
    const before = await readDesignCanvas(fs.read);
    const applied = await store.bind("ember", before.revision, "components/Button/preview.html");
    assert.equal(applied.canvas.manifest.order.length, 1);
    const board = applied.canvas.files[applied.boardFile!];
    assert.match(board, /component-from-global-scope="VvDesignSystem.Button"/);
    assert.doesNotMatch(board, /ReactDOM.createRoot/);
    const context = createContext({ window: { React: { createElement: (...args: unknown[]) => args }, ReactDOM: {} } });
    new Script((await store.resource("ember", "components/bundle.js")).toString()).runInContext(context);
    assert.equal(typeof context.window.VvDesignSystem.Button, "function");
    assert.equal(context.window.VvDesignSystem, context.window.SparkDesignSystem);
  }));

test("unsupported dynamic starters leave the canvas unchanged and explain the missing layout", async () =>
  fixture(async (_root, fs, store) => {
    await store.write("ember", null, [
      ...designSystemStarter("Ember").filter(
        (f) => f.path !== "components/Button/preview.html",
      ),
      {
        path: "components/Button/preview.html",
        content:
          '<html><head></head><body><div id="mount"></div><script>ReactDOM.createRoot(document.getElementById("mount")).render("Button")</script></body></html>',
      },
    ]);
    const before = await readDesignCanvas(fs.read);
    await assert.rejects(
      () =>
        store.bind("ember", before.revision, "components/Button/preview.html"),
      /template data-spark-canvas/,
    );
    assert.equal((await readDesignCanvas(fs.read)).revision, before.revision);
  }));

test("removed resources retain a recoverable copy and cannot overwrite a replacement", async () =>
  fixture(async (root, fs, store) => {
    const doc = await store.write("ember", null, [
      ...designSystemStarter("Ember"),
      { path: "assets/mark.svg", content: "<svg/>" },
    ]);
    const removed = await store.remove("ember", doc.revision, [
      "assets/mark.svg",
    ]);
    assert.equal(
      removed.document.files.some((f) => f.path === "assets/mark.svg"),
      false,
    );
    assert.equal(
      removed.document.files.some((f) => f.path.includes("recovery")),
      false,
    );
    await fs.writeBytes(`design/ds/ember/.vv-recovery/${removed.recovery}/${removed.path}`, Buffer.from("Legacy archive"));
    assert.equal(
      (
        await store.restore(
          "ember",
          removed.document.revision,
          removed.recovery,
          removed.path,
        )
      ).files.some((f) => f.path === "assets/mark.svg"),
      true,
    );
    assert.equal((await store.resource("ember", "assets/mark.svg")).toString(), "<svg/>");
    const latest = await store.read("ember");
    await assert.rejects(
      () =>
        store.restore("ember", latest.revision, removed.recovery, removed.path),
      /replacement/,
    );
  }));

test("old recovery archives restore only when the canonical archive is absent", async () =>
  fixture(async (root, fs, store) => {
    const original = Buffer.from([0, 1, 2, 3, 255]);
    const doc = await store.write("ember", null, [
      ...designSystemStarter("Ember"),
      { path: "assets/mark.png", content: original.toString("base64"), encoding: "base64" },
    ]);
    const removed = await store.remove("ember", doc.revision, ["assets/mark.png"]);
    const systemRoot = join(root, "design/ds/ember");
    await rename(join(systemRoot, ".spark-recovery"), join(systemRoot, ".vv-recovery"));
    const canonical = join(systemRoot, `.spark-recovery/${removed.recovery}/${removed.path}`);
    await mkdir(join(systemRoot, `.spark-recovery/${removed.recovery}/assets`), { recursive: true });
    await writeFile(join(root, "private.png"), "Do not restore");
    await symlink(join(root, "private.png"), canonical);
    await assert.rejects(
      () => store.restore("ember", removed.document.revision, removed.recovery, removed.path),
      /symlinks/,
    );
    await rm(canonical);
    const restored = await store.restore("ember", removed.document.revision, removed.recovery, removed.path);
    assert.equal(restored.files.some(file => file.path === removed.path), true);
    assert.deepEqual(await store.resource("ember", removed.path), original);
    assert.deepEqual(await readFile(join(systemRoot, `.vv-recovery/${removed.recovery}/${removed.path}`)), original);
    await assert.rejects(() => readFile(canonical), { code: "ENOENT" });
  }));
