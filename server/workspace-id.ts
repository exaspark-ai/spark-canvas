import { createHash } from "node:crypto";

/** An explicit local migration identity preserves browser drafts after a folder move. */
export async function canvasWorkspaceId(files: {
  root: string;
  read(path: string): Promise<string | undefined>;
}): Promise<string> {
  const saved = await files.read(".spark-canvas/workspace-id");
  if (saved === undefined)
    return createHash("sha256").update(files.root).digest("hex").slice(0, 24);
  const id = saved.trim();
  if (!/^[a-f0-9]{24}$/.test(id))
    throw new Error("The local .spark-canvas/workspace-id must contain 24 lowercase hexadecimal characters.");
  return id;
}
