import { useLocale } from "../../locale";

const fonts = [
  { name: "system-ui", zh: "系统字体", en: "System font", value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { name: "Arial", value: "Arial, sans-serif" },
  { name: "Helvetica Neue", value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { name: "Verdana", value: "Verdana, sans-serif" },
  { name: "Trebuchet MS", value: '"Trebuchet MS", sans-serif' },
  { name: "Georgia", value: "Georgia, serif" },
  { name: "Times New Roman", value: '"Times New Roman", serif' },
  { name: "Courier New", value: '"Courier New", monospace' },
  { name: "monospace", zh: "等宽字体", en: "Monospace", value: 'ui-monospace, "SFMono-Regular", Consolas, monospace' },
  { name: "PingFang SC", zh: "苹方", en: "PingFang SC", value: '"PingFang SC", "Microsoft YaHei", sans-serif' },
  { name: "Microsoft YaHei", zh: "微软雅黑", en: "Microsoft YaHei", value: '"Microsoft YaHei", "PingFang SC", sans-serif' },
  { name: "Songti SC", zh: "宋体", en: "Songti SC", value: '"Songti SC", SimSun, serif' },
];

function firstFamily(value: string) {
  return value.split(",")[0].trim().replace(/^["']|["']$/g, "");
}
function findFont(value: string) {
  let name = firstFamily(value).toLowerCase();
  if (["-apple-system", "blinkmacsystemfont", "sans-serif"].includes(name)) name = "system-ui";
  if (name === "ui-monospace") name = "monospace";
  return fonts.find((font) => font.name.toLowerCase() === name);
}

export function designFontLabel(value: string, text: (zh: string, en: string) => string) {
  const font = findFont(value);
  return font ? text(font.zh ?? font.name, font.en ?? font.name) : firstFamily(value) || text("默认字体", "Default font");
}

/** Keep the current project's font stack intact until a different family is chosen. */
export function DesignFontSelect({ label, value, onChange, className }: {
  label: string; value: string; onChange: (value: string) => void; className?: string;
}) {
  const { text } = useLocale();
  const current = findFont(value);
  return <select aria-label={label} className={className} value={value} onChange={(event) => onChange(event.target.value)}>
    {!current && <option value={value}>{designFontLabel(value, text)}</option>}
    {fonts.map((font) => <option key={font.name} value={font === current ? value : font.value} style={{ fontFamily: font.value }}>{text(font.zh ?? font.name, font.en ?? font.name)}</option>)}
  </select>;
}
