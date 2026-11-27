import assert from "node:assert/strict";
import test from "node:test";
import type { WorkspaceInfo } from "../../lib/projectTypes";
import {
  canvasBindingKey,
  canvasSwitcherReducer,
  initialCanvasSwitcher,
  initialProjectHome,
  locationLabel,
  openCanvasAfterRecovery,
  projectHomeReducer,
  projectLibrary,
} from "./projectLibrary";

function binding(
  root: string,
  canvasDirectory = "design",
  more: Partial<WorkspaceInfo> = {},
): WorkspaceInfo {
  return {
    id: `${root}:${canvasDirectory}`,
    name: root.split("/").at(-1)!,
    root,
    canvasDirectory,
    canvasRoot: `${root}/${canvasDirectory}`,
    available: true,
    ...more,
  };
}
const repository = {
  commonDirectory: "/projects/product/.git",
  root: "/projects/product",
  name: "product",
  checkoutRoot: "/projects/product",
  worktree: false,
  detached: false,
  branch: "main",
};
const worktree = {
  ...repository,
  checkoutRoot: "/working/product",
  worktree: true,
  branch: "experiment",
};

test("each canvas of a repository is a tile, including canvases its checkouts hold that nobody has opened, and a canvas only in a worktree is a tile too", () => {
  const main = binding("/projects/product", "design/project", {
    repository,
    lastOpenedAt: "2026-10-27T10:00:00.000Z",
  });
  const copy = binding("/working/product", "design/onboarding/project", {
    repository: worktree,
    lastOpenedAt: "2026-10-28T10:00:00.000Z",
  });
  const library = projectLibrary(
    [main, copy],
    [
      {
        root: "/projects/product",
        canvases: [
          { directory: "design/project", exists: true, title: "Main design", summary: { pages: 3, boards: 12 } },
        ],
      },
      {
        root: "/working/product",
        canvases: [
          { directory: "design/project", exists: true, title: "Main design" },
          { directory: "design/onboarding/project", exists: true, title: "Onboarding" },
          { directory: "design/payment/project", exists: true, title: "Payment" },
        ],
      },
    ],
  );
  assert.deepEqual(
    library.sections.map((section) => [section.owner, section.projects.map((project) => project.name)]),
    [["product", ["Main design", "Onboarding", "Payment"]]],
    "one group for the repository, its main canvas first, named by canvas titles",
  );
  const [design, onboarding, payment] = library.sections[0].projects;
  assert.deepEqual(
    design.locations.map((location) => location.root),
    ["/projects/product", "/working/product"],
    "a canvas opens where it was opened last; the worktree is another place to open it, not a tile",
  );
  assert.equal(design.primary.summary?.boards, 12);
  assert.equal(onboarding.primary.binding, copy);
  assert.equal(payment.primary.root, "/working/product");
  assert.equal(payment.primary.binding, undefined, "a canvas nobody has opened yet still has its tile");
  assert.equal(library.sections[0].path, "/projects/product");
  assert.deepEqual(library.sections[0].bindings, [main, copy]);
  assert.deepEqual(library.temporary, []);
});

test("a canvas nobody has opened yet opens in the checkout the person worked in last, otherwise the main checkout first", () => {
  const found = [
    { root: "/projects/product", canvases: [{ directory: "design/payment/project", exists: true }] },
    { root: "/working/product", canvases: [{ directory: "design/payment/project", exists: true }] },
  ];
  const payment = (bindings: WorkspaceInfo[]) =>
    projectLibrary(bindings, found).sections[0].projects.find(
      (project) => project.canvasDirectory === "design/payment/project",
    )!;
  const recent = payment([
    binding("/projects/product", "design/project", { repository, lastOpenedAt: "2026-10-27T10:00:00.000Z" }),
    binding("/working/product", "design/onboarding/project", { repository: worktree, lastOpenedAt: "2026-10-28T10:00:00.000Z" }),
  ]);
  assert.deepEqual(recent.locations.map((location) => location.root), ["/working/product", "/projects/product"]);
  assert.equal(locationLabel(recent.primary), "experiment");
  assert.equal(locationLabel(recent.locations[1]), "main");
  const undated = payment([
    binding("/working/product", "design/onboarding/project", { repository: worktree }),
    binding("/projects/product", "design/project", { repository }),
  ]);
  assert.deepEqual(undated.locations.map((location) => location.root), ["/projects/product", "/working/product"]);
});

test("identical names never merge unrelated repositories or plain folders", () => {
  const first = binding("/one/product", "design", { repository });
  const second = binding("/two/product", "design", {
    repository: { ...repository, commonDirectory: "/two/product/.git", root: "/two/product" },
  });
  const library = projectLibrary([first, second, binding("/three/product"), binding("/four/product")]);
  assert.equal(library.sections.length, 4);
  assert.ok(library.sections.every((section) => section.projects.length === 1));
});

test("agents' worktrees and temporary previews stay out of the groups, and missing folders stay listed", () => {
  const local = binding("/documents/Designs", "design", { lastOpenedAt: "2026-10-26T10:00:00.000Z" }),
    preview = binding("/temporary/preview", "design", { temporary: true }),
    agent = binding("/home/.codex/worktrees/task/product", "design/project", {
      repository: { ...repository, checkoutRoot: "/home/.codex/worktrees/task/product", worktree: true },
      temporary: true,
    }),
    main = binding("/projects/product", "design/project", { repository, lastOpenedAt: "2026-10-28T10:00:00.000Z" }),
    missing = binding("/deleted/product", "design", { available: false });
  const library = projectLibrary([local, preview, agent, main, missing]);
  assert.deepEqual(
    library.sections.map((section) => section.owner),
    ["product", "Designs"],
    "the group worked in last comes first",
  );
  assert.deepEqual(
    library.sections[0].projects[0].locations.map((location) => location.root),
    ["/projects/product"],
    "an agent's worktree never becomes a place to open a project from the list",
  );
  assert.deepEqual(library.temporary.map((project) => project.primary.binding), [preview, agent]);
  assert.deepEqual(library.unavailable, [missing]);
});

test("a late folder inspection cannot replace a different project or the home page", () => {
  let state = projectHomeReducer(initialProjectHome, {
    type: "begin",
    id: 1,
    kind: "inspect",
  });
  state = projectHomeReducer(state, { type: "begin", id: 2, kind: "inspect" });
  const late = {
    type: "inspected",
    id: 1,
    inspection: { root: "/old", name: "Old", canvases: [] },
  } as const;
  assert.equal(
    projectHomeReducer(state, {
      ...late,
      inspection: { ...late.inspection, canvases: [] },
    }),
    state,
  );
  state = projectHomeReducer(state, { type: "home" });
  assert.equal(
    projectHomeReducer(state, { type: "failed", id: 2, error: "Late failure" }),
    state,
  );
});

test("the primary opening flow chooses an existing canvas instead of the empty conventional directory", () => {
  const pending = projectHomeReducer(initialProjectHome, {
    type: "begin",
    id: 1,
    kind: "inspect",
  });
  const inspection = {
    root: "/project",
    name: "Project",
    canvases: [
      { directory: "design", exists: false },
      { directory: "design/project", exists: true },
      { directory: "boards/custom", exists: true },
    ],
  };
  assert.equal(
    projectHomeReducer(pending, { type: "inspected", id: 1, inspection })
      .directory,
    "design/project",
  );
  assert.equal(
    projectHomeReducer(pending, {
      type: "inspected",
      id: 1,
      inspection,
      directory: "boards/custom",
    }).directory,
    "boards/custom",
  );
});

test("a failed removal keeps the displayed list; a confirmed one shows the list the server answered with", () => {
  const info = binding("/project");
  const found = [{ root: "/project", canvases: [{ directory: "design", exists: true }] }];
  let state = projectHomeReducer(initialProjectHome, { type: "begin", id: 1, kind: "load" });
  state = projectHomeReducer(state, { type: "listed", id: 1, library: { projects: [info], locations: found } });
  const pending = projectHomeReducer(state, { type: "begin", id: 2, kind: "forget" });
  const failed = projectHomeReducer(pending, { type: "failed", id: 2, error: "Could not save recents" });
  assert.deepEqual(failed.projects, [info]);
  assert.deepEqual(failed.locations, found);
  assert.equal(failed.error, "Could not save recents");
  const removed = projectHomeReducer(pending, { type: "listed", id: 2, library: { projects: [], locations: [] } });
  assert.deepEqual(removed.projects, []);
  assert.deepEqual(removed.locations, []);
  assert.equal(removed.pending, undefined);
  const home = projectHomeReducer(
    { ...state, inspection: { root: "/elsewhere", name: "Elsewhere", canvases: [] }, root: "/elsewhere" },
    { type: "home" },
  );
  assert.equal(home.inspection, undefined);
  assert.deepEqual(home.locations, found, "returning home keeps the list");
});

test("only the tile being opened shows progress, and an outcome clears it", () => {
  const key = canvasBindingKey({ root: "/project", canvasDirectory: "design" });
  let state = projectHomeReducer(initialProjectHome, { type: "opening", key });
  state = projectHomeReducer(state, { type: "begin", id: 1, kind: "open" });
  assert.equal(state.opening, key);
  assert.equal(projectHomeReducer(state, { type: "finished", id: 1 }).opening, undefined);
  assert.equal(projectHomeReducer(state, { type: "failed", id: 1, error: "Not found" }).opening, undefined);
});

test("failed canvas switching retains the available choices and rejects stale replies", () => {
  let state = canvasSwitcherReducer(initialCanvasSwitcher, {
    type: "begin",
    request: "read",
  });
  state = canvasSwitcherReducer(state, {
    type: "loaded",
    request: "read",
    canvases: [{ directory: "design/project", exists: true }],
  });
  state = canvasSwitcherReducer(state, { type: "begin", request: "switch" });
  assert.equal(
    canvasSwitcherReducer(state, {
      type: "loaded",
      request: "read",
      canvases: [],
    }),
    state,
  );
  state = canvasSwitcherReducer(state, {
    type: "failed",
    request: "switch",
    error: "Save the pending code draft first",
  });
  assert.equal(state.canvases.length, 1);
  assert.equal(state.pending, false);
  assert.equal(state.error, "Save the pending code draft first");
});

test("a failed recovery flush blocks opening another canvas, and a failed open is never retried", async () => {
  const current = binding("/project", "design/project"),
    events: string[] = [];
  await assert.rejects(
    openCanvasAfterRecovery({
      current,
      root: current.root,
      directory: "design/errors/project",
      prepare: async () => {
        events.push("recovery");
        throw new Error("Draft storage failed");
      },
      open: async () => {
        events.push("open");
        return current;
      },
    }),
    /Draft storage failed/,
  );
  assert.deepEqual(events, ["recovery"]);
  events.length = 0;
  await assert.rejects(
    openCanvasAfterRecovery({
      current,
      root: current.root,
      directory: "design/errors/project",
      prepare: async () => {
        events.push("recovery");
      },
      open: async () => {
        events.push("open");
        throw new Error("Request interrupted");
      },
    }),
    /Request interrupted/,
  );
  assert.deepEqual(events, ["recovery", "open"]);
});
