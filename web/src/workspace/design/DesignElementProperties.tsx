import { useEffect, useState, type ReactNode } from "react";
import { IconAlignCenter, IconAlignLeft, IconAlignRight, IconArrowDown, IconArrowRight, IconArrowBackUp, IconBold, IconBorderAll, IconBorderCorners, IconCopy, IconItalic, IconLayoutColumns, IconLayoutRows, IconPlus, IconRestore, IconTrash, IconUnderline, IconLock, IconLockOpen, IconEye, IconEyeOff } from "@tabler/icons-react";
import { CANVAS_NOTE_COLOR_NAMES, CANVAS_NOTE_INK, CANVAS_NOTE_WASH, CANVAS_STICKY_FILL, CANVAS_STICKY_INK, type CanvasNoteColorName, type SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { useLocale } from "../../locale";
import { designTextSizeEdit } from "../core/designNoteModel";
import { designCssValue, designGridTrackCount, designGridTracksPatch, designLayoutPatch, designSizeMode, designSizePatch, getDesignElementCapabilities, type DesignElementSelection } from "../core/designSelection";
import type { DesignElementPatch } from "./designDocument";
import { DesignFontSelect } from "./DesignFontSelect";
import "./design-properties.css";

type Text = <T>(zh: T, en: T) => T;
type Patch = (patch: DesignElementPatch) => void;
interface Props { element: DesignElementSelection; onElement: Patch; onDuplicate: () => void; onDelete: () => void }
interface Option { value: string; label: string; icon?: ReactNode }

/** A field with its label inside it, as the inspector draws every value; half fields pair up two per line. */
function Row({ label, children, half = false }: { label: string; children: ReactNode; half?: boolean }) {
  return <div className={`spark-dc-property-row${half ? " is-half" : ""}`}><span className="spark-dc-property-label">{label}</span><div className="spark-dc-property-value">{children}</div></div>;
}
function Group({ title, children, onReset, action }: { title: string; children: ReactNode; onReset?: () => void; action?: ReactNode }) {
  const { text } = useLocale();
  return <section className="spark-dc-property-group"><h3><span>{title}</span>{action}{onReset && <button className="spark-dc-property-icon spark-dc-property-reset" aria-label={text(`重置${title}的修改`, `Reset ${title} overrides`)} title={text("恢复原有样式", "Restore original styles")} onClick={onReset}><IconRestore size={14} /></button>}</h3>{children}</section>;
}

/** Commit complete CSS values so intermediate edits never replace a valid declaration. */
function CssInput({ label, value, onChange, unit, placeholder, prefix, min, max, type = "text" }: { label: string; value: string; onChange: (value: string) => void; unit?: string; placeholder?: string; prefix?: ReactNode; min?: number; max?: number; type?: "text" | "number" }) {
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setDraft(value); setInvalid(false); }, [value]);
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === value.trim()) return;
    if (type === "number" && trimmed !== "" && (!Number.isFinite(Number(trimmed)) || (min !== undefined && Number(trimmed) < min) || (max !== undefined && Number(trimmed) > max))) { setInvalid(true); return; }
    const next = trimmed && unit && /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed) ? `${trimmed}${unit}` : trimmed;
    setInvalid(false); onChange(next);
  };
  return <div className={`spark-dc-property-input ${invalid ? "is-invalid" : ""}`}>{prefix && <span className="spark-dc-property-prefix" aria-hidden="true">{prefix}</span>}<input aria-label={label} aria-invalid={invalid || undefined} value={draft} type={type} min={min} max={max} step={type === "number" ? "any" : undefined} placeholder={placeholder} onChange={(event) => { setDraft(event.target.value); setInvalid(false); }} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } else if (event.key === "Escape") { event.preventDefault(); setDraft(value); setInvalid(false); event.stopPropagation(); } }} />{unit && <span className="spark-dc-property-unit">{unit}</span>}</div>;
}
function Select({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (value: string) => void }) {
  return <select className="spark-dc-property-select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{!options.some((option) => option.value === value) && <option value={value}>{value || "—"}</option>}{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
}
function Segments({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (value: string) => void }) {
  return <div className="spark-dc-property-segments" role="group" aria-label={label}>{options.map((option) => <button key={option.value} aria-label={`${label}: ${option.label}`} title={option.label} aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.icon ?? option.label}</button>)}</div>;
}
function colorHex(value: string): string {
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  if (/^#[\da-f]{3}$/i.test(value)) return `#${value.slice(1).split("").map((part) => part + part).join("")}`;
  const rgb = /^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i.exec(value);
  return rgb ? `#${rgb.slice(1, 4).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0")).join("")}` : "#ffffff";
}
/** rgb() and rgba() with full alpha read as hex, a fully transparent colour as nothing; other values stay as written. */
function shownColor(value: string): string {
  const match = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(value.trim());
  if (!match) return value.trim().toLowerCase() === "transparent" ? "" : value;
  const alpha = match[4] === undefined ? 1 : match[4].endsWith("%") ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
  if (alpha === 0) return "";
  if (alpha < 1) return value;
  return `#${[match[1], match[2], match[3]].map((part) => Number(part).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
function Color({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const { text } = useLocale();
  value = shownColor(value);
  return <div className="spark-dc-property-color"><label className="spark-dc-property-swatch"><span style={{ background: value || "transparent" }} /><input aria-label={text(`${label}取色器`, `${label} picker`)} type="color" value={colorHex(value)} onChange={(event) => onChange(event.target.value)} /></label><CssInput label={label} value={value} placeholder={text("无", "None")} onChange={onChange} /></div>;
}
/** The colours a sticky or a title can keep in the canvas file: its eight named ones, and the default. */
function NotePalette({ label, palette, standard, value, onChange }: { label: string; palette: Readonly<Record<CanvasNoteColorName, string>>; standard?: string; value?: string; onChange: (value: string | undefined) => void }) {
  const { text } = useLocale();
  const hex = value?.toLowerCase();
  return <div className="spark-dc-property-palette" role="group" aria-label={label}>
    <button type="button" className="is-default" title={text("默认", "Default")} aria-label={`${label}: ${text("默认", "Default")}`} aria-pressed={!hex || hex === standard} style={{ background: standard ?? "var(--spark-dc-text)" }} onClick={() => onChange(undefined)} />
    {CANVAS_NOTE_COLOR_NAMES.map((name) => <button type="button" key={name} title={name} aria-label={`${label}: ${name}`} aria-pressed={hex === palette[name]} style={{ background: palette[name] }} onClick={() => onChange(palette[name])} />)}
  </div>;
}
function displayNumber(value: number): string { return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : ""; }
function stripPx(value: string): string { return /^[-+]?\d*\.?\d+px$/.test(value) ? value.slice(0, -2) : value; }
function uniform(values: string[]): string { return values.every((value) => value === values[0]) ? values[0] ?? "" : ""; }

function BoxEdges({ kind, element, onElement, text }: { kind: "padding" | "border-radius"; element: DesignElementSelection; onElement: Patch; text: Text }) {
  const keys = kind === "padding" ? ["padding-top", "padding-right", "padding-bottom", "padding-left"] : ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
  const values = keys.map((key) => designCssValue(element, key) || designCssValue(element, kind));
  const [separate, setSeparate] = useState(false);
  const label = kind === "padding" ? text("内边距", "Padding") : text("圆角", "Radius");
  const names = kind === "padding" ? text(["上", "右", "下", "左"], ["Top", "Right", "Bottom", "Left"]) : text(["左上", "右上", "右下", "左下"], ["Top left", "Top right", "Bottom right", "Bottom left"]);
  const symbols = kind === "padding" ? ["⊤", "⊣", "⊥", "⊢"] : ["⌜", "⌝", "⌟", "⌞"];
  const same = uniform(values);
  return <><Row label={label}><CssInput label={label} value={stripPx(same)} unit="px" placeholder={text("分别设置", "Per side")} onChange={(value) => onElement({ styles: { ...Object.fromEntries(keys.map((key) => [key, null])), [kind]: value || null } })} /><button className="spark-dc-property-icon" aria-label={text(`分别设置${label}`, `Individual ${label.toLowerCase()}`)} aria-expanded={separate} aria-pressed={separate} onClick={() => setSeparate(!separate)}>{kind === "padding" ? <IconBorderAll size={16} /> : <IconBorderCorners size={16} />}</button></Row>{separate && <div className="spark-dc-property-indented spark-dc-property-four">{keys.map((key, index) => <CssInput key={key} label={`${label} ${names[index]}`} value={stripPx(values[index])} prefix={symbols[index]} unit="px" onChange={(value) => onElement({ styles: { [key]: value || null } })} />)}</div>}</>;
}
function Dimension({ axis, element, onElement, text }: { axis: "width" | "height"; element: DesignElementSelection; onElement: Patch; text: Text }) {
  const label = axis === "width" ? text("宽度", "Width") : text("高度", "Height");
  const mode = designSizeMode(element, axis);
  const noHug = axis === "width" && element.tagName.toLowerCase() === "input" && !["checkbox", "radio", "button", "submit", "reset"].includes(element.attributes?.type ?? "text");
  const size = designCssValue(element, axis) || (element.rect ? `${Math.round(element.rect[axis] * 100) / 100}px` : "");
  const shown = /^[-+]?\d*\.?\d+px$/.test(size) ? String(Math.round(parseFloat(size))) : size;
  return <Row label={label}><CssInput label={label} value={shown} unit={shown === size ? undefined : "px"} placeholder="auto" onChange={(value) => onElement({ styles: { ...designSizePatch(element, axis, "fixed"), [axis]: /^[-+]?\d*\.?\d+$/.test(value) ? `${value}px` : value || null } })} /><div className="spark-dc-property-size-mode"><Select label={text(`${label}模式`, `${label} mode`)} value={noHug && mode === "hug" ? "fixed" : mode} options={[{ value: "fixed", label: text("固定", "Fixed") }, ...(!noHug ? [{ value: "hug", label: text("适应", "Hug") }] : []), { value: "fill", label: text("填充", "Fill") }]} onChange={(value) => onElement({ styles: designSizePatch(element, axis, value as "fixed" | "hug" | "fill") })} /></div></Row>;
}
function GridTracks({ element, onElement, text }: { element: DesignElementSelection; onElement: Patch; text: Text }) {
  return <>{(["columns", "rows"] as const).map((axis) => {
    const key = `grid-template-${axis}`, value = element.authoredStyles?.[key] || designCssValue(element, key);
    // A count control may rewrite only uniform tracks; retain authored mixed sizes,
    // named lines, auto-fit and nested layouts as an editable CSS template.
    const simple = /^(?:repeat\(\s*\d+\s*,\s*(?:1fr|minmax\(\s*0(?:px)?\s*,\s*1fr\s*\))\s*\)|1fr(?:\s+1fr)*)$/.test(value.trim());
    const count = simple ? designGridTrackCount(value) : undefined;
    const label = axis === "columns" ? text("列", "Columns") : text("行", "Rows");
    return <Row label={label} key={axis}>{count !== undefined ? <CssInput label={text(`网格${label}数`, `Grid ${label.toLowerCase()} count`)} value={String(count)} type="number" min={1} prefix={axis === "columns" ? <IconLayoutColumns size={15} /> : <IconLayoutRows size={15} />} onChange={(next) => { const number = Number(next); if (Number.isInteger(number) && number > 0) onElement({ styles: designGridTracksPatch(axis, number) }); }} /> : <CssInput label={text(`网格${label}模板`, `Grid ${label.toLowerCase()} template`)} value={value} placeholder={axis === "columns" ? "repeat(2, 1fr)" : "auto"} onChange={(next) => onElement({ styles: { [key]: next || null } })} />}</Row>;
  })}</>;
}

export function DesignNoteProperties({ note, onNote }: { note: SparkDesignCanvasNote; onNote: (patch: Partial<SparkDesignCanvasNote>) => void }) {
  const { text } = useLocale();
  const type = note.type ?? "note", isText = ["note", "text", "title"].includes(type), isLine = ["line", "arrow", "pen"].includes(type);
  const [moreSize, setMoreSize] = useState(note.maxH !== undefined);
  const [content, setContent] = useState(note.text ?? "");
  useEffect(() => setContent(note.text ?? ""), [note.text]);
  const number = (key: "w" | "h" | "maxH" | "x" | "y" | "rotation" | "size" | "strokeWidth", value: string, min?: number) => { if (value === "" && ["maxH", "rotation"].includes(key)) onNote({ [key]: undefined }); else if (value.trim() && Number.isFinite(Number(value)) && (min === undefined || Number(value) >= min)) onNote(isText && (key === "w" || key === "h") ? designTextSizeEdit(note, key, Number(value)) : { [key]: Number(value) }); };
  const height = note.h ?? (type === "title" ? Math.ceil((note.size ?? 72) * 1.25) : 160);
  return <div className="spark-dc-element-properties" data-selection-kind={type}>
    <Group title={text("尺寸", "Size")} action={isText && <button className="spark-dc-property-icon" aria-label={text("显示高度上限", "Show maximum height")} aria-expanded={moreSize} onClick={() => setMoreSize(!moreSize)}><IconPlus size={15} /></button>}>
      <Row label={text("宽度", "Width")}><CssInput label={text("对象宽度", "Object width")} value={displayNumber(note.w)} type="number" min={1} onChange={(value) => number("w", value, 1)} /><span className="spark-dc-property-static-mode">{text("固定", "Fixed")}</span></Row>
      <Row label={text("高度", "Height")}><CssInput label={text("对象高度", "Object height")} value={displayNumber(height)} type="number" min={0} onChange={(value) => number("h", value, 0)} /><span className="spark-dc-property-static-mode">{text("固定", "Fixed")}</span></Row>
      {isText && moreSize && <Row label={text("最大高度", "Max height")}><CssInput label={text("最大高度", "Maximum height")} value={note.maxH === undefined ? "" : displayNumber(note.maxH)} type="number" min={1} placeholder={text("无上限", "None")} onChange={(value) => number("maxH", value, 1)} /><button className="spark-dc-property-icon" aria-label={text("移除高度上限", "Remove maximum height")} onClick={() => { onNote({ maxH: undefined }); setMoreSize(false); }}><IconRestore size={14} /></button></Row>}
      <Row label={text("位置", "Position")}><span className="spark-dc-property-static-value">{text("绝对", "Absolute")}</span></Row>
      <div className="spark-dc-property-indented spark-dc-property-pair"><CssInput label={text("对象横坐标", "Object X")} value={displayNumber(note.x)} prefix="X" type="number" onChange={(value) => number("x", value)} /><CssInput label={text("对象纵坐标", "Object Y")} value={displayNumber(note.y)} prefix="Y" type="number" onChange={(value) => number("y", value)} /></div>
      <Row label={text("角度", "Rotation")}><CssInput label={text("对象旋转角度", "Object rotation")} value={displayNumber(note.rotation ?? 0)} type="number" onChange={(value) => number("rotation", value)} /></Row>
    </Group>
    {isText && <Group title={text("文字", "Text")}>
      <Row label={text("内容", "Content")}><textarea aria-label={text("对象文字内容", "Object text content")} rows={3} value={content} onChange={(event) => setContent(event.target.value)} onBlur={() => { if (content !== (note.text ?? "")) onNote({ text: content }); }} /></Row>
      <Row label={text("字重", "Weight")}><Select label={text("对象字重", "Object font weight")} value={note.bold ? "bold" : "regular"} options={[{ value: "regular", label: text("常规", "Regular") }, { value: "bold", label: text("粗体", "Bold") }]} onChange={(value) => onNote({ bold: value === "bold" })} /><button className="spark-dc-property-icon" aria-label={text("对象斜体", "Object italic")} aria-pressed={!!note.italic} onClick={() => onNote({ italic: !note.italic })}><IconItalic size={16} /></button></Row>
      <Row label={text("字号", "Size")}><CssInput label={text("对象字号", "Object font size")} value={displayNumber(note.size ?? (type === "title" ? 72 : 14))} type="number" min={1} onChange={(value) => number("size", value, 1)} /></Row>
      <Row label={text("颜色", "Color")}><NotePalette label={text("对象文字颜色", "Object text color")} palette={CANVAS_NOTE_INK} standard={type === "note" ? CANVAS_STICKY_INK : undefined} value={note.stroke} onChange={(stroke) => onNote({ stroke })} /></Row>
    </Group>}
    {type === "note" && <Group title={text("外观", "Appearance")}>
      <Row label={text("填充", "Fill")}><NotePalette label={text("对象填充", "Object fill")} palette={CANVAS_NOTE_WASH} standard={CANVAS_STICKY_FILL} value={note.fill} onChange={(fill) => onNote({ fill })} /></Row>
    </Group>}
    {(type === "rect" || type === "ellipse") && <Group title={text("外观", "Appearance")}>
      <Row label={text("填充", "Fill")}><Color label={text("对象填充", "Object fill")} value={note.fill ?? "#b5ccea"} onChange={(fill) => onNote({ fill })} /></Row>
      <div className="spark-dc-property-swatches">{["#e2dfd4", "#f4c4b8", "#f5d4b2", "#d4e1bd", "#b8d9d1", "#becfe7", "#d9c5e5", "#eac4d6"].map((fill) => <button key={fill} title={fill} aria-label={`${text("填充颜色", "Fill color")} ${fill}`} aria-pressed={note.fill === fill} style={{ background: fill }} onClick={() => onNote({ fill })} />)}</div>
    </Group>}
    {!isText && type !== "image" && <Group title={text("描边", "Stroke")}><Row label={text("颜色", "Color")}><Color label={text("对象描边颜色", "Object stroke color")} value={note.stroke ?? (isLine ? "#858c99" : "none")} onChange={(stroke) => onNote({ stroke })} /></Row><Row label={text("线宽", "Width")}><CssInput label={text("对象描边宽度", "Object stroke width")} value={displayNumber(note.strokeWidth ?? (isLine ? 2 : 1))} type="number" min={0} onChange={(value) => number("strokeWidth", value, 0)} /></Row></Group>}
    {type === "image" && <Group title={text("图像", "Image")}><Row label={text("图片地址", "Source")}><CssInput label={text("图片地址", "Image source")} value={note.src ?? ""} onChange={(src) => onNote({ src })} /></Row><Row label={text("说明", "Description")}><CssInput label={text("图片说明", "Image description")} value={note.text ?? ""} onChange={(value) => onNote({ text: value })} /></Row></Group>}
    <Group title={text("图层", "Layer")}><div className="spark-dc-property-actions"><button aria-pressed={!!note.locked} onClick={() => onNote({ locked: !note.locked })}>{note.locked ? <IconLock size={15} /> : <IconLockOpen size={15} />}{note.locked ? text("解锁", "Unlock") : text("锁定", "Lock")}</button><button aria-pressed={!!note.hidden} onClick={() => onNote({ hidden: !note.hidden })}>{note.hidden ? <IconEyeOff size={15} /> : <IconEye size={15} />}{note.hidden ? text("显示", "Show") : text("隐藏", "Hide")}</button></div></Group>
  </div>;
}
function Gap({ element, onElement, text }: { element: DesignElementSelection; onElement: Patch; text: Text }) {
  const [separate, setSeparate] = useState(false);
  const row = designCssValue(element, "row-gap"), column = designCssValue(element, "column-gap");
  const gap = row && column ? uniform([row, column]) : designCssValue(element, "gap");
  return <><Row label={text("间距", "Gap")}><CssInput label={text("间距", "Gap")} value={stripPx(gap)} placeholder={text("分别设置", "Separate")} unit="px" onChange={(value) => onElement({ styles: { "row-gap": null, "column-gap": null, gap: value || null } })} /><button className="spark-dc-property-icon" aria-label={text("分别设置行列间距", "Separate row and column gaps")} aria-expanded={separate} aria-pressed={separate} onClick={() => setSeparate(!separate)}><IconBorderAll size={16} /></button></Row>{separate && <div className="spark-dc-property-indented spark-dc-property-pair"><CssInput label={text("行间距", "Row gap")} value={stripPx(row)} prefix={<IconLayoutRows size={14} />} unit="px" onChange={(value) => onElement({ styles: { "row-gap": value || null } })} /><CssInput label={text("列间距", "Column gap")} value={stripPx(column)} prefix={<IconLayoutColumns size={14} />} unit="px" onChange={(value) => onElement({ styles: { "column-gap": value || null } })} /></div>}</>;
}
function AlignGlyph({ position, cross = false }: { position: "start" | "center" | "end" | "between" | "stretch"; cross?: boolean }) { return <span aria-hidden="true" className={`spark-dc-align-glyph is-${position} ${cross ? "is-cross" : ""}`}><i /><i /><i /></span>; }

export function DesignElementProperties({ element, onElement, onDuplicate, onDelete }: Props) {
  const { text } = useLocale();
  const capabilities = getDesignElementCapabilities(element);
  const style = (key: string) => designCssValue(element, key);
  const set = (key: string, value: string) => onElement({ styles: { [key]: value || null } });
  const reset = (keys: string[]) => () => onElement({ styles: Object.fromEntries(keys.map((key) => [key, null])) });
  const tag = element.tagName.toLowerCase(), inputType = element.attributes?.type ?? "text";
  const svgPaint = ["svg", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "text", "tspan"].includes(tag);
  const textColorKey = ["text", "tspan"].includes(tag) ? "fill" : "color";
  const position = style("position") || "static";
  const layout = capabilities.grid ? "grid" : capabilities.stack ? "stack" : "none";
  const parentFlex = /flex/.test(element.parentStyles?.display ?? "");
  const parentGrid = /grid/.test(element.parentStyles?.display ?? "");
  const fill = svgPaint ? style("fill") : style("background-image") && style("background-image") !== "none" ? style("background-image") : style("background-color");
  const [moreSize, setMoreSize] = useState(false);
  const [borderDetails, setBorderDetails] = useState(false);
  const [moreEffects, setMoreEffects] = useState(false);
  const textStyles = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-decoration", "color"];
  const [content, setContent] = useState(element.text);
  useEffect(() => { setContent(element.text); }, [element.nodeId, element.text]);
  const hasShadow = ["box-shadow", "text-shadow", "filter", "backdrop-filter"].some((key) => style(key) && style(key) !== "none");
  const alignment = (axis: "justify-content" | "justify-items" | "align-items") => {
    const main = axis !== "align-items", grid = layout === "grid";
    const label = grid ? main ? text("水平对齐", "Horizontal alignment") : text("垂直对齐", "Vertical alignment") : main ? text("主轴对齐", "Main axis alignment") : text("交叉轴对齐", "Cross axis alignment");
    return <Segments label={label} value={style(axis)} options={[
      { value: grid ? "start" : "flex-start", label: text("起点", "Start"), icon: <AlignGlyph position="start" cross={!main} /> },
      { value: "center", label: text("居中", "Center"), icon: <AlignGlyph position="center" cross={!main} /> },
      { value: grid ? "end" : "flex-end", label: text("终点", "End"), icon: <AlignGlyph position="end" cross={!main} /> },
      { value: main && !grid ? "space-between" : "stretch", label: main && !grid ? text("均匀分布", "Space between") : text("拉伸", "Stretch"), icon: <AlignGlyph position={main && !grid ? "between" : "stretch"} cross={!main} /> },
    ]} onChange={(value) => set(axis, value)} />;
  };
  return <div className="spark-dc-element-properties" data-selection-kind={capabilities.kind}>
    {!capabilities.editable && <p className="spark-dc-property-warning">{text("此元素由交互逻辑生成。选择它的组件实例，或在代码中修改。", "This element is generated by interaction logic. Select its component instance or edit its code.")}</p>}
    <fieldset disabled={!capabilities.editable}>
      {capabilities.text && <Group title={text("文字", "Text")} onReset={reset(textStyles)}>
        {element.textEditable !== false && <Row label={text("内容", "Content")}><textarea aria-label={text("文字内容", "Text content")} value={content} rows={2} onChange={(event) => setContent(event.target.value)} onBlur={() => { if (content !== element.text) onElement({ text: content }); }} onKeyDown={(event) => { if (event.key === "Escape") { setContent(element.text); event.stopPropagation(); } }} /></Row>}
        <Row label={text("字体", "Font")}><DesignFontSelect className="spark-dc-property-select" label={text("字体", "Font family")} value={style("font-family")} onChange={(value) => set("font-family", value)} /></Row>
        <Row half label={text("字重", "Weight")}><Select label={text("字重", "Font weight")} value={style("font-weight") || "400"} options={["100", "200", "300", "400", "500", "600", "700", "800", "900"].map((value) => ({ value, label: value }))} onChange={(value) => set("font-weight", value)} /></Row>
        <Row half label={text("字号", "Size")}><CssInput label={text("字号", "Font size")} value={stripPx(style("font-size"))} unit="px" onChange={(value) => set("font-size", value)} /></Row>
        <Row half label={text("行高", "Line")}><CssInput label={text("行高", "Line height")} value={/px$/.test(style("line-height")) ? String(Math.round(parseFloat(style("line-height")) * 10) / 10) : style("line-height")} unit={/px$/.test(style("line-height")) ? "px" : undefined} placeholder="normal" onChange={(value) => set("line-height", value)} /></Row>
        <Row half label={text("字距", "Letter")}><CssInput label={text("字间距", "Letter spacing")} value={stripPx(style("letter-spacing"))} unit="px" placeholder="normal" onChange={(value) => set("letter-spacing", value)} /></Row>
        <div className="spark-dc-property-align"><Segments label={text("文字对齐", "Text alignment")} value={({ start: "left", end: "right", "": "left" } as Record<string, string>)[style("text-align")] ?? style("text-align")} options={[{ value: "left", label: text("左对齐", "Left"), icon: <IconAlignLeft size={16} /> }, { value: "center", label: text("居中", "Center"), icon: <IconAlignCenter size={16} /> }, { value: "right", label: text("右对齐", "Right"), icon: <IconAlignRight size={16} /> }]} onChange={(value) => set("text-align", value)} /></div>
        <Row label={text("颜色", "Color")}><Color label={text("文字颜色", "Text color")} value={style(textColorKey)} onChange={(value) => set(textColorKey, value)} /></Row>
      </Group>}
      <Group title={text("尺寸", "Size")} onReset={reset(["width", "height", "min-width", "min-height", "max-width", "max-height", "position", "left", "top", "right", "bottom", "flex-grow", "flex-shrink", "flex-basis", "align-self", "justify-self"])} action={<button className="spark-dc-property-icon" aria-label={text("显示尺寸约束", "Show size constraints")} aria-expanded={moreSize} onClick={() => setMoreSize(!moreSize)}><IconPlus size={15} /></button>}>
        <Dimension axis="width" element={element} onElement={onElement} text={text} /><Dimension axis="height" element={element} onElement={onElement} text={text} />
        <Row label={text("位置", "Position")}><Select label={text("位置模式", "Position mode")} value={position} options={[{ value: "static", label: text("随布局", "Inline") }, { value: "relative", label: text("相对", "Relative") }, { value: "absolute", label: text("绝对", "Absolute") }, { value: "fixed", label: text("固定", "Fixed") }, { value: "sticky", label: text("吸附", "Sticky") }]} onChange={(value) => set("position", value)} /></Row>
        {position !== "static" && <div className="spark-dc-property-indented spark-dc-property-pair"><CssInput label={text("水平偏移", "Left offset")} prefix="X" value={stripPx(style("left"))} unit="px" onChange={(value) => set("left", value)} /><CssInput label={text("垂直偏移", "Top offset")} prefix="Y" value={stripPx(style("top"))} unit="px" onChange={(value) => set("top", value)} /></div>}
        {parentFlex && <Row label={text("伸展", "Grow")}><CssInput label={text("伸展比例", "Flex grow")} value={style("flex-grow") || "0"} type="number" min={0} onChange={(value) => set("flex-grow", value)} /></Row>}
        {parentGrid && <Row label={text("网格位置", "Grid area")}><CssInput label={text("网格列范围", "Grid column span")} value={style("grid-column")} prefix={<IconLayoutColumns size={14} />} placeholder="auto" onChange={(value) => set("grid-column", value)} /><CssInput label={text("网格行范围", "Grid row span")} value={style("grid-row")} prefix={<IconLayoutRows size={14} />} placeholder="auto" onChange={(value) => set("grid-row", value)} /></Row>}
        {moreSize && <><div className="spark-dc-property-indented spark-dc-property-pair">{[["min-width", text("最小宽度", "Min width")], ["max-width", text("最大宽度", "Max width")], ["min-height", text("最小高度", "Min height")], ["max-height", text("最大高度", "Max height")]].map(([key, label]) => <CssInput key={key} label={label} prefix={label} value={stripPx(style(key))} unit="px" onChange={(value) => set(key, value)} />)}</div>{(parentFlex || parentGrid) && <Row label={text("自身对齐", "Self align")}><Select label={text("自身对齐", "Self alignment")} value={style("align-self") || "auto"} options={["auto", "start", "center", "end", "stretch", "baseline"].map((value) => ({ value, label: value }))} onChange={(value) => set("align-self", value)} /></Row>}<Row label={text("变换", "Transform")}><CssInput label={text("变换", "Transform")} value={style("transform")} onChange={(value) => set("transform", value)} placeholder="rotate(0deg)" /></Row></>}
      </Group>
      {capabilities.layout && <Group title={text("布局", "Layout")} onReset={reset(["display", "flex-direction", "flex-wrap", "align-items", "justify-content", "gap", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left"])}>
        <Row label={text("布局", "Layout")}><Select label={text("布局模式", "Layout mode")} value={layout} options={[{ value: "none", label: text("普通", "None") }, { value: "stack", label: text("堆叠", "Stack") }, { value: "grid", label: text("网格", "Grid") }]} onChange={(value) => onElement({ styles: designLayoutPatch(element, value as "none" | "stack" | "grid") })} /></Row>
        {layout === "stack" && <Row label={text("方向", "Direction")}><Segments label={text("堆叠方向", "Stack direction")} value={style("flex-direction") || "row"} options={[{ value: "row", label: text("横向", "Horizontal"), icon: <IconArrowRight size={17} /> }, { value: "column", label: text("纵向", "Vertical"), icon: <IconArrowDown size={17} /> }, ...(["row-reverse", "column-reverse"].includes(style("flex-direction")) ? [{ value: style("flex-direction"), label: text("反向", "Reverse") }] : [])]} onChange={(value) => set("flex-direction", value)} /><button className="spark-dc-property-icon" aria-label={text("自动换行", "Wrap items")} title={text("自动换行", "Wrap items")} aria-pressed={style("flex-wrap") === "wrap"} onClick={() => set("flex-wrap", style("flex-wrap") === "wrap" ? "nowrap" : "wrap")}><IconArrowBackUp size={16} /></button></Row>}
        {layout === "grid" && <GridTracks element={element} onElement={onElement} text={text} />}
        {layout !== "none" && <><Row label={text("对齐", "Align")}><div className="spark-dc-property-alignment">{alignment(layout === "grid" ? "justify-items" : "justify-content")}{alignment("align-items")}</div></Row><Gap element={element} onElement={onElement} text={text} /></>}
        <BoxEdges kind="padding" element={element} onElement={onElement} text={text} />
      </Group>}
      {tag === "a" && <Group title={text("链接", "Link")}>
        <Row label={text("目标地址", "URL")}><CssInput label={text("链接地址", "Link URL")} value={element.attributes?.href ?? ""} onChange={(value) => onElement({ attributes: { href: value || null } })} /></Row>
        <Row label={text("新标签页", "New tab")}><input aria-label={text("在新标签页打开", "Open in new tab")} type="checkbox" checked={element.attributes?.target === "_blank"} onChange={(event) => { const rel = new Set((element.attributes?.rel ?? "").split(/\s+/).filter(Boolean)); if (event.target.checked) { rel.add("noopener"); rel.add("noreferrer"); } onElement({ attributes: { target: event.target.checked ? "_blank" : null, rel: [...rel].join(" ") || null } }); }} /></Row>
      </Group>}
      {tag === "button" && <Group title={text("按钮", "Button")}><Row label={text("类型", "Type")}><Select label={text("按钮类型", "Button type")} value={element.attributes?.type ?? "submit"} options={[{ value: "button", label: text("按钮", "Button") }, { value: "submit", label: text("提交", "Submit") }, { value: "reset", label: text("重置", "Reset") }]} onChange={(value) => onElement({ attributes: { type: value } })} /></Row></Group>}
      {tag === "input" && <Group title={text("输入控件", "Input")}>
        {!["checkbox", "radio", "range", "color", "file", "hidden", "button", "submit", "reset"].includes(inputType) && <Row label={text("提示文字", "Placeholder")}><CssInput label={text("输入提示文字", "Input placeholder")} value={element.attributes?.placeholder ?? ""} onChange={(value) => onElement({ attributes: { placeholder: value || null } })} /></Row>}
        {!["file", "checkbox", "radio"].includes(inputType) && <Row label={text("默认值", "Value")}><CssInput label={text("默认输入值", "Input default value")} value={element.attributes?.value ?? ""} onChange={(value) => onElement({ attributes: { value: value || null } })} /></Row>}
        {["checkbox", "radio"].includes(inputType) && <Row label={text("选中", "Checked")}><input aria-label={text("默认选中", "Checked by default")} type="checkbox" checked={element.attributes?.checked !== undefined} onChange={(event) => onElement({ attributes: { checked: event.target.checked ? "" : null } })} /></Row>}
      </Group>}
      {(capabilities.fill || capabilities.border || capabilities.radius) && <Group title={text("外观", "Appearance")} onReset={reset(["background", "background-color", "background-image", "opacity", "border", "border-width", "border-style", "border-color", "border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"])}>
        {capabilities.fill && <Row label={text("填充", "Fill")}><Color label={text("填充颜色", "Fill color")} value={fill} onChange={(value) => svgPaint ? set("fill", value) : /gradient\(|url\(/i.test(value) ? set("background", value) : onElement({ styles: { "background-image": "none", "background-color": value || null } })} /></Row>}
        <Row label={text("不透明度", "Opacity")}><CssInput label={text("不透明度", "Opacity")} value={String(Math.round((style("opacity").endsWith("%") ? parseFloat(style("opacity")) / 100 : Number(style("opacity") || "1")) * 100))} unit="%" type="text" onChange={(value) => set("opacity", value)} /></Row>
        {capabilities.radius && <BoxEdges kind="border-radius" element={element} onElement={onElement} text={text} />}
        {capabilities.border && <><Row label={text("边框", "Border")}><Segments label={text("边框样式", "Border style")} value={style("border-style") || style("border-top-style") || "none"} options={[{ value: "none", label: text("无", "None"), icon: <span className="spark-dc-border-none">⊘</span> }, ...["solid", "dashed", "dotted"].map((value) => ({ value, label: value === "solid" ? text("实线", "Solid") : value === "dashed" ? text("虚线", "Dashed") : text("点线", "Dotted"), icon: <span className={`spark-dc-border-sample is-${value}`} /> }))]} onChange={(value) => { onElement({ styles: { "border-style": value, ...(value !== "none" && (!style("border-width") || style("border-width") === "0px") ? { "border-width": "1px" } : {}) } }); if (value !== "none") setBorderDetails(true); }} /><button className="spark-dc-property-icon" aria-label={text("边框设置", "Border settings")} aria-expanded={borderDetails} onClick={() => setBorderDetails(!borderDetails)}><IconPlus size={15} /></button></Row>{(borderDetails || (style("border-top-style") && style("border-top-style") !== "none") || (style("border-style") && style("border-style") !== "none")) && <><Row label={text("线宽", "Width")}><CssInput label={text("边框宽度", "Border width")} value={stripPx(style("border-width") || style("border-top-width"))} unit="px" onChange={(value) => set("border-width", value)} /></Row><Row label={text("颜色", "Color")}><Color label={text("边框颜色", "Border color")} value={style("border-color") || style("border-top-color")} onChange={(value) => set("border-color", value)} /></Row></>}</>}
      </Group>}
      {capabilities.image && <Group title={text("图像", "Image")}>
        <Row label={text("图片地址", "Source")}><CssInput label={text("图片地址", "Image source")} value={element.attributes?.src ?? element.attributes?.href ?? ""} onChange={(value) => onElement({ attributes: { [tag === "image" ? "href" : "src"]: value || null } })} /></Row>
        <Row label={text("适应方式", "Fit")}><Select label={text("图像适应方式", "Image fit")} value={style("object-fit") || "fill"} options={[{ value: "fill", label: text("拉伸", "Fill") }, { value: "cover", label: text("裁切填满", "Cover") }, { value: "contain", label: text("完整显示", "Contain") }, { value: "none", label: text("原始尺寸", "Original") }, { value: "scale-down", label: text("缩小适应", "Scale down") }]} onChange={(value) => set("object-fit", value)} /></Row><Row label={text("位置", "Position")}><CssInput label={text("图像位置", "Image position")} value={style("object-position")} placeholder="50% 50%" onChange={(value) => set("object-position", value)} /></Row>
        {element.attributes?.alt !== undefined && <Row label={text("说明", "Alt text")}><CssInput label={text("图像说明", "Image description")} value={element.attributes.alt} onChange={(value) => onElement({ attributes: { alt: value } })} /></Row>}
      </Group>}
      {capabilities.stroke && <Group title={text("描边", "Stroke")}><Row label={text("颜色", "Color")}><Color label={text("描边颜色", "Stroke color")} value={style("stroke")} onChange={(value) => set("stroke", value)} /></Row><Row label={text("线宽", "Width")}><CssInput label={text("描边宽度", "Stroke width")} value={stripPx(style("stroke-width"))} unit="px" onChange={(value) => set("stroke-width", value)} /></Row></Group>}
      <Group title={text("效果", "Effects")} onReset={hasShadow ? reset(["box-shadow", "text-shadow", "filter", "backdrop-filter"]) : undefined} action={<button className="spark-dc-property-icon" aria-label={text("添加阴影", "Add shadow")} onClick={() => { if (!style("box-shadow") || style("box-shadow") === "none") set("box-shadow", "0px 4px 12px 0px rgba(0, 0, 0, 0.16)"); setMoreEffects(true); }}><IconPlus size={15} /></button>}>
        {(hasShadow || moreEffects) && <><Row label={text("阴影", "Shadow")}><CssInput label={text("阴影", "Box shadow")} value={style("box-shadow")} placeholder="0 4px 12px #0003" onChange={(value) => set("box-shadow", value)} /></Row>{capabilities.text && <Row label={text("文字阴影", "Text shadow")}><CssInput label={text("文字阴影", "Text shadow")} value={style("text-shadow")} onChange={(value) => set("text-shadow", value)} /></Row>}<Row label={text("滤镜", "Filter")}><CssInput label={text("滤镜", "Filter")} value={style("filter")} placeholder="blur(4px)" onChange={(value) => set("filter", value)} /></Row><Row label={text("背景滤镜", "Backdrop")}><CssInput label={text("背景滤镜", "Backdrop filter")} value={style("backdrop-filter")} onChange={(value) => set("backdrop-filter", value)} /></Row></>}
      </Group>
      <Group title={text("操作", "Actions")}><div className="spark-dc-property-actions"><button onClick={onDuplicate}><IconCopy size={15} />{text("创建副本", "Duplicate")}</button><button onClick={onDelete}><IconTrash size={15} />{text("删除元素", "Delete")}</button></div></Group>
    </fieldset>
  </div>;
}
