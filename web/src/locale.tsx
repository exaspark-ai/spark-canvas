import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  persistSparkLocalePreference,
  readSparkLocalePreference,
  type SparkLocale,
} from "./lib/localePreference";

export type { SparkLocale };

interface LocaleState {
  locale: SparkLocale;
  setLocale: (locale: SparkLocale) => void;
  text: <T>(zh: T, en: T) => T;
}

const LocaleContext = createContext<LocaleState | undefined>(undefined);

export function LocaleProvider({ children }: { children: ReactNode }) {
  // Persist only an explicit language choice.
  const [locale, setLocaleState] = useState<SparkLocale>(readSparkLocalePreference);

  useLayoutEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
  }, [locale]);

  const setLocale = useCallback((next: SparkLocale) => {
    persistSparkLocalePreference(next);
    setLocaleState(next);
  }, []);

  const text = useCallback(<T,>(zh: T, en: T): T => locale === "zh" ? zh : en, [locale]);
  const value = useMemo(() => ({ locale, setLocale, text }), [locale, setLocale, text]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleState {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("useLocale must be used within a LocaleProvider");
  return value;
}
