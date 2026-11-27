import { test } from "node:test";
import assert from "node:assert/strict";
import { codexChatTarget, codexComposerUrl } from "../codex";

const threadId = "01a10762-82b0-7bd2-9aae-4bd4ff0c3ce5";
test("Codex composer is bound to a valid launching macOS session", () => {
  assert.equal(codexChatTarget(threadId, "darwin"), threadId);
  assert.equal(codexChatTarget("../../other-thread", "darwin"), undefined);
  assert.equal(codexChatTarget(threadId, "linux"), undefined);
});
test("composer URL carries exact selection text without shell or URL interpolation", () => {
  const prompt = '选中的菜单 <i class="im-mi">&#xf0172;</i>\n`$(touch /tmp/never-run)` & ? #';
  const url = new URL(codexComposerUrl(threadId, prompt));
  assert.equal(url.protocol, "codex:");
  assert.equal(url.hostname, "threads");
  assert.equal(url.pathname, `/${threadId}`);
  assert.equal(url.searchParams.get("prompt"), prompt);
  assert.equal(url.searchParams.size, 1);
  assert.throws(() => codexComposerUrl(threadId, " "));
  assert.throws(() => codexComposerUrl(threadId, "x".repeat(24_001)));
  assert.throws(() => codexComposerUrl("new", "request"));
});
