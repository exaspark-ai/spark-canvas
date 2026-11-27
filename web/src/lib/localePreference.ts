import { readSparkStorage } from "./sparkStorage";

export type SparkLocale = "zh" | "en";

export const SPARK_LOCALE_STORAGE_KEY = "spark:locale";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function isLocale(value: unknown): value is SparkLocale {
  return value === "zh" || value === "en";
}

/** Use the stored language choice, with English as the first-visit default. */
export function resolveSparkLocale(
  stored: string | null,
  _languages: readonly string[] = [],
): SparkLocale {
  return isLocale(stored) ? stored : "en";
}

export function readSparkLocalePreference(
  storage?: StorageLike,
): SparkLocale {
  try {
    return resolveSparkLocale(readSparkStorage(storage ?? window.localStorage, SPARK_LOCALE_STORAGE_KEY));
  } catch {
    return resolveSparkLocale(null);
  }
}

export function persistSparkLocalePreference(
  locale: SparkLocale,
  storage?: StorageLike,
): void {
  try {
    (storage ?? window.localStorage).setItem(SPARK_LOCALE_STORAGE_KEY, locale);
  } catch {
    // With storage disabled, an explicit choice still applies for this session.
  }
}
