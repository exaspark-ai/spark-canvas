import { DESIGN_ARCHIVE_MAXIMUM_BYTES, DesignExportBudget, designArchiveLimitMessage, designZipEntryBytes } from "../core/designExportBudget";

/** Download a file without navigating the editor or evaluating exported markup. */
export function downloadDesignFile(name: string, content: BlobPart | Blob, type = "application/octet-stream") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function downloadDesignDataUrl(name: string, dataUrl: string) {
  if (!/^data:(image\/(?:png|jpeg)|application\/pdf);base64,/i.test(dataUrl)) throw new Error("The export returned an unsupported file.");
  const comma = dataUrl.indexOf(","); const bytes = Uint8Array.from(atob(dataUrl.slice(comma + 1)), (character) => character.charCodeAt(0));
  downloadDesignFile(name, new Blob([bytes], { type: dataUrl.slice(5, dataUrl.indexOf(";")) }));
}
const crcTable = Array.from({ length: 256 }, (_, value) => { for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; return value >>> 0; });
function crc32(bytes: Uint8Array) { let crc = 0xffffffff; for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255]! ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }
/** ZIP STORE preserves UTF-8 design sources without an additional browser runtime. */
export function designFilesZip(files: Record<string, string | Uint8Array<ArrayBuffer>>): Blob {
  const budget = new DesignExportBudget(DESIGN_ARCHIVE_MAXIMUM_BYTES, designArchiveLimitMessage);
  budget.reserve(22);
  if (Object.keys(files).length > 65535) throw new Error("导出的文件数量超过 ZIP 格式限制，请分批导出。");
  const encoder = new TextEncoder(); const local: BlobPart[] = []; const central: BlobPart[] = []; let offset = 0; let centralSize = 0;
  for (const [path, source] of Object.entries(files)) {
    const name = encoder.encode(path), content = typeof source === "string" ? encoder.encode(source) : source;
    budget.reserve(designZipEntryBytes(path, content.byteLength));
    const crc = crc32(content);
    const header = new Uint8Array(30 + name.length); const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); view.setUint16(4, 20, true); view.setUint16(6, 0x800, true); view.setUint32(14, crc, true); view.setUint32(18, content.length, true); view.setUint32(22, content.length, true); view.setUint16(26, name.length, true); header.set(name, 30);
    local.push(header, content);
    const entry = new Uint8Array(46 + name.length); const record = new DataView(entry.buffer);
    record.setUint32(0, 0x02014b50, true); record.setUint16(4, 20, true); record.setUint16(6, 20, true); record.setUint16(8, 0x800, true); record.setUint32(16, crc, true); record.setUint32(20, content.length, true); record.setUint32(24, content.length, true); record.setUint16(28, name.length, true); record.setUint32(42, offset, true); entry.set(name, 46);
    central.push(entry); centralSize += entry.length; offset += header.length + content.length;
  }
  const count = Object.keys(files).length, footer = new Uint8Array(22), end = new DataView(footer.buffer);
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true); end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return new Blob([...local, ...central, footer], { type: "application/zip" });
}
