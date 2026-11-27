import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { IconX } from "@tabler/icons-react";
import { useLocale } from "../locale";
import "./project-panels.css";

export function ProjectDialog({
  title,
  icon,
  children,
  onClose,
  busy = false,
  wide = false,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const { text } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const element = dialog.current!;
    const trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : undefined;
    element.showModal();
    return () => {
      element.close();
      trigger?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={`project-dialog${wide ? " project-dialog-wide" : ""}`}
      aria-labelledby={titleId}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          !busy &&
          event.target === event.currentTarget &&
          (event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom)
        )
          onClose();
      }}
    >
      <header className="project-dialog-header">
        <div>
          {icon}
          <h2 id={titleId}>{title}</h2>
        </div>
        <button
          type="button"
          className="project-dialog-close"
          aria-label={text("关闭", "Close")}
          onClick={onClose}
          disabled={busy}
        >
          <IconX size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
