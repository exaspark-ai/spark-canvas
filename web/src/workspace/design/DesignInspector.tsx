import { lazy, Suspense, useEffect, useId, useMemo, useState, useRef, type ReactNode } from "react";
import { IconArrowDown, IconArrowUp, IconChevronDown, IconChevronRight, IconCopy, IconEye, IconEyeOff, IconFrame, IconLock, IconLockOpen, IconNote, IconPlus, IconSquare, IconTrash, IconTypography, IconX, IconPointer } from "@tabler/icons-react";
import { SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT, SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE } from "@spark-canvas/contracts";
import type { SparkDesignCanvasBoard, SparkDesignCanvasDocument, SparkDesignCanvasNote, SparkDesignCanvasGuide } from "@spark-canvas/contracts";
import { useLocale } from "../../locale";
import { canApplyDesignCodeDraft, type DesignCodeDrafts } from "../core/designCodeDrafts";
import { downloadDesignFile } from "./designEditorExports";
import { readDesignTokenSystems } from "./designSystemTokens";
import { getDesignLayers } from "./designDocument";
import { DesignElementProperties, DesignNoteProperties } from "./DesignElementProperties";
import { formatDesignCode } from "./formatDesignCode";
import { designBoardProps, readDesignTweaks, unsavedDesignTweaks } from "../core/designTweaks";
import type { DesignElementSelection } from "../core/designSelection";
import type { DesignNoteLayout } from "../core/designNoteLayout";
export type { DesignElementSelection } from "../core/designSelection";

export type DesignInspectorTab = "properties" | "outline" | "code" | "tweaks";
// CodeMirror is one of the largest parts of the design tab: it loads with the Code tab, or when the pointer or focus
// reaches that tab.
let codeEditorImport: Promise<{ default: typeof import("./DesignCodeEditor").DesignCodeEditor }> | undefined;
const loadCodeEditor = () => codeEditorImport ??= import("./DesignCodeEditor")
  .then((module) => ({ default: module.DesignCodeEditor }))
  .catch((error: unknown) => { codeEditorImport = undefined; throw error; });
const DesignCodeEditor = lazy(loadCodeEditor);
interface Props {
  readOnly?: boolean;
  noteLayouts?: Record<string, DesignNoteLayout>;
  mediaLayers?: ReactNode; mediaProperties?: ReactNode;
  codeDrafts: DesignCodeDrafts; onCodeDraft: (file: string, source: string, value: string) => void; onCodeDiscard: (file: string) => void;
  width: number; compact: boolean; onWidthChange: (width: number) => void;
  document: SparkDesignCanvasDocument; page: string; selection: string[]; element?: DesignElementSelection; tab: DesignInspectorTab;
  onTab: (tab: DesignInspectorTab) => void; onClose: () => void; onSelect: (selection: string[], elementId?: string) => void;
  onBoard: (id: string, patch: Partial<SparkDesignCanvasBoard>) => void; onNote: (id: string, patch: Partial<SparkDesignCanvasNote>) => void;
  onElement: (patch: { styles?: Record<string, string | null>; text?: string; attributes?: Record<string, string | null> }) => void;
  onSource: (id: string, source: string) => void; onDelete: () => void; onDuplicate: () => void;
  onLayerAction: (file: string, nodeId: string, action: "up" | "down" | "hide") => void;
  onOrder: (direction: "forward" | "backward") => void; onRename: (id: string) => void;
  /** Unsaved tweak values per board file; "Save as defaults" writes them into the file. */
  tweakValues: Record<string, Record<string, unknown>>;
  onTweak: (file: string, name: string, value: unknown) => void; onTweakSave: (file: string) => void; onTweakReset: (file: string) => void;
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="spark-dc-field"><span>{label}</span>{children}</label>; }
function NumberField({ label, value, onChange, min, max, step = 1 }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number }) {
  return <label><span>{label}</span><input aria-label={label} type="number" value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0} min={min} max={max} step={step} onChange={(event) => { if (event.target.value !== "" && Number.isFinite(event.target.valueAsNumber)) onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, event.target.valueAsNumber))); }} /></label>;
}
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const color = /^#[a-f\d]{6}$/i.test(value) ? value : /^#[a-f\d]{3}$/i.test(value) ? `#${value.slice(1).split("").map((c) => c + c).join("")}` : "#ffffff";
  return <Field label={label}><input aria-label={`${label} color`} type="color" value={color} onChange={(event) => onChange(event.target.value)} /><input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /></Field>;
}
function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) { return <section className="spark-dc-inspector-section"><h3><span>{title}</span>{action}</h3>{children}</section>; }

export function DesignInspector(props: Props) {
  const { text } = useLocale();
  const panelId = useId();
  const resize = useRef<{ x: number; width: number }>();
  const { document: doc, selection, element, tab } = props;
  const selected = selection[0];
  const boardId = element?.boardId ?? (selected?.startsWith("board:") ? selected.slice(6) : undefined);
  const board = boardId ? doc.manifest.boards[boardId] : undefined;
  const noteId = selected?.startsWith("note:") ? selected.slice(5) : undefined;
  const authoredNote = noteId ? doc.manifest.notes[noteId] : undefined;
  const noteLayout = noteId ? props.noteLayouts?.[noteId] : undefined;
  const note = authoredNote && noteLayout?.note === authoredNote ? { ...authoredNote, w: noteLayout.w, h: noteLayout.h } : authoredNote;
  const source = boardId ? doc.files[boardId] ?? "" : "";
  const sessionTweaks = boardId ? props.tweakValues[boardId] : undefined;
  const boardProps = useMemo(() => designBoardProps(source, board?.props, sessionTweaks), [source, board?.props, sessionTweaks]);
  const unsavedTweaks = useMemo(() => Object.keys(unsavedDesignTweaks(source, board?.props, sessionTweaks)).length > 0, [source, board?.props, sessionTweaks]);
  const boardTheme = typeof boardProps.theme === "string" ? boardProps.theme : undefined;
  const systems = useMemo(() => readDesignTokenSystems(doc, boardTheme), [doc, boardTheme]);
  const codeDraft = boardId ? props.codeDrafts[boardId] : undefined;
  const code = codeDraft?.value ?? source;
  const codeConflict = !!codeDraft && !canApplyDesignCodeDraft(codeDraft, source);
  const [formatting, setFormatting] = useState(false);
  const [formatError, setFormatError] = useState<string>();
  const formatRequest = useRef(0);
  const latestCode = useRef({ boardId, source, code });
  latestCode.current = { boardId, source, code };
  useEffect(() => {
    setFormatting(false); setFormatError(undefined);
    return () => { formatRequest.current += 1; };
  }, [boardId]);
  async function formatCode() {
    if (!boardId || formatting || props.readOnly) return;
    const request = ++formatRequest.current;
    setFormatting(true); setFormatError(undefined);
    try {
      const formatted = await formatDesignCode(code);
      if (request !== formatRequest.current) return;
      if (latestCode.current.boardId !== boardId || latestCode.current.source !== source || latestCode.current.code !== code) {
        setFormatError(text("代码已变化，请重新格式化。", "Code changed. Format it again.")); return;
      }
      props.onCodeDraft(boardId, source, formatted);
    } catch {
      if (request === formatRequest.current) setFormatError(text("无法格式化，请检查代码语法后重试。原有代码已保留。", "Could not format. Check the syntax and try again. Your code is unchanged."));
    } finally {
      if (request === formatRequest.current) setFormatting(false);
    }
  }
  const tabs: [DesignInspectorTab, string][] = [["outline", text("图层", "Layers")], ["properties", text("属性", "Properties")], ["code", text("代码", "Code")], ["tweaks", text("调节", "Tweaks")]];
  const setStyle = (name: string, value: string) => props.onElement({ styles: { [name]: value || null } });
  const setBoard = (patch: Partial<SparkDesignCanvasBoard>) => boardId && props.onBoard(boardId, patch);
  const setNote = (patch: Partial<SparkDesignCanvasNote>) => noteId && props.onNote(noteId, patch);
  function updateGuide(index: number, patch: Partial<SparkDesignCanvasGuide>) { setBoard({ guides: (board?.guides ?? []).map((guide, i) => i === index ? { ...guide, ...patch } : guide) }); }
  const tweaks = useMemo(() => readDesignTweaks(source), [source]);
  return <aside className="spark-dc-inspector" aria-label={text("设计属性", "Design inspector")}>
    <div className="spark-dc-inspector-resize" role="separator" aria-label={text("调整属性面板宽度", "Resize inspector")} aria-orientation="vertical" aria-valuenow={props.width} tabIndex={0} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); props.onWidthChange(props.width + (event.key === "ArrowLeft" ? 16 : -16)); } }} onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); resize.current = { x: event.clientX, width: props.width }; }} onPointerMove={(event) => { if (resize.current) props.onWidthChange(resize.current.width + resize.current.x - event.clientX); }} onPointerUp={() => { resize.current = undefined; }} onPointerCancel={() => { resize.current = undefined; }} />
    <div className="spark-dc-inspector-header">
      <div className="spark-dc-inspector-tabs" role="tablist" aria-label={text("属性面板", "Inspector panels")}>{tabs.map(([id, label], index) => <button key={id} id={`${panelId}-${id}-tab`} role="tab" aria-selected={tab === id} aria-controls={`${panelId}-${id}-panel`} tabIndex={tab === id ? 0 : -1} onPointerEnter={() => { if (id === "code") void loadCodeEditor().catch(() => undefined); }} onFocus={() => { if (id === "code") void loadCodeEditor().catch(() => undefined); }} onClick={() => props.onTab(id)} onKeyDown={(event) => {
        const nextIndex = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : undefined;
        if (nextIndex === undefined) return;
        event.preventDefault();
        props.onTab(tabs[nextIndex][0]);
        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
      }}>{label}</button>)}</div>
      <button className="spark-dc-inspector-close" aria-label={text("关闭属性面板", "Close inspector")} onClick={props.onClose}><IconX size={14} /></button>
    </div>
    <div className="spark-dc-inspector-body spark-dc-layers-body" role="tabpanel" id={`${panelId}-outline-panel`} aria-labelledby={`${panelId}-outline-tab`} hidden={tab !== "outline"} tabIndex={0}><DesignOutline {...props} />{props.mediaLayers}</div>
    <div className="spark-dc-inspector-body" role="tabpanel" id={`${panelId}-properties-panel`} aria-labelledby={`${panelId}-properties-tab`} hidden={tab !== "properties"} tabIndex={0}><fieldset className="spark-dc-inspector-fields" disabled={props.readOnly}>
      {tab === "properties" && <>
        <div className="spark-dc-properties-scroll" aria-label={text("选中对象属性", "Selection properties")}>
        {!selected && !element && !props.mediaProperties && <div className="spark-dc-inspector-empty"><IconPointer size={24} /><p>{text("选择画板、元素或画布对象以编辑属性。", "Select an artboard, element, or canvas object to edit its properties.")}</p></div>}
        {props.mediaProperties}
        {selection.length > 1 && <Section title={text(`${selection.length} 个对象`, `${selection.length} objects`)}><p className="spark-dc-inspector-caption">{text("拖动以一起移动，或使用方向键微调位置。", "Drag to move together, or nudge with the arrow keys.")}</p><div className="spark-dc-action-row"><button onClick={props.onDuplicate}><IconCopy size={14} />{text("复制", "Duplicate")}</button><button onClick={props.onDelete}><IconTrash size={14} />{text("删除", "Delete")}</button></div></Section>}
        {board && !element && <>
          <Section title={text("画板", "Artboard")} action={<IconFrame size={15} />}>
            <Field label={text("名称", "Name")}><input aria-label={text("画板名称", "Artboard name")} value={board.title ?? boardId} onChange={(event) => setBoard({ title: event.target.value })} /></Field>
            <div className="spark-dc-field-pair"><NumberField label="X" value={board.x} min={-SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE} max={SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE} onChange={(x) => setBoard({ x })} /><NumberField label="Y" value={board.y} min={-SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE} max={SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE} onChange={(y) => setBoard({ y })} /></div>
            <div className="spark-dc-field-pair"><NumberField label="W" value={board.w} min={SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE} max={SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE} onChange={(w) => setBoard({ w })} /><NumberField label="H" value={board.h} min={SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE} max={SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT} onChange={(h) => setBoard({ h })} /></div>
            <div className="spark-dc-field-pair"><NumberField label={text("角度", "Angle")} value={board.rotation ?? 0} onChange={(rotation) => setBoard({ rotation })} /><NumberField label={text("圆角", "Radius")} min={0} value={typeof board.radius === "number" ? board.radius : board.radius?.[0] ?? 0} onChange={(radius) => setBoard({ radius })} /></div>
            <Field label={text("预设", "Preset")}><select aria-label={text("画板尺寸预设", "Artboard size preset")} value="" onChange={(event) => { const [w, h] = event.target.value.split("x").map(Number); if (w && h) setBoard({ w, h }); }}><option value="">{text("自定义", "Custom")}</option><option value="390x844">Mobile · 390 × 844</option><option value="430x932">Mobile · 430 × 932</option><option value="768x1024">Tablet · 768 × 1024</option><option value="1440x900">Desktop · 1440 × 900</option><option value="1920x1080">Presentation · 1920 × 1080</option><option value="794x1123">A4 · 794 × 1123</option></select></Field>
            <Field label={text("页面", "Page")}><select aria-label={text("所在页面", "Artboard page")} value={board.page ?? doc.manifest.pages[0]?.id} onChange={(event) => setBoard({ page: event.target.value })}>{doc.manifest.pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}</select></Field>
            <ColorField label={text("背景", "Background")} value={board.background ?? "#ffffff"} onChange={(background) => setBoard({ background })} />
            <Field label={text("全屏尺寸", "Present size")}><select value={board.expand === "fill" || board.expand === "scroll" ? board.expand : "fixed"} onChange={(event) => setBoard({ expand: event.target.value })}><option value="fixed">{text("固定尺寸", "Fixed size")}</option><option value="fill">{text("填充窗口", "Fill window")}</option><option value="scroll">{text("滚动页面", "Scroll page")}</option></select></Field>
            <Field label={text("打印", "Print")}><select value={board.print === "flow" ? "flow" : "fixed"} onChange={(event) => setBoard({ print: event.target.value })}><option value="fixed">{text("整块画板", "Whole artboard")}</option><option value="flow">{text("连续分页", "Paginated content")}</option></select></Field>
            {board.print === "flow" && <Field label={text("纸张", "Paper")}><select value={board.paper === "letter" ? "letter" : "a4"} onChange={(event) => setBoard({ paper: event.target.value })}><option value="a4">A4</option><option value="letter">Letter</option></select></Field>}
            <Field label={text("可交互", "Interactive")}><input type="checkbox" checked={board.is_interactive ?? false} onChange={(event) => setBoard({ is_interactive: event.target.checked })} /></Field>
            <div className="spark-dc-action-row"><button aria-pressed={!!board.locked} onClick={() => setBoard({ locked: !board.locked })}>{board.locked ? <IconLock size={14} /> : <IconLockOpen size={14} />}{text(board.locked ? "解锁" : "锁定", board.locked ? "Unlock" : "Lock")}</button><button onClick={() => setBoard({ hidden: !board.hidden })}>{board.hidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}{text(board.hidden ? "显示" : "隐藏", board.hidden ? "Show" : "Hide")}</button></div>
          </Section>
          <Section title={text("布局辅助线", "Layout guides")} action={<button aria-label={text("添加辅助线", "Add layout guide")} onClick={() => setBoard({ guides: [...board.guides ?? [], { kind: "columns", count: 12, margin: 24, gutter: 16, color: "#ef737333" }] })}><IconPlus size={15} /></button>}>
            {!board.guides?.length && <p className="spark-dc-inspector-caption">{text("添加列、行或网格，帮助对齐页面。", "Add columns, rows, or a grid to align your layout.")}</p>}
            {board.guides?.map((guide, index) => <div key={index} className="spark-dc-guide-fields"><Field label={text("类型", "Type")}><select value={guide.kind} onChange={(event) => updateGuide(index, { kind: event.target.value as SparkDesignCanvasGuide["kind"] })}><option value="columns">{text("列", "Columns")}</option><option value="rows">{text("行", "Rows")}</option><option value="grid">{text("网格", "Grid")}</option></select><button aria-label={text("切换辅助线", "Toggle guide")} onClick={() => updateGuide(index, { hidden: !guide.hidden })}>{guide.hidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}</button><button aria-label={text("删除辅助线", "Remove guide")} onClick={() => setBoard({ guides: board.guides?.filter((_, i) => i !== index) })}><IconTrash size={14} /></button></Field><div className="spark-dc-field-pair"><NumberField label={text("数量", "Count")} value={typeof guide.count === "number" ? guide.count : 12} min={1} onChange={(count) => updateGuide(index, { count })} /><NumberField label={text("间距", "Gutter")} value={guide.gutter ?? 16} min={0} onChange={(gutter) => updateGuide(index, { gutter })} /></div><div className="spark-dc-field-pair"><NumberField label={text("边距", "Margin")} value={guide.margin ?? 24} min={0} onChange={(margin) => updateGuide(index, { margin })} /><NumberField label={text("格宽", "Size")} value={guide.size ?? 8} min={1} onChange={(size) => updateGuide(index, { size })} /></div></div>)}
          </Section>
        </>}
        {note && !element && <DesignNoteProperties key={noteId} note={note} onNote={setNote} />}
        {board && systems.length > 0 && <Section title={text("设计系统", "Design system")}>{systems.map((system) => <div key={system.path}><p className="spark-dc-inspector-caption">{system.name}</p>{system.themes.length > 1 && <Field label={text("主题", "Theme")}><select value={system.theme} onChange={(event) => boardId && props.onTweak(boardId, "theme", event.target.value)}>{system.themes.map((theme) => <option value={theme.id} key={theme.id}>{theme.name}</option>)}</select></Field>}{element && <><Field label={text("文字样式", "Text style")}><select value="" onChange={(event) => { const chosen = system.type[Number(event.target.value)]; if (chosen) props.onElement({ styles: chosen.styles }); }}><option value="">{text("选择样式…", "Choose style…")}</option>{system.type.map((item, index) => <option key={`${item.group}:${item.name}`} value={index}>{item.group} / {item.name}</option>)}</select></Field><Field label={text("颜色应用", "Apply color")}><select id={`spark-token-target-${system.path}`} defaultValue="color"><option value="color">{text("文字", "Text")}</option><option value="background-color">{text("填充", "Fill")}</option><option value="border-color">{text("边框", "Border")}</option></select></Field><div className="spark-dc-token-colors">{system.colors.map((color) => <button key={color.name} title={`${color.name} · ${color.value}`} onClick={() => { const target = document.getElementById(`spark-token-target-${system.path}`) as HTMLSelectElement | null; setStyle(target?.value ?? "color", color.css); }}><span style={{ background: color.value }} /><span>{color.name}</span></button>)}</div></>}</div>)}</Section>}
        {element && <div className="spark-dc-insp-title"><span className="spark-dc-insp-tile" aria-hidden="true">{element.text?.trim() ? <IconTypography size={14} /> : <IconSquare size={14} />}</span><span><b>{element.text?.trim() || `<${element.tagName.toLowerCase()}>`}</b><small>{element.tagName.toLowerCase()} · {props.document.manifest.boards[element.boardId]?.title ?? element.boardId}</small></span></div>}
        {element && <DesignElementProperties key={`${element.boardId}:${element.nodeId}`} element={element} onElement={props.onElement} onDuplicate={props.onDuplicate} onDelete={props.onDelete} />}
        {selected && !element && !(props.mediaProperties && selected.startsWith("media:")) && <Section title={text("排列", "Arrange")}><div className="spark-dc-action-row"><button onClick={() => props.onOrder("backward")}><IconArrowDown size={14} />{text("下移", "Backward")}</button><button onClick={() => props.onOrder("forward")}><IconArrowUp size={14} />{text("上移", "Forward")}</button></div><div className="spark-dc-action-row"><button onClick={props.onDuplicate}><IconCopy size={14} />{text("复制", "Duplicate")}</button><button onClick={props.onDelete}><IconTrash size={14} />{text("删除", "Delete")}</button></div></Section>}
        </div>
      </>}</fieldset>
    </div>
    <div className="spark-dc-inspector-body" role="tabpanel" id={`${panelId}-code-panel`} aria-labelledby={`${panelId}-code-tab`} hidden={tab !== "code"} tabIndex={0}>
      {tab === "code" && (boardId ? <div className="spark-dc-code-editor"><Suspense fallback={<div className="spark-dc-code-loading" role="status">{text("正在打开代码…", "Opening code…")}</div>}><DesignCodeEditor value={code} theme={document.documentElement?.dataset?.theme === "light" ? "light" : "dark"} editable={!formatting && !props.readOnly} readOnly={props.readOnly} onChange={(value) => props.onCodeDraft(boardId, source, value)} /></Suspense><div className="spark-dc-code-footer"><button disabled={props.readOnly || formatting} onClick={() => void formatCode()}>{formatting ? text("正在格式化…", "Formatting…") : text("格式化", "Format")}</button><span>{codeConflict ? text("画板已更新，草稿已保留。", "Artboard changed; draft preserved.") : board?.title ?? boardId}</span>{codeDraft && <><button aria-label={text("下载代码草稿", "Download code draft")} onClick={() => downloadDesignFile(`${boardId}.draft.html`, code, "text/html;charset=utf-8")}><IconCopy size={13} /></button><button aria-label={text("丢弃未应用代码草稿", "Discard unapplied code draft")} onClick={() => props.onCodeDiscard(boardId)}><IconX size={13} /></button></>}<button disabled={formatting || code === source || codeConflict} onClick={() => props.onSource(boardId, code)}>{text("应用修改", "Apply changes")}</button></div>{formatError && <p className="spark-dc-code-error" role="alert">{formatError}</p>}</div> : <div className="spark-dc-inspector-empty">{text("选择一个画板查看和编辑代码。", "Select an artboard to view and edit its code.")}</div>)}
    </div>
    <div className="spark-dc-inspector-body" role="tabpanel" id={`${panelId}-tweaks-panel`} aria-labelledby={`${panelId}-tweaks-tab`} hidden={tab !== "tweaks"} tabIndex={0}><fieldset className="spark-dc-inspector-fields" disabled={props.readOnly}>
      {tab === "tweaks" && (boardId && board ? tweaks.length ? <>{tweaks.map(([name, meta], index) => {
        const value = boardProps[name] ?? "";
        const update = (next: unknown) => props.onTweak(boardId, name, next);
        const previous = index ? tweaks[index - 1][1].section : undefined;
        return <section className="spark-dc-inspector-section" key={name}>{(index === 0 || meta.section !== previous) && <h3>{meta.section ?? text("调节", "Tweaks")}</h3>}<Field label={meta.label ?? name}>{meta.editor === "boolean" ? <input type="checkbox" checked={Boolean(value)} onChange={(event) => update(event.target.checked)} /> : meta.editor === "enum" ? <select value={String(value)} onChange={(event) => update(event.target.value)}>{meta.options?.map((option) => <option key={String(option)} value={String(option)}>{String(option)}</option>)}</select> : meta.editor === "color" ? <input type="color" value={/^#[a-f\d]{6}$/i.test(String(value)) ? String(value) : "#ffffff"} onChange={(event) => update(event.target.value)} /> : <input type={meta.editor === "range" ? "range" : ["int", "float"].includes(meta.editor ?? "") ? "number" : "text"} value={String(value)} min={meta.min} max={meta.max} step={meta.step ?? (meta.editor === "float" ? 0.1 : 1)} onChange={(event) => update(["int", "float", "range"].includes(meta.editor ?? "") ? Number(event.target.value) : event.target.value)} />}</Field>{meta.editor === "range" && <p className="spark-dc-inspector-caption">{String(value)}</p>}{meta.editor === "color" && meta.options && <div className="spark-dc-colors">{meta.options.filter((option) => typeof option === "string").map((color) => <button key={String(color)} style={{ background: String(color) }} aria-label={String(color)} onClick={() => update(color)} />)}</div>}</section>;
      })}<section className="spark-dc-inspector-section spark-dc-tweak-save">{unsavedTweaks && <p className="spark-dc-inspector-caption" role="status">{text("调节后的值只在当前页面生效，保存后写入画板文件。", "Changed tweaks apply only in this tab until you save them to the artboard file.")}</p>}<div className="spark-dc-action-row"><button disabled={!unsavedTweaks} onClick={() => props.onTweakSave(boardId)}>{text("保存为默认值", "Save as defaults")}</button><button disabled={!unsavedTweaks} onClick={() => props.onTweakReset(boardId)}>{text("还原", "Reset")}</button></div></section></> : <div className="spark-dc-inspector-empty">{text("这个画板还没有可调节项。你可以让 Agent 添加颜色、密度或方案切换。", "This artboard has no tweaks yet. Ask the Agent to add color, density, or variant controls.")}</div> : <div className="spark-dc-inspector-empty">{text("选择一个画板查看可调节项。", "Select an artboard to see its tweaks.")}</div>)}</fieldset>
    </div>
  </aside>;
}
function DesignOutline(props: Props) {
  const { text } = useLocale();
  const selectedBoard = props.element?.boardId ?? props.selection.find((id) => id.startsWith("board:"))?.slice(6);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => selectedBoard ? { [selectedBoard]: true } : {});
  const tree = useRef<HTMLDivElement>(null);
  const selectedKey = props.element?.nodeId ?? props.selection.join("|");
  useEffect(() => { if (selectedBoard) setExpanded((current) => current[selectedBoard] ? current : { ...current, [selectedBoard]: true }); }, [selectedBoard, selectedKey]);
  useEffect(() => {
    if (props.tab !== "outline") return;
    const frame = requestAnimationFrame(() => {
      const root = tree.current?.closest<HTMLElement>(".spark-dc-layers-body"), selected = root?.querySelector<HTMLElement>(".is-selected");
      if (!root || !selected) return;
      const bounds = root.getBoundingClientRect(), item = selected.getBoundingClientRect();
      if (item.top < bounds.top) root.scrollTop -= bounds.top - item.top + 8;
      else if (item.bottom > bounds.bottom) root.scrollTop += item.bottom - bounds.bottom + 8;
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedKey, expanded, props.tab]);
  const { manifest, files } = props.document;
  const firstPage = manifest.pages[0]?.id;
  const boards = manifest.order.filter((id) => (manifest.boards[id]?.page ?? firstPage) === props.page);
  const notes = Object.entries(manifest.notes).filter(([, note]) => (note.page ?? firstPage) === props.page);
  return <div className="spark-dc-outline" ref={tree}>{boards.map((id) => {
    const board = manifest.boards[id];
    let layers: ReturnType<typeof getDesignLayers> = [];
    try { if (expanded[id]) layers = getDesignLayers(files[id] ?? ""); } catch { /* Code editor remains available for incomplete source. */ }
    return <div key={id}><div className={`spark-dc-layer is-board ${props.selection.includes(`board:${id}`) && !props.element ? "is-selected" : ""} ${board.hidden ? "is-hidden" : ""}`}><button className="spark-dc-layer-toggle" aria-label={text("展开元素", "Expand elements")} aria-expanded={!!expanded[id]} onClick={() => setExpanded((current) => ({ ...current, [id]: !current[id] }))}>{expanded[id] ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}</button><button className="spark-dc-layer-main" onClick={() => props.onSelect([`board:${id}`])} onDoubleClick={() => props.onRename(`board:${id}`)}><IconFrame size={15} /><span>{board.title ?? id}</span></button><span className="spark-dc-layer-size">{Math.round(board.w)} × {Math.round(board.h)}</span><button disabled={props.readOnly} aria-label={text("锁定画板", "Lock artboard")} aria-pressed={!!board.locked} onClick={() => props.onBoard(id, { locked: !board.locked })}>{board.locked ? <IconLock size={13} /> : <IconLockOpen size={13} />}</button><button disabled={props.readOnly} aria-label={text("隐藏画板", "Hide artboard")} aria-pressed={!!board.hidden} onClick={() => props.onBoard(id, { hidden: !board.hidden })}>{board.hidden ? <IconEyeOff size={13} /> : <IconEye size={13} />}</button></div>{expanded[id] && <LayerNodes nodes={layers} depth={1} boardId={id} selectedId={props.element?.boardId === id ? props.element.nodeId : undefined} onSelect={props.onSelect} onAction={props.onLayerAction} />}</div>;
  })}{notes.length > 0 && <div className="spark-dc-layer-label">{text("便签", "Notes")}</div>}{notes.map(([id, note]) => <div key={id} className={`spark-dc-layer ${props.selection.includes(`note:${id}`) ? "is-selected" : ""} ${note.hidden ? "is-hidden" : ""}`}><button className="spark-dc-layer-main" onClick={() => props.onSelect([`note:${id}`])}><IconNote size={15} /><span>{note.text?.slice(0, 40) || note.type || text("便签", "Note")}</span></button><button aria-label={text("锁定对象", "Lock object")} aria-pressed={!!note.locked} onClick={() => props.onNote(id, { locked: !note.locked })}>{note.locked ? <IconLock size={13} /> : <IconLockOpen size={13} />}</button><button aria-label={text("隐藏对象", "Hide object")} aria-pressed={!!note.hidden} onClick={() => props.onNote(id, { hidden: !note.hidden })}>{note.hidden ? <IconEyeOff size={13} /> : <IconEye size={13} />}</button></div>)}</div>;
}
function LayerNodes({ nodes, depth, boardId, selectedId, onSelect, onAction }: { nodes: ReturnType<typeof getDesignLayers>; depth: number; boardId: string; selectedId?: string; onSelect: Props["onSelect"]; onAction: Props["onLayerAction"] }) {
  const { text } = useLocale(); const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const folded = (id: string) => collapsed[id] ?? true;
  useEffect(() => {
    const contains = (node: ReturnType<typeof getDesignLayers>[number]): boolean => node.id === selectedId || node.children.some(contains);
    setCollapsed((current) => {
      const ancestors = nodes.filter((node) => (current[node.id] ?? true) && contains(node));
      return ancestors.length ? { ...current, ...Object.fromEntries(ancestors.map((node) => [node.id, false])) } : current;
    });
  }, [selectedId, nodes]);
  return <>{nodes.map((node, index) => <div key={node.id}><div className={`spark-dc-layer ${selectedId === node.id ? "is-selected" : ""} ${node.hidden ? "is-hidden" : ""}`} style={{ paddingLeft: 8 + depth * 18 }}>{node.children.length > 0 ? <button className="spark-dc-layer-toggle" aria-label={text("展开或收起图层", "Expand or collapse layer")} aria-expanded={!folded(node.id)} onClick={() => setCollapsed((current) => ({ ...current, [node.id]: !folded(node.id) }))}>{folded(node.id) ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}</button> : <span className="spark-dc-layer-toggle" aria-hidden="true" />}<button className="spark-dc-layer-main" onClick={() => onSelect([`board:${boardId}`], node.id)}><code>{node.tagName}</code><span>{node.label}</span></button><button disabled={index === 0 || !node.editable} aria-label={text("图层上移", "Move layer up")} onClick={() => onAction(boardId, node.id, "up")}><IconArrowUp size={12} /></button><button disabled={index === nodes.length - 1 || !node.editable} aria-label={text("图层下移", "Move layer down")} onClick={() => onAction(boardId, node.id, "down")}><IconArrowDown size={12} /></button><button disabled={!node.editable} aria-label={text("切换图层显示", "Toggle layer visibility")} aria-pressed={node.hidden} onClick={() => onAction(boardId, node.id, "hide")}>{node.hidden ? <IconEyeOff size={12} /> : <IconEye size={12} />}</button></div>{node.children.length > 0 && !folded(node.id) && <LayerNodes nodes={node.children} depth={depth + 1} boardId={boardId} selectedId={selectedId} onSelect={onSelect} onAction={onAction} />}</div>)}</>;
}
