export type SparkStorage = Pick<Storage, "getItem" | "setItem">;

/** Keep existing browser data when adopting the Spark namespace. */
export function readSparkStorage(storage: SparkStorage, key: string): string | null {
  const current = storage.getItem(key);
  // An empty canonical value is still authoritative.
  if (current !== null || !key.startsWith("spark:")) return current;
  const legacy = storage.getItem(`vv:${key.slice("spark:".length)}`);
  if (legacy !== null) {
    try { storage.setItem(key, legacy); } catch { /* Readable legacy data is usable even if storage is full. */ }
  }
  return legacy;
}
