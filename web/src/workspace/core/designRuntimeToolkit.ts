/**
 * Template helpers for the artboard runtime: the holes, text, attributes, styles, event names and render errors of
 * a `.dc.html` file. The runtime executes inside an opaque-origin iframe, which receives this
 * function through `toString()`: it must stay self-contained (no imports, no outer references).
 */
export function createDesignRuntimeToolkit() {
  const blocked = ["__proto__", "prototype", "constructor"];
  const isSpace = (character: string | undefined) => character !== undefined && /\s/.test(character);
  const member = (base: unknown, key: unknown): unknown => {
    if (base === null || base === undefined) return undefined;
    const name = typeof key === "number" ? String(key) : typeof key === "string" ? key : undefined;
    if (name === undefined || blocked.includes(name)) return undefined;
    if (typeof base === "string") return name === "length" ? base.length : /^\d+$/.test(name) ? base[Number(name)] : undefined;
    return typeof base === "object" ? (base as Record<string, unknown>)[name] : undefined;
  };
  /**
   * The value of a `{{ ... }}` hole: dotted paths (`a.b`, `a.0.b`, `a[expr]`), `$index`, the literals `true`,
   * `false`, `null`, `undefined`, numbers and quoted strings, unary `!`, `==` `!=` `===` `!==` and parentheses.
   * Everything else (`a + b`, calls, `??`, `?:`) is undefined, and nothing here ever throws.
   */
  const evaluate = (scope: Record<string, unknown>, source: string): unknown => {
    const text = String(source);
    let at = 0;
    const fail = (): never => { throw new SyntaxError("not a hole"); };
    const skip = () => { while (isSpace(text[at])) at++; };
    const string = (): string => {
      const quote = text[at]!; at++;
      let value = "";
      while (at < text.length && text[at] !== quote) {
        if (text[at] === "\\" && at + 1 < text.length) { at++; value += text[at] === "n" ? "\n" : text[at] === "t" ? "\t" : text[at]; }
        else value += text[at];
        at++;
      }
      if (text[at] !== quote) fail();
      at++;
      return value;
    };
    const primary = (): unknown => {
      skip();
      const character = text[at];
      if (character === "(") {
        at++;
        const inner = expression();
        skip();
        if (text[at] !== ")") fail();
        at++;
        return inner;
      }
      if (character === '"' || character === "'") return string();
      const number = /^-?\d+(?:\.\d+)?/.exec(text.slice(at));
      if (number) { at += number[0].length; return Number(number[0]); }
      const word = /^[A-Za-z_$][\w$]*/.exec(text.slice(at));
      if (!word) return fail();
      at += word[0].length;
      if (word[0] === "true") return true;
      if (word[0] === "false") return false;
      if (word[0] === "null") return null;
      if (word[0] === "undefined") return undefined;
      let current: unknown = Object.prototype.hasOwnProperty.call(scope, word[0]) && !blocked.includes(word[0]) ? scope[word[0]] : undefined;
      for (;;) {
        if (text[at] === ".") {
          const part = /^(?:[A-Za-z_$][\w$]*|\d+)/.exec(text.slice(at + 1));
          if (!part) return fail();
          at += 1 + part[0].length;
          current = member(current, part[0]);
        } else if (text[at] === "[") {
          at++;
          const key = expression();
          skip();
          if (text[at] !== "]") fail();
          at++;
          current = member(current, key);
        } else return current;
      }
    };
    const unary = (): unknown => {
      skip();
      if (text[at] === "!") { at++; return !unary(); }
      return primary();
    };
    const expression = (): unknown => {
      let left = unary();
      for (;;) {
        skip();
        const operator = ["===", "!==", "==", "!="].find((candidate) => text.startsWith(candidate, at));
        if (!operator) return left;
        at += operator.length;
        const right = unary();
        // Loose equality is part of the language the holes borrow from.
        left = operator === "===" ? left === right : operator === "!==" ? left !== right : operator === "==" ? left == right : left != right;
      }
    };
    try {
      const value = expression();
      skip();
      return at === text.length ? value : undefined;
    } catch { return undefined; }
  };

  /** The text a hole renders as: nothing for null, undefined, booleans and functions. */
  const textOf = (value: unknown): string => value === null || value === undefined || typeof value === "boolean" || typeof value === "function" ? "" : String(value);
  /** An attribute with a hole among other text: `?? ""`, so a missing value is empty and a boolean spells itself. */
  const attributeOf = (value: unknown): string => value === null || value === undefined || typeof value === "function" ? "" : String(value);

  /** A CSS property name from camelCase, `cssFloat` and vendor prefixes (`WebkitX`, `msX`). Custom properties stay as written. */
  const kebab = (name: string): string => {
    if (name.startsWith("--") || !/[a-z][A-Z]|^[A-Z]/.test(name)) return name;
    if (name === "cssFloat") return "float";
    const value = name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());
    return /^(?:ms|webkit|moz|o)-/.test(value) ? "-" + value : value;
  };
  /** A `style` string as declarations, tolerating camelCase names, `!important` and custom properties. */
  const parseStyle = (text: string): { name: string; value: string; important: boolean }[] => {
    const declarations: { name: string; value: string; important: boolean }[] = [];
    const parts: string[] = [];
    let depth = 0, quote = "", start = 0;
    for (let index = 0; index <= text.length; index++) {
      const character = text[index];
      if (index === text.length || character === ";" && !depth && !quote) { parts.push(text.slice(start, index)); start = index + 1; continue; }
      if (quote) { if (character === "\\") index++; else if (character === quote) quote = ""; }
      else if (character === '"' || character === "'") quote = character;
      else if (character === "(") depth++;
      else if (character === ")") depth = Math.max(0, depth - 1);
    }
    for (const part of parts) {
      const colon = part.indexOf(":");
      if (colon < 1) continue;
      const name = part.slice(0, colon).trim();
      let value = part.slice(colon + 1).trim();
      const important = /\s*!\s*important\s*$/i.test(value);
      if (important) value = value.replace(/\s*!\s*important\s*$/i, "");
      if (name && value) declarations.push({ name: kebab(name), value, important });
    }
    return declarations;
  };
  /** A style object the way React takes it: camelCase keys, numbers in pixels except where a property takes none. */
  const styleDeclarations = (value: Record<string, unknown>): { name: string; value: string; important: boolean }[] => {
    const unitless = /^(?:animation-iteration-count|aspect-ratio|border-image-outset|border-image-slice|border-image-width|box-flex|column-count|columns|fill-opacity|flex|flex-grow|flex-positive|flex-shrink|flex-negative|flex-order|font-weight|grid-area|grid-column|grid-column-end|grid-column-start|grid-row|grid-row-end|grid-row-start|line-clamp|line-height|opacity|order|orphans|stroke-dasharray|stroke-dashoffset|stroke-miterlimit|stroke-opacity|stroke-width|tab-size|widows|z-index|zoom)$/;
    const declarations: { name: string; value: string; important: boolean }[] = [];
    for (const [key, raw] of Object.entries(value)) {
      if (raw === null || raw === undefined || typeof raw === "boolean" || typeof raw === "object" || typeof raw === "function") continue;
      const name = kebab(key);
      let text = String(raw).trim();
      const important = /\s*!\s*important\s*$/i.test(text);
      if (important) text = text.replace(/\s*!\s*important\s*$/i, "");
      if (typeof raw === "number" && raw !== 0 && !name.startsWith("--") && !unitless.test(name)) text = `${raw}px`;
      if (text) declarations.push({ name, value: text, important });
    }
    return declarations;
  };

  /** The DOM event type an `on…` attribute listens for, following React's event names. */
  const eventType = (attribute: string, tag: string): string => {
    const name = attribute.replace(/-/g, "").toLowerCase().replace(/^on/, "");
    if (name === "doubleclick") return "dblclick";
    if (name === "change" && (tag === "input" || tag === "textarea")) return "input";
    // React's focus and blur bubble, which these do.
    if (name === "focus") return "focusin";
    if (name === "blur") return "focusout";
    return name;
  };

  const hostProperties = ["position", "left", "right", "top", "bottom", "inset", "width", "height", "z-index", "transform"];
  /** What an import's own `style` may say: where its box sits and how big it is, nothing else. */
  const hostStyle = (text: string): { name: string; value: string; important: boolean }[] => parseStyle(text).filter((declaration) => hostProperties.includes(declaration.name));

  /** Render errors as the host receives them: no repeats, at most ten, each at most 300 characters. */
  const normalizeErrors = (messages: readonly string[]): string[] => {
    const seen = new Set<string>(), list: string[] = [];
    for (const message of messages) {
      if (seen.has(message)) continue;
      seen.add(message);
      if (list.length < 10) list.push(message.length > 300 ? message.slice(0, 299) + "…" : message);
    }
    return list;
  };

  /** An attribute written in kebab-case, as the prop an imported component reads. */
  const camel = (name: string): string => name.replace(/-([a-z])/g, (_whole, letter: string) => letter.toUpperCase());
  return { evaluate, textOf, attributeOf, kebab, parseStyle, styleDeclarations, eventType, hostStyle, normalizeErrors, camel };
}
export type DesignRuntimeToolkit = ReturnType<typeof createDesignRuntimeToolkit>;
