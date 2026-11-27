import { useEffect, useRef, useState } from "react";

/**
 * Returns a ref for the "load more" control of a long list. When that control
 * scrolls into view the next page is requested, so the list pages itself
 * instead of asking for a click.
 *
 * The control stays a real button: it is the keyboard and assistive-technology
 * entry point, and it remains the only trigger where `IntersectionObserver` is
 * unavailable.
 */
export function useAutoLoadMore<T extends HTMLElement>(load: () => void, enabled: boolean) {
  const [node, setNode] = useState<T | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!enabled || !node || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadRef.current();
    }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, node]);
  return setNode;
}
