export type DesignClipboardIntent = { kind: "selection" } | { kind: "files" } | { kind: "url"; url: string } | { kind: "none" };
export interface DesignSystemClipboard {
  writeText?: (value: string) => Promise<void>;
  readText?: () => Promise<string>;
}

/** Internal Copy is available even when the browser cannot write its clipboard. */
export async function copyDesignClipboardSelection<T>(selection: T, retain: (selection: T) => void, system?: DesignSystemClipboard): Promise<string | undefined> {
  retain(selection);
  if (!system?.writeText) return undefined;
  const marker = `Spark Canvas selection (${crypto.randomUUID()})`;
  try { await system.writeText(marker); return marker; }
  catch { return undefined; }
}

/** Only the explicit Paste menu can fall back when system reads are unavailable. */
export async function readDesignClipboardMenuIntent(system?: DesignSystemClipboard, copiedText?: string): Promise<DesignClipboardIntent> {
  if (!system?.readText) return { kind: "selection" };
  try { return designClipboardIntent(await system.readText(), 0, copiedText); }
  catch { return { kind: "selection" }; }
}

/** The native clipboard decides what to paste, never a stale canvas selection. */
export function designClipboardIntent(value: string, fileCount: number, copiedText?: string): DesignClipboardIntent {
  if (fileCount) return { kind: "files" };
  if (copiedText && value === copiedText) return { kind: "selection" };
  const url = value.trim();
  return /^https?:\/\/\S+$/i.test(url) ? { kind: "url", url } : { kind: "none" };
}
