import { useEffect, useRef, useState } from "react";
import { IconCheck, IconChevronDown, IconContrast, IconMoon, IconSun } from "@tabler/icons-react";
import { useLocale } from "../../locale";
import type { CanvasPreferences } from "../core/canvasPreferences";

/** A preview preference: the document's per-board theme values remain authored. One pill naming the theme, and a menu. */
export function DesignPageThemeControl({ value, onChange }: {
  value: CanvasPreferences["pageTheme"];
  onChange: (value: CanvasPreferences["pageTheme"]) => void;
}) {
  const { text } = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const options = [
    { id: "original", label: text("原始", "Original"), Icon: IconContrast },
    { id: "light", label: text("日间", "Day"), Icon: IconSun },
    { id: "dark", label: text("夜间", "Night"), Icon: IconMoon },
  ] as const;
  const current = options.find((option) => option.id === value) ?? options[0];
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open]);
  return <div ref={root} className="spark-dc-page-theme" onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); } }}>
    <button type="button" className="spark-dc-page-theme-button" aria-haspopup="menu" aria-expanded={open} title={text("统一切换全部页面的预览主题", "Switch the preview theme for all pages")} aria-label={`${text("页面主题", "Page theme")}: ${current.label}`} onClick={() => setOpen(!open)}>
      <current.Icon size={16} aria-hidden="true" /><b>{current.label}</b><IconChevronDown className="spark-dc-caret" size={13} aria-hidden="true" />
    </button>
    {open && <div className="spark-dc-menu spark-dc-theme-menu" role="menu">
      {options.map(({ id, label, Icon }) => <button key={id} type="button" role="menuitemradio" aria-checked={value === id} onClick={() => { onChange(id); setOpen(false); }}>
        <Icon size={16} aria-hidden="true" /><span>{label}</span>{value === id && <IconCheck className="spark-dc-page-check" size={15} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}
