"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createFormatters, type LocaleFormatters } from "./formatters";
import { createTranslator, getDictionary, type Dictionary, type Translator } from "./translate";
import { DEFAULT_LOCALE, isLocale, LOCALE_STORAGE_KEY, type Locale } from "./types";

export interface I18nContextValue {
  readonly locale: Locale;
  readonly setLocale: (nextLocale: Locale) => void;
  readonly toggleLocale: () => void;
  readonly dictionary: Dictionary;
  readonly t: Translator;
  readonly format: LocaleFormatters;
}

export interface I18nProviderProps {
  readonly children: ReactNode;
  readonly initialLocale?: Locale;
}

const I18nContext = createContext<I18nContextValue | null>(null);

type StoreListener = () => void;
const storeListeners = new Set<StoreListener>();

function notifyStoreListeners(): void {
  for (const listener of storeListeners) {
    listener();
  }
}

function subscribeLocaleStore(onStoreChange: StoreListener): () => void {
  storeListeners.add(onStoreChange);

  if (typeof window === "undefined") {
    return () => {
      storeListeners.delete(onStoreChange);
    };
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === LOCALE_STORAGE_KEY) {
      onStoreChange();
    }
  };

  window.addEventListener("storage", handleStorage);
  return () => {
    storeListeners.delete(onStoreChange);
    window.removeEventListener("storage", handleStorage);
  };
}

function readStoredLocale(): Locale | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

function getServerStoredLocale(): Locale | null {
  return null;
}

function writeStoredLocale(locale: Locale): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    return true;
  } catch {
    return false;
  }
}

export function I18nProvider({ children, initialLocale = DEFAULT_LOCALE }: I18nProviderProps) {
  const safeInitialLocale = isLocale(initialLocale) ? initialLocale : DEFAULT_LOCALE;
  const [fallbackLocale, setFallbackLocale] = useState<Locale | null>(null);

  const storedLocale = useSyncExternalStore(
    subscribeLocaleStore,
    readStoredLocale,
    getServerStoredLocale,
  );

  const locale = fallbackLocale ?? storedLocale ?? safeInitialLocale;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((nextLocale: Locale) => {
    if (!isLocale(nextLocale)) {
      return;
    }

    if (writeStoredLocale(nextLocale)) {
      setFallbackLocale(null);
      notifyStoreListeners();
    } else {
      setFallbackLocale(nextLocale);
    }
  }, []);

  const toggleLocale = useCallback(() => {
    setLocale(locale === "en" ? "de" : "en");
  }, [locale, setLocale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      toggleLocale,
      dictionary: getDictionary(locale),
      t: createTranslator(locale),
      format: createFormatters(locale),
    }),
    [locale, setLocale, toggleLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider.");
  }
  return context;
}
