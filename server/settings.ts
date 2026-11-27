import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** The app's own settings, kept beside its recent projects: never in a project folder. */
export interface CanvasAppSettings {
  /** Keep canvases in sync with their repository: get the latest and send changes, quietly. */
  sync: boolean;
  /** Advanced: open each folder that holds a canvas as its own tab instead of one tab per canvas. */
  showCopies: boolean;
  /** Canvases (root and directory) whose sync the person turned off. */
  syncOff: string[];
}

export const DEFAULT_SETTINGS: CanvasAppSettings = { sync: true, showCopies: false, syncOff: [] };
const MAX_SYNC_OFF = 200;

export const canvasKey = (root: string, canvasDirectory: string) => JSON.stringify([root, canvasDirectory]);

function normalize(input: unknown): CanvasAppSettings {
  const value = input && typeof input === "object" ? input as Record<string, unknown> : {};
  return {
    sync: typeof value.sync === "boolean" ? value.sync : DEFAULT_SETTINGS.sync,
    showCopies: typeof value.showCopies === "boolean" ? value.showCopies : DEFAULT_SETTINGS.showCopies,
    syncOff: Array.isArray(value.syncOff) ? value.syncOff.filter((item): item is string => typeof item === "string" && item.length < 4096).slice(0, MAX_SYNC_OFF) : [],
  };
}

export async function createSettingsStore(path: string) {
  let current = DEFAULT_SETTINGS;
  try { current = normalize(JSON.parse(await readFile(path, "utf8"))); }
  catch { /* No settings yet, or unreadable ones: the defaults apply. */ }
  let mutation: Promise<unknown> = Promise.resolve();
  return {
    get: () => current,
    syncEnabled: (root: string, canvasDirectory: string) => current.sync && !current.syncOff.includes(canvasKey(root, canvasDirectory)),
    update(patch: unknown): Promise<CanvasAppSettings> {
      const operation = mutation.then(async () => {
        if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("Settings must be an object.");
        const next = normalize({ ...current, ...patch as object });
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        const temporary = join(dirname(path), `.spark-canvas-settings-${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, { flag: "wx", mode: 0o600 });
          await rename(temporary, path);
        } finally { await unlink(temporary).catch(() => {}); }
        current = next;
        return next;
      });
      mutation = operation.catch(() => {});
      return operation;
    },
  };
}
export type SettingsStore = Awaited<ReturnType<typeof createSettingsStore>>;
