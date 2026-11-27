/** Retained ZIP payloads include every source, preview and repeated media copy. */
export const DESIGN_ARCHIVE_MAXIMUM_BYTES = 256 * 1024 * 1024;
/** pdf-lib retains copied objects while parsing and serializing another part. */
export const DESIGN_PDF_MERGE_MAXIMUM_BYTES = 64 * 1024 * 1024;

export class DesignExportBudget {
  private usedBytes = 0;
  constructor(private maximumBytes: number, private message: string) {}
  get remainingBytes(): number { return this.maximumBytes - this.usedBytes; }
  reserve(bytes: number): void {
    if (bytes > this.remainingBytes) throw new Error(this.message);
    this.usedBytes += bytes;
  }
}

export const designArchiveLimitMessage = "导出文件过大，请分批导出所选画板，或使用较小的素材。";
export const designPdfLimitMessage = "合并后的 PDF 过大，请分批导出所选画板。";

/** ZIP STORE local header + central directory entry; the archive also has a 22-byte footer. */
export function designZipEntryBytes(path: string, sourceBytes: number): number {
  return 76 + new TextEncoder().encode(path).byteLength * 2 + sourceBytes;
}
