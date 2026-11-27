import { contextBridge, ipcRenderer } from "electron";
import type { DesktopCanvas, SparkCanvasDesktop } from "../web/src/lib/desktop";

// The app keeps canvases until the page listens, which the page says below. Any that come while it does not listen
// (between one listener and the next) wait here.
const waiting: DesktopCanvas[] = [];
let listener: ((canvas: DesktopCanvas) => void) | undefined;
ipcRenderer.on("spark-canvas:open", (_event, canvas: DesktopCanvas) => {
  if (listener) listener(canvas);
  else waiting.push(canvas);
});
// After a navigation that ended without a new page, the app asks whether this one still listens.
ipcRenderer.on("spark-canvas:ready?", () => {
  if (listener) ipcRenderer.send("spark-canvas:ready");
});

const desktop: SparkCanvasDesktop = {
  onOpenCanvas(callback) {
    listener = callback;
    for (const canvas of waiting.splice(0)) callback(canvas);
    ipcRenderer.send("spark-canvas:ready");
    return () => {
      if (listener === callback) listener = undefined;
    };
  },
};
contextBridge.exposeInMainWorld("sparkCanvasDesktop", desktop);
