import { compileSystemCss, normalizeSystemTokens, sparkDesignCanvasResourceRoots, type SparkDesignCanvasDocument } from "@spark-canvas/contracts";
export interface DesignColorToken { name: string; value: string; css: string }
export interface DesignTypeToken { name: string; group: string; styles: Record<string, string> }
export interface DesignTokenSystem { name: string; path: string; colors: DesignColorToken[]; type: DesignTypeToken[]; themes: { id: string; name: string }[]; theme?: string; css?: string }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const tokenName = (value: unknown) => typeof value === "string" && /^-?[A-Za-z_][\w-]*$/.test(value.replace(/^--/, "")) ? value.replace(/^--/, "") : undefined;
const cssLength = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? `${value}px` : typeof value === "string" && /^-?(?:\d+\.?\d*|\.\d+)(?:px|em|rem|%)?$/.test(value.trim()) ? value.trim() : undefined;
export function readDesignTokenSystems(document: SparkDesignCanvasDocument, theme?: string): DesignTokenSystem[] {
  const paths = sparkDesignCanvasResourceRoots(document.manifest).filter((path) => /(?:^|\/)tokens\.json$/.test(path));
  return paths.flatMap((path) => {
    let data: unknown; try { data = JSON.parse(document.files[path] ?? "null"); } catch { return []; }
    if (!record(data)) return [];
    const color = record(data.color) ? data.color : {};
    const themes = (Array.isArray(color.themes) ? color.themes : []).filter(record).flatMap((item) => typeof item.id === "string" ? [{ id: item.id, name: typeof item.name === "string" ? item.name : item.id }] : []);
    const activeTheme = themes.find((item) => item.id === theme)?.id ?? themes[0]?.id;
    const raw = new Map<string, string>();
    for (const item of Array.isArray(color.tokens) ? color.tokens : []) {
      if (!record(item)) continue; const name = tokenName(item.name); if (!name || raw.has(name)) continue;
      const themed = record(item.value) ? item.value : undefined;
      const value = typeof item.value === "string" ? item.value : themed ? (activeTheme ? themed[activeTheme] : undefined) ?? themes.map((item) => themed[item.id]).find((value) => typeof value === "string") ?? Object.values(themed).find((value) => typeof value === "string") : undefined;
      if (typeof value === "string") raw.set(name, value.trim());
    }
    const resolve = (name: string, visited = new Set<string>()): string | undefined => { if (visited.has(name)) return undefined; visited.add(name); const value = raw.get(name); if (!value) return undefined; const reference = /^\{(.+)\}$/.exec(value); if (reference) { const refName = tokenName(reference[1]); return refName ? resolve(refName, visited) : undefined; } return /^[^;{}<>]+$/.test(value) ? value : undefined; };
    const colors = [...raw.keys()].flatMap((name) => { const value = resolve(name); return value ? [{ name, value, css: `var(--${name})` }] : []; });
    const typography = record(data.type) ? data.type : {};
    const families = record(typography.families) ? typography.families : {};
    const type: DesignTypeToken[] = [];
    for (const group of Array.isArray(typography.groups) ? typography.groups : []) {
      if (!record(group)) continue;
      for (const style of Array.isArray(group.styles) ? group.styles : []) {
        if (!record(style) || typeof style.name !== "string") continue;
        const fontSize = cssLength(style.fontSize); if (!fontSize) continue;
        const family = families[String(style.family ?? group.family ?? "")];
        const styles: Record<string, string> = { "font-size": fontSize };
        if (typeof family === "string") styles["font-family"] = family;
        if (typeof style.fontWeight === "string" || typeof style.fontWeight === "number") styles["font-weight"] = String(style.fontWeight);
        if (typeof style.lineHeight === "number") styles["line-height"] = String(style.lineHeight); else if (cssLength(style.lineHeight)) styles["line-height"] = cssLength(style.lineHeight)!;
        if (cssLength(style.letterSpacing)) styles["letter-spacing"] = cssLength(style.letterSpacing)!;
        if (typeof style.fontStyle === "string") styles["font-style"] = style.fontStyle;
        type.push({ name: style.name, group: String(group.name ?? "Type"), styles });
      }
    }
    let css: string | undefined; try { css = compileSystemCss(normalizeSystemTokens(data), activeTheme); } catch { /* Retain readable colors from older systems. */ }
    return [{ css, name: typeof data.name === "string" ? data.name : path.split("/").slice(-2, -1)[0] || "Design system", path, colors, type, themes, theme: activeTheme }];
  });
}
export function designTokenCss(systems: DesignTokenSystem[]): string { return systems.map(system => system.css ?? `:root{${system.colors.map(color => `--${color.name}:${color.value}`).join(";")}}`).join("\n"); }
