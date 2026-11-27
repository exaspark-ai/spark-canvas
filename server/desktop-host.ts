/**
 * The macOS app runs this server in an Electron utility process. Its parent port tells the app when the server
 * listens, and carries the few requests only the app can answer, such as a folder dialog on its window.
 * Started any other way, the server has no host and does these itself.
 */
interface ParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): unknown;
}

const port = (process as unknown as { parentPort?: ParentPort | null }).parentPort ?? undefined;
const waiting = new Map<number, (result: unknown) => void>();
let next = 0;
port?.on("message", ({ data }) => {
  const reply = data as { id?: unknown; result?: unknown } | undefined;
  if (typeof reply?.id !== "number") return;
  waiting.get(reply.id)?.(reply.result);
  waiting.delete(reply.id);
});

export const desktopHost = port && {
  listening(address: number) { port.postMessage({ type: "listening", port: address }); },
  /** The app's folder dialog, attached to its window. Undefined when canceled. */
  chooseFolder(): Promise<string | undefined> {
    const id = ++next;
    return new Promise((resolve) => {
      waiting.set(id, (result) => resolve(typeof result === "string" && result ? result : undefined));
      port.postMessage({ type: "choose-folder", id });
    });
  },
};
