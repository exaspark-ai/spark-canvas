import { cloneElement, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Lightweight hover/focus tooltip that portals to document.body and positions
 * itself with fixed coordinates. Portaling is required for controls living
 * inside clipped/rounded surfaces (e.g. the hero composer), where an in-flow
 * tooltip would be cut by the ancestor's overflow.
 */
export function Tooltip({ label, children, className, anchorClassName }: { label: ReactNode; children: ReactElement<{ "aria-describedby"?: string }>; className?: string; anchorClassName?: string }) {
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    if (!open) return;
    function update() {
      const anchor = anchorRef.current;
      const tip = tipRef.current;
      if (!anchor || !tip) return;
      const rect = (anchor.firstElementChild ?? anchor).getBoundingClientRect();
      const width = tip.offsetWidth;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const top = rect.bottom + 8 + tip.offsetHeight <= window.innerHeight
        ? rect.bottom + 8
        : Math.max(8, rect.top - tip.offsetHeight - 8);
      setStyle({ position: "fixed", top, left });
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    update();
    const resize = new ResizeObserver(update);
    if (anchorRef.current) resize.observe(anchorRef.current);
    if (tipRef.current) resize.observe(tipRef.current);
    window.addEventListener("keydown", dismiss);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      resize.disconnect();
      window.removeEventListener("keydown", dismiss);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  return (
    <span
      ref={anchorRef}
      className={["spark-tooltip-anchor", anchorClassName].filter(Boolean).join(" ")}
      onPointerDownCapture={() => setOpen(false)}
      onClickCapture={() => setOpen(false)}
      onKeyDownCapture={(event) => { if (event.key === "Escape") setOpen(false); }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {cloneElement(children, {
        "aria-describedby": [children.props["aria-describedby"], id].filter(Boolean).join(" "),
      })}
      {open &&
        createPortal(
          <div id={id} ref={tipRef} className={["spark-tooltip", className].filter(Boolean).join(" ")} role="tooltip" style={style}>
            {label}
          </div>,
          document.body,
        )}
    </span>
  );
}
