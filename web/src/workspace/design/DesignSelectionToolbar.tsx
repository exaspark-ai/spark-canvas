import { DesignTooltip } from "./DesignTooltip";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  IconAlignCenter, IconAlignJustified, IconAlignLeft, IconAlignRight, IconArrowDown, IconArrowRight,
  IconBold, IconBorderAll, IconBorderCornerRounded, IconChevronDown, IconDots, IconMessageCircle,
  IconItalic, IconLayoutGrid, IconLayoutList, IconPhoto, IconUnderline, IconX,
} from "@tabler/icons-react";
import { CANVAS_NOTE_COLOR_NAMES, CANVAS_NOTE_INK, CANVAS_NOTE_WASH, CANVAS_STICKY_FILL, CANVAS_STICKY_INK, type CanvasNoteColorName } from "@spark-canvas/contracts";
import { useLocale } from "../../locale";
import { DesignFontSelect, designFontLabel } from "./DesignFontSelect";
import { designGridTrackCount, designGridTracksPatch, designLayoutPatch, type DesignElementSelection, type DesignSelectionCapabilities } from "../core/designSelection";
import "./design-selection-toolbar.css";

export interface DesignSelectionToolbarProps {
  selectionKey: string;
  position: { x: number; y: number };
  capabilities: DesignSelectionCapabilities;
  styles: Record<string, string>;
  element?: DesignElementSelection;
  disabled?: boolean;
  onSize?: (size: { width: number; height: number }) => void;
  onStyles: (patch: Record<string, string | null>) => void;
  onMore: () => void;
  showMore?: boolean;
  onAddToChat?: () => void;
}

type Popup = "type" | "color" | "fill" | "align" | "radius" | "border" | "layout" | "image" | "stroke";
const colorPalette = ["#ffffff", "#171717", "#737373", "#ef4444", "#f59e0b", "#eab308", "#84cc16", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899"];
const focusable = "button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']";

function cssLength(value: string) { return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()) ? `${value.trim()}px` : value.trim(); }
function hasPaint(value: string) {
  const compact = value.trim().replace(/\s/g, "").toLowerCase();
  return !!compact && !["transparent", "none"].includes(compact) && !/^#(?:[a-f\d]{3}0|[a-f\d]{6}00)$/.test(compact)
    && !/^rgba\([^,]+,[^,]+,[^,]+,0(?:\.0+)?\)$/.test(compact) && !/^rgba?\([^)]*\/0(?:\.0+)?%?\)$/.test(compact);
}
function colorHex(value: string) {
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  if (/^#[\da-f]{3}$/i.test(value)) return `#${value.slice(1).split("").map((character) => character.repeat(2)).join("")}`;
  const rgb = value.match(/^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/i);
  return rgb ? `#${rgb.slice(1, 4).map((channel) => Math.round(Math.max(0, Math.min(255, Number(channel)))).toString(16).padStart(2, "0")).join("")}` : "#ffffff";
}

function ValueField({ label, value, onCommit, unit, placeholder, type = "text", min }: {
  label: string; value: string; onCommit: (value: string) => void; unit?: string; placeholder?: string; type?: "text" | "number"; min?: number;
}) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (cancelled.current) { cancelled.current = false; return; }
    if (draft === value) return;
    if (type === "number" && draft && (!Number.isFinite(Number(draft)) || (min !== undefined && Number(draft) < min))) { setDraft(value); return; }
    onCommit(draft);
  };
  return <label className="spark-dc-selection-field"><span>{label}</span><span className="spark-dc-selection-input"><input aria-label={label} type={type} min={min} value={draft} placeholder={placeholder} onChange={(event) => { cancelled.current = false; setDraft(event.target.value); }} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") { cancelled.current = true; setDraft(value); } }} />{unit && <span>{unit}</span>}</span></label>;
}

function Choices({ label, value, choices, onChange }: { label: string; value: string; choices: Array<{ value: string; label: string; icon?: ReactNode }>; onChange: (value: string) => void }) {
  return <div className="spark-dc-selection-choices" role="group" aria-label={label}>{choices.map((choice) => <button key={choice.value} type="button" aria-label={choice.label} title={choice.label} aria-pressed={value === choice.value} onClick={() => onChange(choice.value)}>{choice.icon ?? choice.label}</button>)}</div>;
}

function ColorControl({ label, value, onChange, allowNone = false }: { label: string; value: string; onChange: (value: string | null) => void; allowNone?: boolean }) {
  const { text } = useLocale();
  return <div className="spark-dc-selection-color-editor">
    <div className="spark-dc-selection-color-custom"><input aria-label={text(`选择${label}`, `Choose ${label.toLowerCase()}`)} type="color" value={colorHex(value)} onChange={(event) => onChange(event.target.value)} /><ValueField label={label} value={value} onCommit={(next) => onChange(next || null)} placeholder="#000000" /></div>
    <div className="spark-dc-selection-palette" role="group" aria-label={text("颜色预设", "Color presets")}>{colorPalette.map((color) => <button type="button" key={color} aria-label={color} aria-pressed={colorHex(value) === color && !!value} title={color} style={{ backgroundColor: color }} onClick={() => onChange(color)} />)}</div>
    {allowNone && <button type="button" className="spark-dc-selection-clear" onClick={() => onChange("transparent")}><span className="spark-dc-selection-swatch is-empty" />{text("无填充", "No fill")}</button>}
  </div>;
}

/** A sticky or a title keeps its colours as names from the canvas file's palette, so only those are offered. */
function NotePalette({ label, palette, standard, value, onChange }: { label: string; palette: Readonly<Record<CanvasNoteColorName, string>>; standard: string; value: string; onChange: (value: string | null) => void }) {
  const { text } = useLocale();
  const current = colorHex(value);
  return <div className="spark-dc-selection-palette" role="group" aria-label={label}>
    <button type="button" aria-label={`${label}: ${text("默认", "Default")}`} aria-pressed={current === standard} title={text("默认", "Default")} style={{ backgroundColor: standard }} onClick={() => onChange(null)} />
    {CANVAS_NOTE_COLOR_NAMES.map((name) => <button type="button" key={name} aria-label={`${label}: ${name}`} aria-pressed={current === palette[name]} title={name} style={{ backgroundColor: palette[name] }} onClick={() => onChange(palette[name])} />)}
  </div>;
}

/** Screen-sized contextual controls; the canvas owns source edits and placement. */
export function DesignSelectionToolbar(props: DesignSelectionToolbarProps) {
  const { text } = useLocale();
  const root = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState<Popup | null>(null);
  const [popupPosition, setPopupPosition] = useState({ x: 0, y: 0, maxWidth: 270, maxHeight: 600, ready: false });
  const byKeyboard = useRef(false);
  const sizeCallback = useRef(props.onSize);
  const boxMemory = useRef({ key: props.selectionKey, painted: false });
  sizeCallback.current = props.onSize;
  const capabilities = props.capabilities;
  const note = String(capabilities.kind) === "note";
  const disabled = props.disabled || !capabilities.editable;
  const style = (name: string) => props.styles[name] ?? "";
  const set = (name: string, value: string | null) => props.onStyles({ [name]: value || null });
  const fontFamily = designFontLabel(style("font-family"), text);
  const fontSize = style("font-size").replace(/px$/, "") || "16";
  const display = style("display");
  const grid = display.includes("grid") || capabilities.grid;
  const painted = hasPaint(style("background-color")) || hasPaint(style("background-image")) ||
    style("border-style") !== "none" && !!style("border-style") && style("border-width").split(/\s+/).some((width) => parseFloat(width) > 0);
  if (boxMemory.current.key !== props.selectionKey) boxMemory.current = { key: props.selectionKey, painted };
  else if (painted) boxMemory.current.painted = true;
  const boxedText = !capabilities.text || note || boxMemory.current.painted || capabilities.kind === "button" || capabilities.kind === "input";
  const AlignmentIcon = style("text-align") === "center" ? IconAlignCenter : style("text-align") === "right" || style("text-align") === "end" ? IconAlignRight : style("text-align") === "justify" ? IconAlignJustified : IconAlignLeft;

  useEffect(() => { setOpen(null); }, [props.selectionKey]);
  useEffect(() => { if (disabled) setOpen(null); }, [disabled]);
  useLayoutEffect(() => {
    if (!root.current) return;
    const report = () => { if (root.current) sizeCallback.current?.({ width: root.current.offsetWidth, height: root.current.offsetHeight }); };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!open || !popup.current || !trigger.current) return;
    const editor = root.current?.closest<HTMLElement>(".spark-design-editor");
    const place = () => {
      if (!popup.current || !trigger.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const rect = popup.current.getBoundingClientRect();
      const editorRect = editor?.getBoundingClientRect();
      const visual = window.visualViewport;
      const viewportLeft = visual?.offsetLeft ?? 0, viewportTop = visual?.offsetTop ?? 0;
      const viewportRight = viewportLeft + (visual?.width ?? window.innerWidth);
      const viewportBottom = viewportTop + (visual?.height ?? window.innerHeight);
      const left = Math.max(viewportLeft, editorRect?.left ?? viewportLeft) + 12;
      const top = Math.max(viewportTop, editorRect?.top ?? viewportTop) + 12;
      const right = Math.min(viewportRight, editorRect?.right ?? viewportRight) - 12;
      const bottom = Math.min(viewportBottom, editorRect?.bottom ?? viewportBottom) - 12;
      const maxWidth = Math.max(1, right - left), maxHeight = Math.max(1, bottom - top);
      const width = Math.min(rect.width, maxWidth), height = Math.min(rect.height, maxHeight);
      const x = Math.max(left, Math.min(anchor.left, right - width));
      const below = anchor.bottom + 8;
      const desiredY = below + height <= bottom ? below : anchor.top - height - 8;
      const y = Math.max(top, Math.min(desiredY, bottom - height));
      setPopupPosition((current) => current.x === x && current.y === y && current.maxWidth === maxWidth && current.maxHeight === maxHeight && current.ready ? current : { x, y, maxWidth, maxHeight, ready: true });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(popup.current);
    if (editor) observer.observe(editor);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open, props.position.x, props.position.y]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(null); };
    // An opaque artboard frame does not bubble pointer events into the parent.
    const blur = () => { if (document.activeElement instanceof HTMLIFrameElement) setOpen(null); };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", blur);
    return () => { document.removeEventListener("pointerdown", outside, true); window.removeEventListener("blur", blur); };
  }, [open]);
  useEffect(() => { if (open && popupPosition.ready && byKeyboard.current) { byKeyboard.current = false; popup.current?.querySelector<HTMLElement>(focusable)?.focus(); } }, [open, popupPosition.ready]);

  function close(restoreFocus = false) { setOpen(null); if (restoreFocus) trigger.current?.focus(); }
  function toggle(name: Popup, button: HTMLButtonElement, keyboard = false) {
    trigger.current = button;
    byKeyboard.current = keyboard;
    setPopupPosition((current) => ({ ...current, ready: false }));
    setOpen((current) => current === name ? null : name);
  }
  function toolbarKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (event.key === "Escape" && open) { event.preventDefault(); close(true); return; }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const owner = open && popup.current?.contains(event.target as Node) ? popup.current : root.current?.querySelector<HTMLElement>(".spark-dc-selection-strip");
    const controls = Array.from(owner?.querySelectorAll<HTMLElement>(focusable) ?? []);
    const index = controls.indexOf(event.target as HTMLElement);
    if (index < 0 || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? controls.length - 1 : (index + (event.key === "ArrowLeft" ? -1 : 1) + controls.length) % controls.length;
    controls[next]?.focus();
  }
  function tool(name: Popup, label: string, children: ReactNode, className = "") {
    return <DesignTooltip label={labels[name]}><button type="button" className={`spark-dc-selection-tool ${className}`} aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open === name} disabled={disabled} onClick={(event) => toggle(name, event.currentTarget, event.detail === 0)} onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); if (open === name) popup.current?.querySelector<HTMLElement>(focusable)?.focus(); else toggle(name, event.currentTarget, true); } }}>{children}</button></DesignTooltip>;
  }
  const separator = <span className="spark-dc-selection-divider" aria-hidden="true" />;
  const strokeProperty = capabilities.kind === "line" || capabilities.kind === "shape" ? "stroke" : "border-color";
  const strokeWidthProperty = strokeProperty === "stroke" ? "stroke-width" : "border-width";
  const fillProperty = capabilities.kind === "shape" ? "fill" : "background-color";
  const normalizedElement = props.element ?? { boardId: "", nodeId: "", tagName: "div", text: "", styles: props.styles };

  const labels: Record<Popup, readonly [string, string]> = {
    type: ["文字样式", "Text style"], color: ["文字颜色", "Text color"], fill: ["填充", "Fill"], align: ["文字对齐", "Text alignment"],
    radius: ["圆角", "Corner radius"], border: ["边框", "Border"], layout: ["布局", "Layout"], image: ["图像适配", "Image fit"], stroke: ["描边", "Stroke"],
  };
  const titles = Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, text(...label)])) as Record<Popup, string>;
  return <div ref={root} className="spark-dc-selection-toolbar" data-spark-selection-toolbar="" style={{ left: props.position.x, top: props.position.y }} onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onKeyDown={toolbarKeyDown} onWheel={(event) => event.stopPropagation()}>
    <div className="spark-dc-selection-strip" role="toolbar" aria-label={text("选中对象操作", "Selection actions")} aria-orientation="horizontal">
      {props.onAddToChat && <><DesignTooltip label={["交给 Codex", "Ask Codex"]}><button type="button" className="spark-dc-selection-tool spark-dc-selection-ask" aria-label={text("交给 Codex", "Ask Codex")} onClick={() => { close(); props.onAddToChat?.(); }}><IconMessageCircle size={16} stroke={1.7} /><span>{text("交给 Codex", "Ask Codex")}</span></button></DesignTooltip><span className="spark-dc-selection-gap" aria-hidden="true" /></>}
      {capabilities.text && !note && <>{tool("type", titles.type, <><span>{fontFamily}</span><IconChevronDown size={13} /></>, "spark-dc-selection-font")}{tool("type", titles.type, <span>{fontSize}</span>, "spark-dc-selection-size")}<DesignTooltip label={["粗体", "Bold"]}><button type="button" className="spark-dc-selection-tool" disabled={disabled} aria-label={text("粗体", "Bold")} aria-pressed={Number(style("font-weight")) >= 700 || style("font-weight") === "bold"} onClick={() => set("font-weight", Number(style("font-weight")) >= 700 || style("font-weight") === "bold" ? "400" : "700")}><IconBold size={16} /></button></DesignTooltip>{tool("color", titles.color, <span className="spark-dc-selection-swatch" style={{ background: style("color") || "#171717" }} />)}</>}
      {capabilities.text && note && <>{tool("type", titles.type, <><span>{fontSize}</span><IconChevronDown size={13} /></>, "spark-dc-selection-note-size")}{tool("color", titles.color, <span className="spark-dc-selection-swatch" style={{ background: style("color") || "#171717" }} />)}</>}
      {note && <><DesignTooltip label={["粗体", "Bold"]}><button type="button" className="spark-dc-selection-tool" disabled={disabled} aria-label={text("粗体", "Bold")} aria-pressed={Number(style("font-weight")) >= 700 || style("font-weight") === "bold"} onClick={() => set("font-weight", Number(style("font-weight")) >= 700 || style("font-weight") === "bold" ? "400" : "700")}><IconBold size={20} /></button></DesignTooltip><DesignTooltip label={["斜体", "Italic"]}><button type="button" className="spark-dc-selection-tool" disabled={disabled} aria-label={text("斜体", "Italic")} aria-pressed={style("font-style") === "italic"} onClick={() => set("font-style", style("font-style") === "italic" ? "normal" : "italic")}><IconItalic size={20} /></button></DesignTooltip>{separator}</>}
      {capabilities.fill && boxedText && tool("fill", titles.fill, <span className="spark-dc-selection-swatch" style={{ background: style(fillProperty) || "transparent" }} />)}
      {capabilities.text && !note && tool("align", titles.align, <AlignmentIcon size={16} stroke={1.7} />)}
      {capabilities.layout && boxedText && tool("layout", titles.layout, grid ? <IconLayoutGrid size={22} stroke={1.6} /> : <IconLayoutList size={22} stroke={1.6} />)}
      {capabilities.image && tool("image", titles.image, <IconPhoto size={22} stroke={1.6} />)}
      {capabilities.radius && boxedText && <>{separator}{tool("radius", titles.radius, <IconBorderCornerRounded size={23} stroke={1.6} />)}</>}
      {capabilities.border && boxedText && tool("border", titles.border, <IconBorderAll size={22} stroke={1.6} />)}
      {capabilities.stroke && tool("stroke", titles.stroke, <span className="spark-dc-selection-stroke" style={{ borderColor: style(strokeProperty) || style("color") || "currentColor" }} />)}
      {props.showMore !== false && <DesignTooltip label={["更多属性", "More properties"]}><button type="button" className="spark-dc-selection-tool" aria-label={text("更多属性", "More properties")} title={text("更多属性", "More properties")} onClick={() => { close(); props.onMore(); }}><IconDots size={16} stroke={1.7} /></button></DesignTooltip>}
    </div>
    {open && <div ref={popup} className={`spark-dc-selection-popover spark-dc-selection-popover-${open}`} role="dialog" aria-label={titles[open]} style={{ left: popupPosition.x, top: popupPosition.y, maxWidth: popupPosition.maxWidth, maxHeight: popupPosition.maxHeight, visibility: popupPosition.ready ? "visible" : "hidden" }}>
      <div className="spark-dc-selection-popover-heading"><span>{titles[open]}</span><button type="button" aria-label={text("关闭", "Close")} onClick={() => close(true)}><IconX size={15} /></button></div>
      {open === "type" && note && <><ValueField label={text("字号", "Font size")} value={style("font-size").replace(/px$/, "")} onCommit={(value) => set("font-size", cssLength(value))} unit="px" /><Choices label={text("字号预设", "Font size presets")} value={style("font-size")} onChange={(value) => set("font-size", value)} choices={[14, 24, 40, 72, 120].map((value) => ({ value: `${value}px`, label: String(value) }))} /></>}
      {open === "type" && !note && <>
        <label className="spark-dc-selection-field"><span>{text("字体", "Font")}</span><DesignFontSelect label={text("字体", "Font family")} value={style("font-family")} onChange={(value) => set("font-family", value)} /></label>
        <div className="spark-dc-selection-field-grid"><label className="spark-dc-selection-field"><span>{text("字重", "Weight")}</span><select aria-label={text("字重", "Weight")} value={style("font-weight") || "400"} onChange={(event) => set("font-weight", event.target.value)}>{[["100", "Thin"], ["200", "Extra light"], ["300", "Light"], ["400", "Regular"], ["500", "Medium"], ["600", "Semibold"], ["700", "Bold"], ["800", "Extra bold"], ["900", "Black"]].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><ValueField label={text("字号", "Size")} value={style("font-size").replace(/px$/, "")} onCommit={(value) => set("font-size", cssLength(value))} unit="px" /></div>
        <div className="spark-dc-selection-field-grid"><ValueField label={text("行高", "Line height")} value={style("line-height")} onCommit={(value) => set("line-height", value)} placeholder="normal" /><ValueField label={text("字距", "Letter spacing")} value={style("letter-spacing").replace(/px$/, "")} onCommit={(value) => set("letter-spacing", cssLength(value))} unit="px" placeholder="normal" /></div>
        <div className="spark-dc-selection-choices" role="group" aria-label={text("文字格式", "Text formatting")}><DesignTooltip label={["粗体", "Bold"]}><button type="button" aria-label={text("粗体", "Bold")} aria-pressed={Number(style("font-weight")) >= 700 || style("font-weight") === "bold"} onClick={() => set("font-weight", Number(style("font-weight")) >= 700 || style("font-weight") === "bold" ? "400" : "700")}><IconBold size={18} /></button></DesignTooltip><DesignTooltip label={["斜体", "Italic"]}><button type="button" aria-label={text("斜体", "Italic")} aria-pressed={style("font-style") === "italic"} onClick={() => set("font-style", style("font-style") === "italic" ? "normal" : "italic")}><IconItalic size={18} /></button></DesignTooltip><button type="button" aria-label={text("下划线", "Underline")} aria-pressed={style("text-decoration-line").includes("underline") || style("text-decoration").includes("underline")} onClick={() => set("text-decoration-line", style("text-decoration-line").includes("underline") || style("text-decoration").includes("underline") ? "none" : "underline")}><IconUnderline size={18} /></button></div>
      </>}
      {open === "color" && (note ? <NotePalette label={titles.color} palette={CANVAS_NOTE_INK} standard={capabilities.fill ? CANVAS_STICKY_INK : "#171717"} value={style("color")} onChange={(value) => set("color", value)} /> : <ColorControl label={titles.color} value={style("color")} onChange={(value) => set("color", value)} />)}
      {open === "fill" && (note ? <NotePalette label={titles.fill} palette={CANVAS_NOTE_WASH} standard={CANVAS_STICKY_FILL} value={style(fillProperty)} onChange={(value) => set(fillProperty, value)} /> : <ColorControl label={titles.fill} value={style(fillProperty)} onChange={(value) => set(fillProperty, value)} allowNone />)}
      {open === "align" && <Choices label={titles.align} value={style("text-align")} onChange={(value) => set("text-align", value)} choices={[["left", text("左对齐", "Align left"), IconAlignLeft], ["center", text("居中", "Align center"), IconAlignCenter], ["right", text("右对齐", "Align right"), IconAlignRight], ["justify", text("两端对齐", "Justify"), IconAlignJustified]].map(([value, label, Icon]) => { const Glyph = Icon as typeof IconAlignLeft; return { value: String(value), label: String(label), icon: <Glyph size={21} /> }; })} />}
      {open === "radius" && <><ValueField label={titles.radius} value={style("border-radius").replace(/px$/, "")} unit="px" onCommit={(value) => set("border-radius", cssLength(value))} /><Choices label={text("圆角预设", "Radius presets")} value={style("border-radius")} onChange={(value) => set("border-radius", value)} choices={[0, 4, 8, 12, 16, 24].map((value) => ({ value: `${value}px`, label: String(value) }))} /><button className="spark-dc-selection-clear" type="button" onClick={() => set("border-radius", "9999px")}>{text("胶囊圆角", "Pill radius")}</button></>}
      {open === "border" && <>
        <Choices label={text("边框样式", "Border style")} value={style("border-style") || "none"} onChange={(value) => props.onStyles({ "border-style": value, ...(value !== "none" && (!parseFloat(style("border-width")) || style("border-width") === "0px") ? { "border-width": "1px" } : {}) })} choices={[{ value: "none", label: text("无", "None") }, { value: "solid", label: text("实线", "Solid") }, { value: "dashed", label: text("虚线", "Dashed") }, { value: "dotted", label: text("点线", "Dotted") }]} />
        <ValueField label={text("线宽", "Width")} value={style("border-width").replace(/px$/, "")} unit="px" onCommit={(value) => props.onStyles({ "border-width": cssLength(value), "border-style": style("border-style") && style("border-style") !== "none" ? style("border-style") : "solid" })} />
        <ColorControl label={text("边框颜色", "Border color")} value={style("border-color")} onChange={(value) => set("border-color", value)} />
      </>}
      {open === "stroke" && <><ValueField label={text("线宽", "Stroke width")} value={style(strokeWidthProperty).replace(/px$/, "")} unit="px" onCommit={(value) => set(strokeWidthProperty, cssLength(value))} /><ColorControl label={text("描边颜色", "Stroke color")} value={style(strokeProperty) || style("color")} onChange={(value) => set(strokeProperty, value)} /></>}
      {open === "image" && <label className="spark-dc-selection-field"><span>{text("适配", "Fit")}</span><select aria-label={text("图像适配", "Image fit")} value={style("object-fit") || "fill"} onChange={(event) => set("object-fit", event.target.value)}><option value="cover">{text("填满", "Cover")}</option><option value="contain">{text("完整显示", "Contain")}</option><option value="fill">{text("拉伸", "Stretch")}</option><option value="none">{text("原始尺寸", "Original size")}</option><option value="scale-down">{text("缩小适配", "Scale down")}</option></select></label>}
      {open === "layout" && <>
        <label className="spark-dc-selection-field"><span>{text("布局", "Layout")}</span><select aria-label={text("布局类型", "Layout type")} value={grid ? "grid" : display.includes("flex") ? "stack" : "none"} onChange={(event) => props.onStyles(designLayoutPatch(normalizedElement, event.target.value as "none" | "stack" | "grid"))}><option value="none">{text("常规", "Flow")}</option><option value="stack">{text("堆叠", "Stack")}</option><option value="grid">{text("网格", "Grid")}</option></select></label>
        {!grid && display.includes("flex") && <><Choices label={text("排列方向", "Direction")} value={style("flex-direction") || "row"} onChange={(value) => set("flex-direction", value)} choices={[{ value: "row", label: text("横向", "Horizontal"), icon: <IconArrowRight size={19} /> }, { value: "column", label: text("纵向", "Vertical"), icon: <IconArrowDown size={19} /> }]} /><label className="spark-dc-selection-field"><span>{text("换行", "Wrap")}</span><select aria-label={text("换行", "Wrap")} value={style("flex-wrap") || "nowrap"} onChange={(event) => set("flex-wrap", event.target.value)}><option value="nowrap">{text("不换行", "No wrap")}</option><option value="wrap">{text("换行", "Wrap")}</option><option value="wrap-reverse">{text("反向换行", "Reverse wrap")}</option></select></label></>}
        {grid && <div className="spark-dc-selection-field-grid"><ValueField label={text("列数", "Columns")} type="number" min={1} value={String(designGridTrackCount(style("grid-template-columns")) ?? "")} onCommit={(value) => value && props.onStyles(designGridTracksPatch("columns", Number(value)))} placeholder={text("自动", "Auto")} /><ValueField label={text("行数", "Rows")} type="number" min={1} value={String(designGridTrackCount(style("grid-template-rows")) ?? "")} onCommit={(value) => value && props.onStyles(designGridTracksPatch("rows", Number(value)))} placeholder={text("自动", "Auto")} /></div>}
        {(grid || display.includes("flex")) && <>
          <label className="spark-dc-selection-field"><span>{text("对齐", "Align")}</span><select aria-label={text("布局对齐", "Layout alignment")} value={style("align-items") || "stretch"} onChange={(event) => set("align-items", event.target.value)}><option value="flex-start">{text("起点", "Start")}</option><option value="center">{text("居中", "Center")}</option><option value="flex-end">{text("终点", "End")}</option><option value="stretch">{text("拉伸", "Stretch")}</option><option value="baseline">{text("基线", "Baseline")}</option></select></label>
          <label className="spark-dc-selection-field"><span>{text("分布", "Justify")}</span><select aria-label={text("布局分布", "Layout distribution")} value={style("justify-content") || "flex-start"} onChange={(event) => set("justify-content", event.target.value)}><option value="flex-start">{text("起点", "Start")}</option><option value="center">{text("居中", "Center")}</option><option value="flex-end">{text("终点", "End")}</option><option value="space-between">{text("两端分布", "Space between")}</option><option value="space-around">{text("环绕分布", "Space around")}</option><option value="space-evenly">{text("均匀分布", "Space evenly")}</option></select></label>
          <ValueField label={text("间距", "Gap")} value={style("gap").replace(/px$/, "")} unit="px" onCommit={(value) => set("gap", cssLength(value))} />
        </>}
        <ValueField label={text("内边距", "Padding")} value={style("padding")} onCommit={(value) => set("padding", cssLength(value))} placeholder="0px" />
      </>}
    </div>}
  </div>;
}
