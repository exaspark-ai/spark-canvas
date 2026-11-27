/** Loaded only when formatting is requested; opening Code never rewrites the source. */
export async function formatDesignCode(source: string): Promise<string> {
  const [{ format }, html, babel, estree, postcss] = await Promise.all([
    import("prettier/standalone"),
    import("prettier/plugins/html"),
    import("prettier/plugins/babel"),
    import("prettier/plugins/estree"),
    import("prettier/plugins/postcss"),
  ]);
  return format(source, {
    parser: "html", plugins: [html, babel, estree, postcss],
    printWidth: 80, tabWidth: 2, htmlWhitespaceSensitivity: "css",
  });
}
