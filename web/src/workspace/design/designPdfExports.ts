import { DESIGN_PDF_MERGE_MAXIMUM_BYTES, DesignExportBudget, designPdfLimitMessage } from "../core/designExportBudget";

/** Check each decoded part before atob/load/copyPages can retain another PDF. */
export async function createDesignPdfExport(options: { signal?: AbortSignal; maximumBytes?: number } = {}) {
  const { PDFDocument } = await import("pdf-lib");
  const combined = await PDFDocument.create();
  const maximumBytes = options.maximumBytes ?? DESIGN_PDF_MERGE_MAXIMUM_BYTES;
  const budget = new DesignExportBudget(maximumBytes, designPdfLimitMessage);
  return {
    async append(dataUrl: string) {
      options.signal?.throwIfAborted();
      const prefix = "data:application/pdf;base64,";
      if (!dataUrl.startsWith(prefix)) throw new Error("导出返回了不支持的文件。");
      const encodedLength = dataUrl.length - prefix.length;
      const padding = dataUrl.endsWith("==") ? 2 : dataUrl.endsWith("=") ? 1 : 0;
      budget.reserve(Math.floor(encodedLength * 3 / 4) - padding);
      const part = await PDFDocument.load(Uint8Array.from(atob(dataUrl.slice(prefix.length)), character => character.charCodeAt(0)));
      options.signal?.throwIfAborted();
      const copied = await combined.copyPages(part, part.getPageIndices());
      options.signal?.throwIfAborted();
      copied.forEach(page => combined.addPage(page));
    },
    async save(): Promise<Uint8Array> {
      options.signal?.throwIfAborted();
      const bytes = await combined.save();
      options.signal?.throwIfAborted();
      if (bytes.byteLength > maximumBytes) throw new Error(designPdfLimitMessage);
      return bytes;
    },
  };
}
