import { cloneElement, type ReactElement } from "react";
import { Tooltip } from "../../components/Tooltip";
import { useLocale } from "../../locale";
import "./design-tooltip.css";

/** Screen-sized labels stay readable when their canvas toolbar is transformed. */
export function DesignTooltip({ label, shortcut, children }: { label: readonly [string, string]; shortcut?: string; children: ReactElement<{ title?: string; "aria-describedby"?: string }> }) {
  const { text } = useLocale();
  return <Tooltip className="spark-dc-tooltip" anchorClassName="spark-dc-tooltip-anchor" label={<span className="spark-dc-tooltip-title">{text(...label)}{shortcut && <kbd>{shortcut}</kbd>}</span>}>
    {cloneElement(children, { title: undefined })}
  </Tooltip>;
}
