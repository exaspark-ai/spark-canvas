// The canvas filesystem: confines reads and writes to the bound workspace and canvas directory (never a parent path
// or Git metadata) and writes each file atomically through a temporary file.
import {
  readFile,
  realpath,
  mkdir,
  rename,
  unlink,
  writeFile,
  chmod,
  readdir,
  stat,
} from "node:fs/promises";
import { join, resolve, relative, dirname, isAbsolute, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { SPARK_DESIGN_CANVAS_MAX_FILE_BYTES, sparkMebibytes } from "@spark-canvas/contracts";

/** A binding is always a relative directory, never a path through a parent or Git metadata. */
export function normalizeCanvasDirectory(directory = "design"): string {
  if (!directory || isAbsolute(directory) || /[\\\u0000-\u001f\u007f]/.test(directory))
    throw new Error("The canvas directory must be a relative directory inside the project.");
  const parts = directory.replace(/\/+$/, "").split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || [".git", ".spark-canvas", ".vv-canvas"].includes(part)))
    throw new Error("The canvas directory must stay inside the project and outside metadata folders.");
  return parts.join("/");
}

/** Authorize virtual design files, context writes and narrowly bounded migration reads. */
export async function createCanvasFilesystem(workspace: string, directory = "design") {
  const root = await realpath(resolve(workspace));
  if (!(await stat(root)).isDirectory()) throw new Error("The project root must be a directory.");
  const canvasDirectory = normalizeCanvasDirectory(directory);
  const canvasRoot = join(root, canvasDirectory);
  async function authorizedPathFor(path: string, migrationRead = false): Promise<string> {
    const legacyContext = migrationRead && path === ".vv-canvas/request.md";
    const workspaceIdentity = migrationRead && path === ".spark-canvas/workspace-id";
    if (!path.startsWith("design/") && path !== ".spark-canvas/request.md" && path !== ".spark-canvas/view.json" && !legacyContext && !workspaceIdentity)
      throw new Error("Only canvas files can be accessed.");
    const full = path.startsWith("design/") ? resolve(canvasRoot, path.slice("design/".length)) : resolve(root, path);
    const authorizedRoot = join(
      root,
      path.startsWith("design/") ? canvasDirectory : legacyContext ? ".vv-canvas" : ".spark-canvas",
    );
    const rel = relative(authorizedRoot, full);
    if (!rel || isAbsolute(rel) || rel.startsWith(`..${sep}`) || rel === "..")
      throw new Error("The canvas path is outside the workspace.");
    let parent = full;
    while (true) {
      try {
        const actual = await realpath(parent);
        const resolved = relative(
          authorizedRoot,
          resolve(actual, relative(parent, full)),
        );
        if (
          isAbsolute(resolved) ||
          resolved === ".." ||
          resolved.startsWith(`..${sep}`)
        )
          throw new Error("Canvas symlinks must stay within the workspace.");
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        parent = dirname(parent);
      }
    }
    return full;
  }
  // Validate the binding before it can enter recent projects, including missing
  // directories underneath an existing symlinked parent.
  await authorizedPathFor("design/canvas.json");
  try {
    if (!(await stat(canvasRoot)).isDirectory()) throw new Error("The canvas directory must be a directory.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const pathFor = (path: string) => authorizedPathFor(path);
  async function read(path: string): Promise<string | undefined> {
    const full = await authorizedPathFor(path, true);
    try {
      return await readFile(full, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return path === ".spark-canvas/request.md" ? read(".vv-canvas/request.md") : undefined;
    }
  }
  return {
    root,
    canvasDirectory,
    canvasRoot,
    pathFor,
    read,
    async list(path: string) {
      const full = await pathFor(path);
      try {
        return await readdir(full, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
    },
    async readBytes(path: string) {
      const full = await pathFor(path);
      const info = await stat(full);
      if (!info.isFile() || info.size > SPARK_DESIGN_CANVAS_MAX_FILE_BYTES)
        throw new Error(`The resource exceeds ${sparkMebibytes(SPARK_DESIGN_CANVAS_MAX_FILE_BYTES)}.`);
      return readFile(full);
    },
    async writeBytes(path: string, content: Uint8Array) {
      const full = await pathFor(path);
      await mkdir(dirname(full), { recursive: true, mode: process.env.SPARK_CANVAS_HOSTED_ROOT ? 0o770 : 0o755 });
      const temporary = join(dirname(full), `.spark-canvas-${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, content, { flag: "wx", mode: process.env.SPARK_CANVAS_HOSTED_ROOT ? 0o660 : 0o600 });
        if (process.env.SPARK_CANVAS_HOSTED_ROOT) await chmod(temporary,0o660);
        await rename(temporary, full);
      } finally {
        await unlink(temporary).catch(() => {});
      }
    },
    async remove(path: string) {
      await unlink(await pathFor(path));
    },
    async write(path: string, content: string): Promise<void> {
      const full = await pathFor(path);
      await mkdir(dirname(full), { recursive: true, mode: process.env.SPARK_CANVAS_HOSTED_ROOT ? 0o770 : 0o755 });
      const temporary = join(dirname(full), `.spark-canvas-${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, content, { flag: "wx", mode: process.env.SPARK_CANVAS_HOSTED_ROOT ? 0o660 : 0o600 });
        if (process.env.SPARK_CANVAS_HOSTED_ROOT) await chmod(temporary,0o660);
        await rename(temporary, full);
      } finally {
        await unlink(temporary).catch(() => {});
      }
    },
  };
}
