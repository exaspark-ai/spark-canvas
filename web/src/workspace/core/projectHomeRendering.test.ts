import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import type { WorkspaceInfo } from "../../lib/projectTypes";

test("the home shows a tile per canvas, opens one in a click, offers its other checkouts and removes only history", async (t) => {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  const { act, createElement: h } = await import("react"),
    { createRoot } = await import("react-dom/client");
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = {
    window,
    document,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const repository = {
    commonDirectory: "/projects/product/.git",
    root: "/projects/product",
    name: "Product",
    checkoutRoot: "/projects/product",
    worktree: false,
    detached: false,
    branch: "main",
  };
  const binding = (
    id: string,
    root: string,
    canvasDirectory = "design",
    more: Partial<WorkspaceInfo> = {},
  ): WorkspaceInfo => ({
    id,
    root,
    name: root.split("/").at(-1)!,
    canvasDirectory,
    canvasRoot: `${root}/${canvasDirectory}`,
    available: true,
    ...more,
  });
  let projects = [
    binding("copy", "/copies/product", "design/project", {
      repository: { ...repository, checkoutRoot: "/copies/product", worktree: true, branch: "experiment" },
    }),
    binding("main", repository.root, "design/project", { repository }),
    binding("errors", repository.root, "design/errors/project", { repository }),
    binding("folder", "/documents/Sketches"),
    binding("preview", "/temporary/preview", "design", { temporary: true }),
    binding("missing", "/missing/product", "design", { available: false }),
  ];
  // What the repository's two checkouts hold; the onboarding canvas exists only in the working copy, unopened.
  const found: Record<string, unknown[]> = {
    [repository.root]: [
      { directory: "design/project", exists: true, title: "Product screens", summary: { pages: 2, boards: 3, preview: { width: 1000, height: 500, boards: [[0, 0, 400, 500]] } } },
      { directory: "design/errors/project", exists: true, title: "Errors" },
    ],
    "/copies/product": [
      { directory: "design/project", exists: true, title: "Product screens" },
      { directory: "design/onboarding/project", exists: true, title: "Onboarding" },
    ],
  };
  const library = () => ({
    projects,
    locations: [...new Set(projects.filter((item) => item.repository).map((item) => item.root))]
      .map((root) => ({ root, canvases: found[root] ?? [] })),
  });
  const removed: unknown[] = [],
    inspections: string[] = [],
    opened: unknown[] = [];
  let failOpen = true;
  const inspect = (root: string) => ({
    root,
    name: "Product",
    canvases:
      root === "/opened/Single"
        ? [{ directory: "design", exists: true, title: "Single canvas" }]
        : [
            { directory: "design", exists: false },
            {
              directory: "design/project",
              exists: true,
              title: "Product screens",
            },
            {
              directory: "design/errors/project",
              exists: true,
              title: "Errors",
            },
          ],
    projects: [],
  });
  const mocks: Record<string, unknown> = {
    "../locale": {
      useLocale: () => ({
        locale: "en",
        text: (_zh: string, en: string) => en,
      }),
    },
    "../lib/spark": {
      jsonRequest: async (path: string) => {
        if (path !== "/api/projects/library") throw new Error(`Unexpected request: ${path}`);
        return library();
      },
      jsonMutation: async (path: string, _method: string, input: any) => {
        input = JSON.parse(JSON.stringify(input));
        if (path === "/api/projects/inspect") {
          inspections.push(input.root);
          return inspect(input.root);
        }
        if (path === "/api/projects/choose") return { root: "/opened/Single" };
        if (path === "/api/projects/forget") {
          removed.push(input.bindings);
          projects = projects.filter(
            (binding) =>
              !input.bindings.some(
                (item: any) =>
                  item.root === binding.root &&
                  item.canvasDirectory === binding.canvasDirectory,
              ),
          );
          return library();
        }
        throw new Error(`Unexpected mutation: ${path}`);
      },
    },
  };
  function component(name: string) {
    const url = new URL(`../../components/${name}.tsx`, import.meta.url),
      nativeRequire = createRequire(url),
      exports: Record<string, any> = {};
    const source = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText;
    runInNewContext(source, {
      exports,
      ...globals,
      navigator: { userAgent: "Macintosh" },
      AbortController,
      crypto: globalThis.crypto,
      require(name: string) {
        if (name.endsWith(".css")) return {};
        return Object.hasOwn(mocks, name) ? mocks[name] : nativeRequire(name);
      },
    });
    return exports[name];
  }
  const Home = component("ProjectHome");
  const onOpen = async (root: string, directory: string) => {
    opened.push([root, directory]);
    if (failOpen) throw new Error("Save your code draft first");
  };
  // By default a canvas is one tile, and agents' worktrees stay out of the list.
  await act(async () => root.render(h(Home, { key: "one-canvas", onOpen })));
  assert.equal(document.querySelectorAll(".project-tile-location-menu").length, 0, "no checkout menu unless Settings > Advanced shows copies");
  assert.doesNotMatch(document.body.textContent, /Temporary locations/);
  // Settings > Advanced > Show other copies of a canvas: the places a canvas is checked out, as before.
  await act(async () => root.render(h(Home, { key: "copies", onOpen, showCopies: true })));
  const titles = () =>
    [...document.querySelectorAll(".project-tile-body strong")].map((title) => title.textContent);
  assert.deepEqual(
    [...document.querySelectorAll(".project-group h2")].map((heading) => heading.textContent),
    ["Product", "Sketches"],
  );
  assert.deepEqual(
    titles(),
    ["Product screens", "Errors", "Onboarding", "Sketches"],
    "a tile per canvas, the main one first; the working copy is a place to open it, and its unopened canvas has a tile",
  );
  assert.equal(document.querySelectorAll("svg.project-tile-preview rect").length, 1, "a read canvas shows where its boards sit");
  assert.match(document.querySelector(".project-tile-meta")?.textContent ?? "", /2 pages · 3 artboards/);
  for (const detail of document.querySelectorAll<HTMLDetailsElement>("details"))
    assert.equal(
      detail.hasAttribute("open"),
      false,
      "menus, temporary and missing locations start folded",
    );
  assert.match(document.body.textContent, /Temporary locations\s*1/);
  assert.match(document.body.textContent, /Unavailable locations\s*1/);
  const tile = (name: string) =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="Open ${name}"]`)!;
  const errors = tile("Errors");
  await act(async () => errors.click());
  assert.deepEqual(opened, [[repository.root, "design/errors/project"]]);
  assert.deepEqual(inspections, [], "a tile opens its canvas without listing the folder first");
  assert.match(
    document.querySelector('[role="alert"]')?.textContent ?? "",
    /Save your code draft first/,
  );
  assert.equal(errors.disabled, false, "a failed open offers another attempt");
  failOpen = false;
  await act(async () => errors.click());
  assert.equal(document.querySelector('[role="alert"]'), null);
  await act(async () => tile("Onboarding").click());
  assert.deepEqual(opened.at(-1), ["/copies/product", "design/onboarding/project"]);
  const places = [
    ...document.querySelectorAll<HTMLButtonElement>(".project-tile:has(button[aria-label=\"Open Product screens\"]) .project-tile-location-menu button"),
  ];
  assert.deepEqual(
    places.map((place) => place.querySelector("strong")?.textContent),
    ["main", "experiment"],
    "a canvas in two checkouts opens in the main one and offers the other",
  );
  await act(async () => places[1].click());
  assert.deepEqual(opened.at(-1), ["/copies/product", "design/project"]);
  const before = opened.length;
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Remove Product from the list"]')!
      .click(),
  );
  assert.deepEqual(removed, [
    [
      { root: "/copies/product", canvasDirectory: "design/project" },
      { root: repository.root, canvasDirectory: "design/project" },
      { root: repository.root, canvasDirectory: "design/errors/project" },
    ],
  ]);
  assert.deepEqual(titles(), ["Sketches"]);
  assert.equal(opened.length, before, "forgetting never opens or edits a canvas");

  // The header selector uses the same guarded callback and recovers after a rejected switch.
  const Switcher = component("ProjectCanvases"),
    workspace = binding("main", repository.root, "design/project");
  failOpen = true;
  await act(async () => root.render(h(Switcher, { workspace, onOpen })));
  const select = document.querySelector<HTMLSelectElement>(
    'select[aria-label="Current canvas"]',
  )!;
  assert.equal(select.options.length, 2);
  Object.defineProperty(select, "value", {
    configurable: true,
    value: "design/errors/project",
  });
  await act(async () =>
    select.dispatchEvent(new window.Event("change", { bubbles: true })),
  );
  assert.match(
    document.querySelector('[role="alert"]')?.textContent ?? "",
    /Save your code draft first/,
  );
  assert.equal(select.disabled, false);
  failOpen = false;
  await act(async () => root.render(h(Home, { key: "single-canvas", onOpen })));
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>(".project-button-primary")!
      .click(),
  );
  assert.deepEqual(
    opened.at(-1),
    ["/opened/Single", "design"],
    "choosing a folder with one canvas opens it without a directory form",
  );
});
