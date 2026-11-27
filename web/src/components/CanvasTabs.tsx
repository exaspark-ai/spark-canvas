import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { IconPlus, IconX } from "@tabler/icons-react";
import { useLocale } from "../locale";
import type { WorkspaceInfo } from "../lib/projectTypes";
import { canvasTabLabels } from "../workspace/core/canvasTabs";
import { Identicon } from "./Identicon";

const TAB_DRAG_TYPE = "application/x-spark-canvas-tab";

/**
 * The open canvases as browser-style tabs. Click shows a tab, the close button or a middle click closes it, dragging
 * reorders. From the keyboard: arrows move between tabs, Enter shows one, Delete closes it, and Ctrl/⌘+Shift+arrows move
 * it. `active` is undefined while the window shows the project list, so no tab looks selected.
 */
export function CanvasTabStrip({
  tabs,
  active,
  error,
  onSelect,
  onClose,
  onMove,
  onNew,
  onDismissError,
}: {
  tabs: readonly WorkspaceInfo[];
  active?: string;
  error?: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onNew: () => void;
  onDismissError: () => void;
}) {
  const { text } = useLocale();
  const labels = canvasTabLabels(tabs, text("画布", "Canvas"));
  const elements = useRef(new Map<string, HTMLDivElement>());
  const [dragging, setDragging] = useState<string>();
  // The gap the dragged tab would land in: 0 before the first tab, tabs.length after the last.
  const [slot, setSlot] = useState<number>();
  const focusable = tabs.some((tab) => tab.id === active) ? active : tabs[0]?.id;
  // Keep the shown tab in view when it changes, when tabs come and go, and when the strip narrows.
  const list = useRef<HTMLDivElement>(null);
  const shown = useRef(active);
  shown.current = active;
  useEffect(() => {
    const reveal = () => { if (shown.current) elements.current.get(shown.current)?.scrollIntoView({ block: "nearest", inline: "nearest" }); };
    reveal();
    if (!list.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(list.current);
    return () => observer.disconnect();
  }, [active, tabs.length]);

  const focusAt = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (tab) elements.current.get(tab.id)?.focus();
  };
  const moveTo = (id: string, to: number) => {
    onMove(id, to);
    // Keep focus on the tab that moved once React has placed it.
    requestAnimationFrame(() => elements.current.get(id)?.focus());
  };
  function keyDown(event: KeyboardEvent<HTMLDivElement>, index: number) {
    const tab = tabs[index]!;
    const moving = event.shiftKey && (event.ctrlKey || event.metaKey);
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      if (moving) moveTo(tab.id, index + step);
      else focusAt(index + step);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      focusAt(event.key === "Home" ? 0 : tabs.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(tab.id);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      onClose(tab.id);
      // Leave focus on a neighbour rather than the page.
      requestAnimationFrame(() => focusAt(Math.min(index, tabs.length - 2)));
    }
  }
  function dragOver(event: DragEvent<HTMLDivElement>, index: number) {
    if (!dragging || !event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const box = event.currentTarget.getBoundingClientRect();
    setSlot(event.clientX < box.left + box.width / 2 ? index : index + 1);
  }
  function drop(event: DragEvent) {
    const id = dragging;
    if (!id || slot === undefined || !event.dataTransfer.types.includes(TAB_DRAG_TYPE)) return;
    event.preventDefault();
    const from = tabs.findIndex((tab) => tab.id === id);
    // A slot past the dragged tab shifts left by one once the tab leaves its place.
    if (from >= 0) onMove(id, slot > from ? slot - 1 : slot);
    setDragging(undefined);
    setSlot(undefined);
  }

  return (
    <div className="canvas-tabs">
      <div
        ref={list}
        className="canvas-tablist"
        role="tablist"
        aria-label={text("打开的画布", "Open canvases")}
        onDragOver={(event) => { if (dragging) event.preventDefault(); }}
        onDrop={drop}
      >
        {tabs.map((tab, index) => {
          const label = labels[index]!;
          const where = [tab.repository?.name ?? tab.name, tab.canvasDirectory, tab.repository?.branch].filter(Boolean).join(" · ");
          return (
            <div
              key={tab.id}
              ref={(element) => { if (element) elements.current.set(tab.id, element); else elements.current.delete(tab.id); }}
              className="canvas-tab"
              role="tab"
              aria-selected={tab.id === active}
              tabIndex={tab.id === focusable ? 0 : -1}
              title={`${label}\n${where}\n${tab.root}`}
              draggable
              data-dragging={dragging === tab.id || undefined}
              data-drop={slot === index ? "before" : slot === index + 1 && index === tabs.length - 1 ? "after" : undefined}
              onClick={(event) => {
                onSelect(tab.id);
                // A mouse click hands the keyboard to the canvas, so its shortcuts work at once; keys keep tab focus.
                if (event.detail > 0) event.currentTarget.blur();
              }}
              onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
              onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); onClose(tab.id); } }}
              onKeyDown={(event) => keyDown(event, index)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(TAB_DRAG_TYPE, tab.id);
                setDragging(tab.id);
              }}
              onDragOver={(event) => dragOver(event, index)}
              onDragEnd={() => { setDragging(undefined); setSlot(undefined); }}
            >
              <Identicon seed={tab.canvasTitle ?? label} size={18} />
              <span className="canvas-tab-label">{label}</span>
              <button
                type="button"
                className="canvas-tab-close"
                tabIndex={-1}
                aria-label={text(`关闭 ${label}`, `Close ${label}`)}
                title={text("关闭", "Close")}
                onClick={(event) => { event.stopPropagation(); onClose(tab.id); }}
              >
                <IconX size={13} stroke={2} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="canvas-tab-new"
        aria-label={text("打开其他画布", "Open another canvas")}
        title={text("打开其他画布", "Open another canvas")}
        onClick={onNew}
      >
        <IconPlus size={14} aria-hidden="true" />
      </button>
      {error && (
        <span className="canvas-switch-error" role="alert" title={error} onClick={onDismissError}>
          {error}
        </span>
      )}
    </div>
  );
}
