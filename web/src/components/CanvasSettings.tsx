import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { IconX } from "@tabler/icons-react";
import { useLocale } from "../locale";
import type { CanvasPreferences } from "../workspace/core/canvasPreferences";
import { jsonRequest } from "../lib/spark";
import type { AppSettings, SyncStatus, WorkspaceInfo } from "../lib/projectTypes";
import "./canvas-settings.css";

type Section = "appearance" | "canvas" | "interaction" | "shortcuts" | "sync";
interface Props {
  preferences: CanvasPreferences;
  onChange: (patch: Partial<CanvasPreferences>) => void;
  onReset: () => void;
  onClose: () => void;
  persisted: boolean;
  /** The app's own settings, kept by the local server: sync, and the Git words under Advanced. */
  app?: { settings?: AppSettings; workspace?: WorkspaceInfo; onChange: (patch: Partial<AppSettings>) => Promise<void>; onOpenGit?: () => void };
}

export function CanvasSettings({ preferences, onChange, onReset, onClose, persisted, app }: Props) {
  const { locale, setLocale, text } = useLocale();
  const [section, setSection] = useState<Section>("canvas");
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = useRef(new Map<Section, HTMLButtonElement>());
  const prefix = useId();
  const sections = [
    { id: "appearance", label: text("外观", "Appearance") },
    { id: "canvas", label: text("画布", "Canvas") },
    { id: "interaction", label: text("操作", "Interaction") },
    { id: "shortcuts", label: text("快捷键", "Shortcuts") },
    ...(app ? [{ id: "sync", label: text("同步", "Sync") }] as const : []),
  ] as const;
  const [appPending, setAppPending] = useState(false);
  const [appError, setAppError] = useState<string>();
  const [follows, setFollows] = useState<string>();
  const workspaceId = app?.workspace?.id;
  useEffect(() => {
    if (section !== "sync" || !workspaceId) return;
    const controller = new AbortController();
    jsonRequest<SyncStatus>(`/api/projects/${workspaceId}/sync`, { signal: controller.signal }).then((status) => setFollows(status.follows)).catch(() => {});
    return () => controller.abort();
  }, [section, workspaceId]);
  async function changeApp(patch: Partial<AppSettings>) {
    if (!app) return;
    setAppPending(true);
    setAppError(undefined);
    try { await app.onChange(patch); }
    catch (error) { setAppError(error instanceof Error ? error.message : String(error)); }
    finally { setAppPending(false); }
  }

  useLayoutEffect(() => {
    const element = dialog.current!;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    element.showModal();
    return () => { element.close(); trigger?.focus({ preventScroll: true }); };
  }, []);

  function toggle(key: "showGrid" | "showGuides" | "showMinimap" | "showArtboardTitles" | "snapToObjects", title: string, description: string) {
    return <label className="canvas-settings-row">
      <span><strong>{title}</strong><small>{description}</small></span>
      <input type="checkbox" role="switch" checked={preferences[key]} onChange={event => onChange({ [key]: event.target.checked })} />
    </label>;
  }

  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  const shortcuts = [
    [text("选择 / 移动画布", "Select / Hand tool"), "V / H"],
    [text("临时拖动画布", "Pan temporarily"), text("按住空格拖动", "Space + drag")],
    [text("文字 / 画板 / 便签", "Text / Artboard / Note"), "T / A / N"],
    [text("矩形 / 椭圆 / 画笔", "Rectangle / Ellipse / Draw"), "R / O / P"],
    [text("线段 / 箭头", "Line / Arrow"), "L / Shift + L"],
    [text("适合画布 / 所选", "Fit canvas / Selection"), "Shift + 1 / 2"],
    [text("缩放到 100%", "Zoom to 100%"), "Shift + 0"],
    [text("属性面板", "Inspector"), `${mod} + \\`],
    [text("辅助线", "Guides"), "Shift + G"],
    [text("撤销 / 重做", "Undo / Redo"), `${mod} + Z / Shift + Z`],
    [text("保存 / 创建副本", "Save / Duplicate"), `${mod} + S / D`],
    [text("在画布中查找", "Find in page"), `${mod} + F`],
    [text("刷新：载入磁盘上的最新版本", "Refresh from disk"), `${mod} + R / F5`],
    [text("临时关闭吸附", "Bypass snapping"), text(`按住 ${mod} 拖动`, `${mod} + drag`)],
  ];

  return <dialog ref={dialog} className="canvas-settings" aria-labelledby={`${prefix}-title`} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) onClose();
  }}>
    <header className="canvas-settings-header">
      <h2 id={`${prefix}-title`} className="canvas-settings-title">{text("设置", "Settings")}</h2>
      <nav className="canvas-settings-nav" role="tablist" aria-orientation="horizontal" aria-label={text("设置分类", "Settings categories")} onKeyDown={event => {
        const index = sections.findIndex(item => item.id === section);
        const next = event.key === "Home" ? 0 : event.key === "End" ? sections.length - 1 : event.key === "ArrowRight" ? (index + 1) % sections.length : event.key === "ArrowLeft" ? (index + sections.length - 1) % sections.length : -1;
        if (next >= 0) { event.preventDefault(); const id = sections[next].id; setSection(id); tabs.current.get(id)?.focus(); }
      }}>
        {sections.map(({ id, label }) => <button key={id} ref={element => { if (element) tabs.current.set(id, element); else tabs.current.delete(id); }} role="tab" id={`${prefix}-${id}`} aria-selected={section === id} aria-controls={`${prefix}-panel`} tabIndex={section === id ? 0 : -1} onClick={() => setSection(id)}>{label}</button>)}
      </nav>
      <button className="canvas-settings-close" aria-label={text("关闭设置", "Close settings")} onClick={onClose}><IconX size={18} /></button>
    </header>
    <div className="canvas-settings-body">
      <section className="canvas-settings-panel" id={`${prefix}-panel`} role="tabpanel" aria-labelledby={`${prefix}-${section}`} tabIndex={0}>
        {section === "appearance" && <>
          
          <label className="canvas-settings-row"><span><strong>{text("主题", "Theme")}</strong><small>{text("跟随系统或选择浅色、深色。", "Use your system theme, light or dark.")}</small></span><select value={preferences.theme} onChange={event => onChange({ theme: event.target.value as CanvasPreferences["theme"] })}><option value="system">{text("跟随系统", "System")}</option><option value="light">{text("浅色", "Light")}</option><option value="dark">{text("深色", "Dark")}</option></select></label>
          <label className="canvas-settings-row"><span><strong>{text("界面语言", "Language")}</strong><small>{text("切换菜单、控件和设置的语言。", "Choose the language of menus and controls.")}</small></span><select value={locale} onChange={event => setLocale(event.target.value as "zh" | "en")}><option value="zh">简体中文</option><option value="en">English</option></select></label>
        </>}
        {section === "canvas" && <>
          
          {toggle("showGrid", text("点阵背景", "Dot grid"), text("画板后面一层淡淡的点阵。", "A faint grid behind the artboards."))}
          {toggle("showGuides", text("画板辅助线", "Artboard guides"), text("每个画板上设置的列和行。", "The columns and rows set on each artboard."))}
          {toggle("showArtboardTitles", text("画板名称", "Artboard names"), text("画板上方的名称。", "Names above the artboards."))}
          {toggle("showMinimap", text("小地图", "Minimap"), text("角落里这一页的小地图。", "A small map of the page in the corner."))}
        </>}
        {section === "interaction" && <>
          
          {toggle("snapToObjects", text("对齐吸附", "Alignment snapping"), text("移动画板和元素时吸附到边缘与中心。", "Snap artboards and elements to edges and centers."))}
          <label className="canvas-settings-row"><span><strong>{text("普通滚轮", "Scroll wheel")}</strong><small>{text("触控板捏合与 Ctrl / ⌘ + 滚轮始终缩放。", "Pinch or Ctrl / ⌘ + scroll always zooms.")}</small></span><select value={preferences.wheelBehavior} onChange={event => onChange({ wheelBehavior: event.target.value as CanvasPreferences["wheelBehavior"] })}><option value="pan">{text("平移画布", "Pan canvas")}</option><option value="zoom">{text("缩放画布", "Zoom canvas")}</option></select></label>
          <label className="canvas-settings-row"><span><strong>{text("缩放速度", "Zoom speed")}</strong><small>{text("控制滚轮和触控板捏合的缩放幅度。", "Set the speed of wheel and trackpad pinch zoom.")}</small></span><select value={preferences.zoomSpeed} onChange={event => onChange({ zoomSpeed: event.target.value as CanvasPreferences["zoomSpeed"] })}><option value="slow">{text("慢", "Slow")}</option><option value="normal">{text("标准", "Normal")}</option><option value="fast">{text("快", "Fast")}</option></select></label>
          <div className="canvas-settings-tip">{text("按住空格拖动可平移；Shift + 滚轮可水平移动。", "Hold Space and drag to pan. Shift + scroll moves horizontally.")}</div>
        </>}
        {section === "sync" && app && <>
          <label className="canvas-settings-row"><span><strong>{text("保持画布同步", "Keep canvases in sync")}</strong><small>{text("自己取最新、发出你的修改，不打扰你。", "Gets the latest and sends your changes by itself, quietly.")}</small></span>
            <input type="checkbox" role="switch" checked={app.settings?.sync ?? true} disabled={!app.settings || appPending} onChange={event => void changeApp({ sync: event.target.checked })} /></label>
          <div className="canvas-settings-section-label">{text("高级", "Advanced")}</div>
          <div className="canvas-settings-row"><span><strong>{text("跟随的分支", "Follows")}</strong><small>{text("这个画布读取和发送到的分支。", "The branch this canvas reads and sends to.")}</small></span><code>{follows ?? "—"}</code></div>
          <label className="canvas-settings-row"><span><strong>{text("把同一画布的其他副本分开打开", "Show other copies of a canvas")}</strong><small>{text("同一个画布在别的文件夹（如 Agent 的工作副本）里时，各开一个标签。", "Open each folder that holds this canvas, such as an agent's worktree, as its own tab.")}</small></span>
            <input type="checkbox" role="switch" checked={app.settings?.showCopies ?? false} disabled={!app.settings || appPending} onChange={event => void changeApp({ showCopies: event.target.checked })} /></label>
          <div className="canvas-settings-row"><span><strong>{text("Git 面板", "Git panel")}</strong><small>{text("手动查看、提交、拉取和推送。", "Review, commit, pull and push by hand.")}</small></span>
            <button type="button" className="canvas-settings-action" disabled={!app.onOpenGit} onClick={() => app.onOpenGit?.()}>{text("打开", "Open")}</button></div>
          {appError && <div className="canvas-settings-tip" role="alert">{appError}</div>}
        </>}
        {section === "shortcuts" && <><dl className="canvas-settings-shortcuts">{shortcuts.map(([label, key]) => <div key={label}><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl></>}
        {section !== "shortcuts" && section !== "sync" && <div className="canvas-settings-reset">
          <button onClick={onReset}>{text("恢复画布默认值", "Reset canvas defaults")}</button>
          {!persisted && <span role="status">{text("已生效，本机存储不可用；关闭页面后设置可能丢失。", "Applied for this session. Device storage is unavailable.")}</span>}
        </div>}
      </section>
    </div>

  </dialog>;
}
