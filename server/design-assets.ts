import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { designLocalAssetMediaType, resolveDesignLocalAsset } from "../web/src/workspace/core/designLocalAsset";
import { normalizeCanvasDirectory } from "./filesystem";
import { SPARK_DESIGN_CANVAS_MAX_FILE_BYTES, sparkMebibytes } from "@spark-canvas/contracts";

export const DESIGN_ASSET_MAX_BYTES = SPARK_DESIGN_CANVAS_MAX_FILE_BYTES;
export class DesignAssetError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 413 | 500) { super(message); }
}
function within(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

/** Binary preview reads are confined to the same design/assets tree as authored links. */
export function createDesignAssetReader(workspaceRoot: string, canvasDirectory = "design") {
  const canvasRoot = join(workspaceRoot, normalizeCanvasDirectory(canvasDirectory));
  const assetRoot = join(canvasRoot, "assets");
  return async (path: string): Promise<{ bytes: Buffer; mediaType: string }> => {
    if (resolveDesignLocalAsset("Main.dc.html", path) !== path)
      throw new DesignAssetError("Invalid design asset reference.", 400);
    try {
      // Check the root itself as well as the file: a symlinked assets or design folder
      // must not turn this limited reader into access to another workspace directory.
      const root = await realpath(assetRoot);
      if (!within(assetRoot, root)) throw new DesignAssetError("Invalid design asset reference.", 400);
      const actual = await realpath(join(canvasRoot, path));
      if (!within(root, actual)) throw new DesignAssetError("Invalid design asset reference.", 400);
      // A named pipe can carry an image suffix too; open it without waiting for a
      // writer so the regular-file check below can reject it immediately.
      const handle = await open(actual, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const info = await handle.stat();
        if (!info.isFile()) throw new DesignAssetError("Design asset not found.", 404);
        if (info.size > DESIGN_ASSET_MAX_BYTES) throw new DesignAssetError(`The design asset exceeds ${sparkMebibytes(DESIGN_ASSET_MAX_BYTES)}.`, 413);
        const chunks: Buffer[] = [];
        let size = 0;
        while (size <= DESIGN_ASSET_MAX_BYTES) {
          const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, DESIGN_ASSET_MAX_BYTES + 1 - size));
          const { bytesRead } = await handle.read(chunk);
          if (!bytesRead) break;
          chunks.push(chunk.subarray(0, bytesRead));
          size += bytesRead;
        }
        if (size > DESIGN_ASSET_MAX_BYTES) throw new DesignAssetError(`The design asset exceeds ${sparkMebibytes(DESIGN_ASSET_MAX_BYTES)}.`, 413);
        return { bytes: Buffer.concat(chunks, size), mediaType: designLocalAssetMediaType(path)! };
      } finally { await handle.close(); }
    } catch (error) {
      if (error instanceof DesignAssetError) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") throw new DesignAssetError("Design asset not found.", 404);
      if (code === "ELOOP") throw new DesignAssetError("Invalid design asset reference.", 400);
      throw new DesignAssetError("Unable to read the design asset.", 500);
    }
  };
}
