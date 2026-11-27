import { IconLoader2 } from "@tabler/icons-react";
import { useLocale } from "../../locale";

export function SparkSpinner(props: { size?: number; label?: string }) {
  const { text } = useLocale();
  const { size = 16, label = text("正在加载", "Loading") } = props;
  return <span className="spark-spinner" role="status" aria-label={label}><IconLoader2 size={size} className="spark-loading-icon" aria-hidden="true" /></span>;
}
