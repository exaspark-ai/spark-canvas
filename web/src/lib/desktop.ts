/** A canvas the macOS app asks its window to show, already bound by the server. */
export interface DesktopCanvas {
  root: string;
  canvasDirectory: string;
}

/** What the macOS app's window adds to the page; absent in a browser. */
export interface SparkCanvasDesktop {
  /**
   * Calls back for each canvas opened with the app (by an agent, the Finder or the command line); returns an
   * unsubscribe. The app keeps the canvases until the page listens, so those handed over while a page loads or
   * reloads wait for it.
   */
  onOpenCanvas(listener: (canvas: DesktopCanvas) => void): () => void;
}

declare global {
  interface Window {
    sparkCanvasDesktop?: SparkCanvasDesktop;
  }
}
