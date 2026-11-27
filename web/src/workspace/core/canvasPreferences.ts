import { zoomDesignCamera, type DesignCamera } from "./designEditor";
import { readSparkStorage } from "../../lib/sparkStorage";

export interface CanvasPreferences {
  theme: "system" | "light" | "dark";
  pageTheme: "original" | "light" | "dark";
  showGrid: boolean;
  showGuides: boolean;
  showMinimap: boolean;
  showArtboardTitles: boolean;
  snapToObjects: boolean;
  wheelBehavior: "pan" | "zoom";
  zoomSpeed: "slow" | "normal" | "fast";
}

export const DEFAULT_CANVAS_PREFERENCES: Readonly<CanvasPreferences> = Object.freeze({
  theme: "system", pageTheme: "original", showGrid: true, showGuides: true, showMinimap: false,
  showArtboardTitles: true, snapToObjects: true, wheelBehavior: "pan", zoomSpeed: "normal",
});
const storageKey = "spark:canvas-preferences";
type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

export function normalizeCanvasPreferences(value: unknown): CanvasPreferences {
  const result = { ...DEFAULT_CANVAS_PREFERENCES };
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const input = value as Record<string, unknown>;
  for (const key of ["showGrid", "showGuides", "showMinimap", "showArtboardTitles", "snapToObjects"] as const) {
    if (typeof input[key] === "boolean") result[key] = input[key];
  }
  if (input.theme === "system" || input.theme === "light" || input.theme === "dark") result.theme = input.theme;
  if (input.pageTheme === "original" || input.pageTheme === "light" || input.pageTheme === "dark") result.pageTheme = input.pageTheme;
  if (input.wheelBehavior === "pan" || input.wheelBehavior === "zoom") result.wheelBehavior = input.wheelBehavior;
  if (input.zoomSpeed === "slow" || input.zoomSpeed === "normal" || input.zoomSpeed === "fast") result.zoomSpeed = input.zoomSpeed;
  return result;
}

export function readCanvasPreferences(storage?: PreferenceStorage): CanvasPreferences {
  try {
    const source = storage ?? window.localStorage;
    const stored = readSparkStorage(source, storageKey);
    if (stored !== null) return normalizeCanvasPreferences(JSON.parse(stored));
    return normalizeCanvasPreferences({ theme: readSparkStorage(source, "spark:canvas-theme") });
  } catch { return { ...DEFAULT_CANVAS_PREFERENCES }; }
}

export function persistCanvasPreferences(preferences: CanvasPreferences, storage?: PreferenceStorage): boolean {
  try { (storage ?? window.localStorage).setItem(storageKey, JSON.stringify(normalizeCanvasPreferences(preferences))); return true; }
  catch { return false; }
}

export function canvasWheelCamera(camera: DesignCamera, input: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; point: { x: number; y: number } }, preferences: CanvasPreferences, viewportHeight: number): DesignCamera {
  const unit = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? Math.max(1, viewportHeight) : 1;
  const dx = Number.isFinite(input.deltaX) ? input.deltaX * unit : 0;
  const dy = Number.isFinite(input.deltaY) ? input.deltaY * unit : 0;
  if (input.ctrlKey || input.metaKey || preferences.wheelBehavior === "zoom" && !input.shiftKey) {
    const speed = preferences.zoomSpeed === "slow" ? .5 : preferences.zoomSpeed === "fast" ? 2 : 1;
    return zoomDesignCamera(camera, camera.scale * Math.exp(Math.max(-20, Math.min(20, -dy * .01 * speed))), input.point);
  }
  return { ...camera, x: camera.x - (input.shiftKey && !dx ? dy : dx), y: camera.y - (input.shiftKey && !dx ? 0 : dy) };
}
