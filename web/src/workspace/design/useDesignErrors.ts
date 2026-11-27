import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { SparkDesignCanvasManifest } from "@spark-canvas/contracts";
import { useLocale } from "../../locale";
import { designErrorFixRequest, designErrorReducer, designPageErrors, initialDesignErrorState, isDesignErrorDismissed } from "../core/designErrors";

/** The page's render errors as the artboard previews report them, and the request that hands them to Codex. */
export function useDesignErrors({ manifest, page, projectId, onRequestAgent, mode, notify }: {
  manifest: SparkDesignCanvasManifest; page: string; projectId: string; mode: "chat" | "copy"; notify: (message: string) => void;
  onRequestAgent?: (prompt: string, mode?: "chat" | "copy") => Promise<"copied" | "opened" | "sent" | "queued">;
}) {
  const { text } = useLocale();
  const [state, dispatch] = useReducer(designErrorReducer, initialDesignErrorState);
  const [pending, setPending] = useState(false);
  const latest = useRef({ state, onRequestAgent, mode, text, notify }); latest.current = { state, onRequestAgent, mode, text, notify };
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => dispatch({ type: "reset" }), [projectId]);
  const summary = useMemo(() => designPageErrors(state, manifest, page), [state, manifest, page]);
  /** One request for the given artboards' current messages. */
  const ask = useCallback(async (files: readonly string[]) => {
    const { state: current, onRequestAgent: request, mode: how, text: say } = latest.current;
    if (!request) return;
    const entries = Object.entries(current.messages).filter(([file]) => files.includes(file)).map(([file, messages]) => ({ file, messages }));
    if (!entries.length) return;
    setPending(true);
    try {
      const result = await request(designErrorFixRequest(entries, crypto.randomUUID()), how);
      if (active.current) latest.current.notify(result === "opened" ? say("已带入当前 Codex 对话，请在输入框点击发送", "Added to the current Codex composer. Click Send there") : result === "copied" ? say("已复制，可粘贴到 Codex", "Copied. Paste it into Codex") : result === "sent" ? say("修改要求已发送到当前对话", "Request sent to the conversation") : say("修改要求已加入对话队列", "Request queued in the conversation"));
    } catch (error) {
      if (active.current) latest.current.notify(error instanceof Error ? error.message : say("无法发送修复请求，请重试。", "The request could not be sent. Try again."));
    } finally { if (active.current) setPending(false); }
  }, []);
  const askFile = useCallback((file: string) => ask([file]), [ask]);
  return {
    summary, pending, canAsk: !!onRequestAgent, askFile, askPage: () => ask(summary.entries.map(entry => entry.file)),
    isDismissed: (file: string) => isDesignErrorDismissed(state, file),
    report: useCallback((file: string, messages: readonly string[] | undefined) => dispatch({ type: "report", file, messages }), []),
    dismiss: useCallback((file: string) => dispatch({ type: "dismiss", file }), []),
    restore: useCallback((file: string) => dispatch({ type: "restore", file }), []),
  };
}
