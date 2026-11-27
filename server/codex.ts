// Chat for Codex on macOS: when the server was started from a Codex session (CODEX_THREAD_ID), a request opens a
// codex:// link that fills that conversation's composer. The person sends it; nothing is sent automatically.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const threadPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The destination is bound by the local server's launching Codex session. */
export function codexChatTarget(threadId = process.env.CODEX_THREAD_ID, platform = process.platform) {
  return platform === "darwin" && threadId && threadPattern.test(threadId) ? threadId : undefined;
}

export function codexComposerUrl(threadId: string, prompt: string) {
  if (!threadPattern.test(threadId)) throw new Error("Invalid Codex conversation.");
  if (!prompt.trim() || prompt.length > 24_000) throw new Error("The Codex request must contain 1–24,000 characters.");
  const url = new URL(`codex://threads/${threadId}`);
  url.searchParams.set("prompt", prompt);
  return url.toString();
}

/** Installed Codex accepts a prompt as composer text; it does not auto-send it. */
export async function openCodexComposer(threadId: string, prompt: string) {
  await exec("/usr/bin/open", [codexComposerUrl(threadId, prompt)], { timeout: 5000 });
}
