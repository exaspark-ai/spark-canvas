/** Font bytes embedded in a stylesheet remain portable inside the isolated preview. */
export function isDesignFontDataUrl(value: string): boolean {
  return /^data:font\/(?:woff2?|ttf|otf);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value);
}

export function embeddedDesignFonts(css: string): { dataUrl: string; offset: number }[] {
  const fonts: { dataUrl: string; offset: number }[] = [];
  const pattern = /url\(\s*(["']?)(data:font\/[^)"'\s]+)\1\s*\)/gi;
  for (const match of css.matchAll(pattern)) {
    if (isDesignFontDataUrl(match[2])) fonts.push({ dataUrl: match[2], offset: match.index! + match[0].indexOf(match[2]) });
  }
  return fonts;
}
