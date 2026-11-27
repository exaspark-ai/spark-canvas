import type { DesignViewport, DesignCamera } from "./designEditor";

/** Kept self-contained because the same resolver runs in the isolated preview. */
export function resolveDesignNavigation(from: string, href: string): { file: string; fragment?: string } | undefined {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href) || /[\\\u0000-\u001f]/.test(href)) return undefined;
  const hash = href.indexOf("#"), path = hash < 0 ? href : href.slice(0, hash);
  const fragment = hash < 0 ? undefined : href.slice(hash + 1);
  if (/[?%]/.test(path)) return undefined;
  if (fragment !== undefined) { try { if (/[\u0000-\u001f]/.test(decodeURIComponent(fragment))) return undefined; } catch { return undefined; } }
  if (!path) return fragment === undefined ? undefined : { file: from, fragment };
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") { if (!parts.length) return undefined; parts.pop(); } else parts.push(part);
  }
  const file = parts.join("/");
  return file.endsWith(".dc.html") ? { file, ...(fragment === undefined ? {} : { fragment }) } : undefined;
}

/** Reveal a section at the current zoom, accounting for the artboard's rotation. */
export function designAnchorCamera(board: { x: number; y: number; w: number; h: number; rotation?: number }, rect: { x: number; y: number; w: number; h: number }, viewport: DesignViewport, camera: DesignCamera): DesignCamera | undefined {
  if (![board.x, board.y, board.w, board.h, board.rotation ?? 0, rect.x, rect.y, rect.w, rect.h, viewport.width, viewport.height, camera.scale].every(Number.isFinite) || camera.scale <= 0 || board.w <= 0 || board.h <= 0 || rect.w < 0 || rect.h < 0 || rect.x > board.w || rect.y > board.h || rect.x + rect.w < 0 || rect.y + rect.h < 0) return undefined;
  const left = Math.max(0, rect.x), right = Math.min(board.w, rect.x + rect.w), top = Math.max(0, rect.y);
  const angle = (board.rotation ?? 0) * Math.PI / 180, dx = (left + right) / 2 - board.w / 2, dy = top - board.h / 2;
  const x = board.x + board.w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle);
  const y = board.y + board.h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle);
  // The section's top lands just under the toolbar lying across the stage, if any.
  const inset = viewport.top ?? 0;
  return { x: viewport.width / 2 - x * camera.scale, y: inset + Math.min(64, (viewport.height - inset) / 4) - y * camera.scale, scale: camera.scale };
}
