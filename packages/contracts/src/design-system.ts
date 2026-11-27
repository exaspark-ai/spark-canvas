export const SPARK_SYSTEM_SECTIONS = [
  "color",
  "type",
  "space",
  "radius",
  "shadow",
  "size",
  "layout",
  "leading",
] as const;
export type SparkSystemSection = (typeof SPARK_SYSTEM_SECTIONS)[number];
export interface SparkSystemToken {
  name: string;
  value?: string | number | Record<string, string>;
  group?: string;
  notes?: string;
  [key: string]: unknown;
}
export interface SparkSystemTokens {
  name: string;
  version: number;
  color: {
    themes: { id: string; name: string }[];
    tokens: SparkSystemToken[];
    [key: string]: unknown;
  };
  type: {
    families: Record<string, string>;
    groups: {
      name: string;
      family?: string;
      styles: SparkSystemToken[];
      [key: string]: unknown;
    }[];
    [key: string]: unknown;
  };
  space: { tokens: SparkSystemToken[] };
  radius: { tokens: SparkSystemToken[] };
  shadow: { tokens: SparkSystemToken[] };
  size: { tokens: SparkSystemToken[] };
  layout: { tokens: SparkSystemToken[] };
  leading: { tokens: SparkSystemToken[] };
  [key: string]: unknown;
}
export interface SparkSystemFile {
  path: string;
  size: number;
  kind: "image" | "font" | "source" | "document" | "data";
  sha: string;
}
export interface SparkSystemDocument {
  id: string;
  name: string;
  revision: string;
  tokens: SparkSystemTokens;
  readme: string;
  files: SparkSystemFile[];
  components: {
    name: string;
    preview: string;
    width: number;
    height: number;
    notes: string;
  }[];
  warnings: string[];
}
export const isSparkSystemId = (id: string) => /^[a-z][a-z0-9-]{0,63}$/.test(id);
export const isSparkSystemFile = (file: string) =>
  !/[\\%?#\u0000-\u001f\u007f]/.test(file) &&
  !file.startsWith("/") &&
  file
    .split("/")
    .every((p) => !!p && p !== "." && p !== ".." && !p.startsWith(".")) &&
  /\.(html|css|js|mjs|jsx|tsx|ts|json|md|txt|svg|png|jpe?g|webp|gif|avif|woff2?|ttf|otf)$/i.test(
    file,
  );
export const isSparkSystemTextFile = (file: string) =>
  /\.(html|css|js|mjs|jsx|tsx|ts|json|md|txt|svg)$/i.test(file);
export const systemRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function normalizeSystemTokens(input: unknown): SparkSystemTokens {
  if (!systemRecord(input)) throw new Error("Expected a design token object.");
  const result = {
    ...input,
    name:
      typeof input.name === "string" ? input.name : "Untitled design system",
    version: typeof input.version === "number" ? input.version : 1,
  } as SparkSystemTokens;
  const tokens = (v: unknown) =>
    (Array.isArray(v)
      ? v
      : systemRecord(v) && Array.isArray(v.tokens)
        ? v.tokens
        : []
    ).map((t) => {
      if (
        !systemRecord(t) ||
        typeof t.name !== "string" ||
        !/^[a-zA-Z_][\w-]*$/.test(t.name)
      )
        throw new Error("Token names must be CSS identifiers.");
      return { ...t } as SparkSystemToken;
    });
  for (const section of SPARK_SYSTEM_SECTIONS.filter((s) => s !== "type")) {
    const v = input[section];
    (result as Record<string, unknown>)[section] = {
      ...(systemRecord(v) ? v : {}),
      tokens: tokens(v),
    };
    if (section === "color") {
      const themes =
        systemRecord(v) && Array.isArray(v.themes)
          ? v.themes
          : [{ id: "light", name: "Light" }];
      result.color.themes = themes.map((t) => {
        if (
          !systemRecord(t) ||
          typeof t.id !== "string" ||
          !/^[a-zA-Z_][\w-]*$/.test(t.id)
        )
          throw new Error("Invalid theme ID.");
        return { ...t, id: t.id, name: String(t.name ?? t.id) };
      });
    }
  }
  const type = systemRecord(input.type) ? input.type : {};
  result.type = {
    ...type,
    families: systemRecord(type.families)
      ? Object.fromEntries(
          Object.entries(type.families).filter(
            (e): e is [string, string] => typeof e[1] === "string",
          ),
        )
      : {},
    groups: (Array.isArray(type.groups) ? type.groups : []).map((g) => {
      if (!systemRecord(g)) throw new Error("Invalid type group.");
      return { ...g, name: String(g.name ?? "Type"), styles: tokens(g.styles) };
    }),
  };
  const names = new Set<string>();
  for (const section of SPARK_SYSTEM_SECTIONS)
    for (const token of systemSectionTokens(result, section)) {
      if (names.has(token.name))
        throw new Error(`Duplicate token: ${token.name}`);
      names.add(token.name);
    }
  return result;
}
export function systemSectionTokens(
  tokens: SparkSystemTokens,
  section: SparkSystemSection,
): SparkSystemToken[] {
  return section === "type"
    ? tokens.type.groups.flatMap((g) => g.styles)
    : tokens[section].tokens;
}
const cssValue = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v)
    ? String(v)
    : typeof v === "string" && !/[;{}<>\u0000]/.test(v)
      ? v.trim()
      : undefined;
/** Emit variables from structured data only; documentation never becomes executable CSS. */
export function compileSystemCss(
  tokens: SparkSystemTokens,
  activeTheme?: string,
): string {
  const emit = (theme: string) => {
    const raw = new Map<string, string>();
    for (const section of SPARK_SYSTEM_SECTIONS.filter((s) => s !== "type"))
      for (const t of systemSectionTokens(tokens, section)) {
        const value = systemRecord(t.value) ? t.value[theme] : t.value;
        if (typeof value === "string" && /^\{[\w-]+\}$/.test(value))
          raw.set(t.name, value);
        else {
          const v = cssValue(value);
          if (v !== undefined)
            raw.set(
              t.name,
              typeof value === "number" &&
                ["space", "radius", "size", "layout"].includes(section)
                ? `${v}px`
                : v,
            );
        }
      }
    const resolve = (
      name: string,
      chain = new Set<string>(),
    ): string | undefined => {
      if (chain.has(name)) throw new Error(`Circular token alias: ${name}`);
      chain.add(name);
      const v = raw.get(name);
      if (v === undefined) throw new Error(`Missing token alias: ${name}`);
      const alias = /^\{([\w-]+)\}$/.exec(v);
      return alias ? resolve(alias[1], chain) : v;
    };
    const declarations = [...raw.keys()].map(
      (name) => `--${name}:${resolve(name)}`,
    );
    for (const [name, family] of Object.entries(tokens.type.families))
      if (/^[\w-]+$/.test(name) && cssValue(family))
        declarations.push(`--font-${name}:${family}`);
    for (const group of tokens.type.groups)
      for (const style of group.styles) {
        for (const [field, suffix] of Object.entries({
          fontSize: "size",
          fontWeight: "weight",
          lineHeight: "leading",
          letterSpacing: "tracking",
          fontStyle: "style",
        })) {
          const value = style[field],
            safe = cssValue(value);
          if (safe !== undefined)
            declarations.push(
              `--${style.name}-${suffix}:${typeof value === "number" && ["fontSize", "letterSpacing"].includes(field) ? `${safe}px` : safe}`,
            );
        }
        const family =
          tokens.type.families[String(style.family ?? group.family ?? "")];
        if (cssValue(family))
          declarations.push(`--${style.name}-family:${family}`);
      }
    return declarations.join("; ");
  };
  const themes = tokens.color.themes.length
    ? tokens.color.themes
    : [{ id: "light", name: "Light" }];
  if (activeTheme)
    return `:root { ${emit(themes.find((t) => t.id === activeTheme)?.id ?? themes[0].id)} }\n`;
  return (
    themes
      .map(
        (t, i) =>
          `${i === 0 ? ":root, " : ""}[data-theme="${t.id}"] { ${emit(t.id)} }`,
      )
      .join("\n") + "\n"
  );
}
