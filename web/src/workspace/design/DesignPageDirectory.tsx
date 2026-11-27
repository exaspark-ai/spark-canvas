import { IconCheck, IconCircleCheck, IconComponents, IconDownload, IconFileTypePdf, IconPalette, IconPencil, IconPhoto, IconPlus, IconTrash } from "@tabler/icons-react";
import type { SparkDesignCanvasPage } from "@spark-canvas/contracts";
import { useLocale } from "../../locale";
type DesignPageKind = "design" | "media";

/** The platform stores the media page under its English default; people see it in their language. */
export function designPageName(page: SparkDesignCanvasPage | undefined, text: (zh: string, en: string) => string): string | undefined {
  return page?.id === "media" && page.name === "Media" ? text("素材", "Media") : page?.name;
}

/** One list of the canvas's pages: the design system, design pages and media pages. */
export function DesignPageDirectory({ kinds = {}, counts = {}, aiPage, pages, page, systemPage, pending, editable, canExportPage, onPage, onSystem, onRename, onDelete, onAdopt, onAdd, onExport, onExportPage }: {
  /** What each page holds; design and media pages show different icons. */
  kinds?: Readonly<Record<string, DesignPageKind>>;
  /** How many artboards each page holds. */
  counts?: Readonly<Record<string, number>>;
  /** The page the Agent is drawing on right now. */
  aiPage?: string;
  pages: SparkDesignCanvasPage[]; page: string; systemPage: boolean; pending: boolean; editable: boolean; canExportPage: boolean;
  onPage: (id: string) => void; onSystem?: () => void; onRename: (id: string, name: string) => void; onDelete: (id: string, name: string) => void;
  /** Mark a page (one card's proposals) as the adopted one, or take the mark back. */
  onAdopt?: (id: string, adopted: boolean) => void;
  /** Absent where the host has its own Export. */
  onAdd: () => void; onExport?: () => void; onExportPage?: () => void;
}) {
  const { text } = useLocale();
  const check = (selected: boolean) => selected ? <IconCheck className="spark-dc-page-check" size={14} aria-hidden="true" /> : null;
  return <>
    {onSystem && <button role="menuitem" className="spark-dc-page-item" aria-current={systemPage} disabled={pending} onClick={onSystem}>
      <IconComponents size={16} aria-hidden="true" /><span>{text("设计系统", "Design system")}</span>{check(systemPage)}
    </button>}
    <div className="spark-dc-menu-label">{text("页面", "Pages")}</div>
    {pages.map(item => {
      const selected = !systemPage && page === item.id;
      return <div className="spark-dc-page-row" key={item.id}>
        <button role="menuitem" className="spark-dc-page-item" aria-current={selected} disabled={pending} onClick={() => onPage(item.id)}>
          {kinds[item.id] === "media" ? <IconPhoto size={16} aria-label={text("图片视频页", "Media page")} /> : <IconPalette size={16} aria-label={text("设计页", "Design page")} />}
          <span>{designPageName(item, text)}</span>
          {aiPage === item.id && <span className="spark-dc-ai-chip">{text("AI 在画", "AI drawing")}</span>}
          {item.adopted === true && <span className="spark-dc-adopted-chip"><IconCircleCheck size={12} aria-hidden="true" />{text("已采用", "Adopted")}</span>}
          {!!counts[item.id] && <span className="spark-dc-page-n">{counts[item.id]}</span>}
          {check(selected)}
        </button>
        {editable && <span className="spark-dc-page-actions">
          {onAdopt && <button disabled={systemPage || pending} aria-pressed={item.adopted === true} aria-label={item.adopted === true ? text(`取消采用「${designPageName(item, text)}」`, `Unmark ${item.name} as adopted`) : text(`把「${designPageName(item, text)}」标为采用`, `Mark ${item.name} as adopted`)} title={item.adopted === true ? text("取消采用", "Unmark adopted") : text("标为采用", "Mark as adopted")} onClick={() => onAdopt(item.id, item.adopted !== true)}><IconCircleCheck size={13} /></button>}
          <button disabled={systemPage || pending} aria-label={text(`重命名「${designPageName(item, text)}」`, `Rename ${item.name}`)} title={text("重命名", "Rename")} onClick={() => onRename(item.id, item.name)}><IconPencil size={13} /></button>
          <button disabled={systemPage || pending || pages.length <= 1} aria-label={text(`删除「${designPageName(item, text)}」`, `Delete ${item.name}`)} title={text("删除", "Delete")} onClick={() => onDelete(item.id, item.name)}><IconTrash size={13} /></button>
        </span>}
      </div>;
    })}
    <hr />
    <button role="menuitem" className="spark-dc-page-item" disabled={!editable || systemPage || pending} onClick={onAdd}><IconPlus size={16} aria-hidden="true" /><span>{text("添加页面", "Add page")}</span></button>
    {onExport && <button role="menuitem" className="spark-dc-page-item" onClick={onExport}><IconDownload size={15} aria-hidden="true" /><span>{text("导出全部设计", "Export all designs")}</span></button>}
    {onExportPage && <button role="menuitem" className="spark-dc-page-item" disabled={systemPage || !canExportPage} onClick={onExportPage}><IconFileTypePdf size={15} aria-hidden="true" /><span>{text("导出当前页为 PDF", "Export page as PDF")}</span></button>}
  </>;
}
