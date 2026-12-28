"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createFormatters, type LocaleFormatters } from "./formatters";
import { createTranslator, getDictionary, type Dictionary, type Translator } from "./translate";
import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE_MAX_AGE_SECONDS,
  LOCALE_COOKIE_NAME,
  LOCALE_STORAGE_KEY,
  type Locale,
} from "./types";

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
  readonly onLocaleChange?: (nextLocale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

type BeforeLocaleChangeListener = (nextLocale: Locale) => void;
type SubscribeBeforeLocaleChange = (listener: BeforeLocaleChangeListener) => () => void;

const BeforeLocaleChangeContext = createContext<SubscribeBeforeLocaleChange | null>(null);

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

function noopSubscribe(): () => void {
  return () => {};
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

function buildLocaleCookie(locale: Locale, isSecure: boolean): string {
  const base = `${LOCALE_COOKIE_NAME}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
  return isSecure ? `${base}; Secure` : base;
}

function writeLocaleCookie(locale: Locale): boolean {
  if (typeof document === "undefined") {
    return false;
  }

  try {
    const isSecure = typeof window !== "undefined" && window.location?.protocol === "https:";
    document.cookie = buildLocaleCookie(locale, isSecure);
    return true;
  } catch {
    return false;
  }
}

export function I18nProvider({ children, initialLocale, onLocaleChange }: I18nProviderProps) {
  const isAuthoritative = initialLocale !== undefined;
  const safeInitialLocale = isLocale(initialLocale) ? initialLocale : DEFAULT_LOCALE;
  const [fallbackLocale, setFallbackLocale] = useState<Locale | null>(null);
  const [authoritativeOverride, setAuthoritativeOverride] = useState<Locale | null>(null);
  const [prevInitialLocale, setPrevInitialLocale] = useState<Locale | undefined>(initialLocale);
  const onLocaleChangeRef = useRef(onLocaleChange);
  const beforeLocaleChangeListenersRef = useRef<Set<BeforeLocaleChangeListener> | null>(null);

  useEffect(() => {
    onLocaleChangeRef.current = onLocaleChange;
  }, [onLocaleChange]);

  const subscribeBeforeLocaleChange = useCallback<SubscribeBeforeLocaleChange>((listener) => {
    if (beforeLocaleChangeListenersRef.current === null) {
      beforeLocaleChangeListenersRef.current = new Set();
    }
    const listeners = beforeLocaleChangeListenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  if (prevInitialLocale !== initialLocale) {
    setPrevInitialLocale(initialLocale);
    if (authoritativeOverride !== null) {
      setAuthoritativeOverride(null);
    }
  }

  const storedLocale = useSyncExternalStore(
    isAuthoritative ? noopSubscribe : subscribeLocaleStore,
    isAuthoritative ? getServerStoredLocale : readStoredLocale,
    getServerStoredLocale,
  );

  const locale = isAuthoritative
    ? (authoritativeOverride ?? safeInitialLocale)
    : (fallbackLocale ?? storedLocale ?? DEFAULT_LOCALE);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    (nextLocale: Locale) => {
      if (!isLocale(nextLocale) || nextLocale === locale) {
        return;
      }

      if (beforeLocaleChangeListenersRef.current !== null) {
        for (const listener of beforeLocaleChangeListenersRef.current) {
          listener(nextLocale);
        }
      }

      writeLocaleCookie(nextLocale);

      const navigateLocale = onLocaleChangeRef.current;

      if (isAuthoritative) {
        writeStoredLocale(nextLocale);
        if (!navigateLocale) {
          setAuthoritativeOverride(nextLocale);
        }
        navigateLocale?.(nextLocale);
        return;
      }

      if (writeStoredLocale(nextLocale)) {
        setFallbackLocale(null);
        notifyStoreListeners();
      } else {
        setFallbackLocale(nextLocale);
      }

      navigateLocale?.(nextLocale);
    },
    [isAuthoritative, locale],
  );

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

  return (
    <BeforeLocaleChangeContext.Provider value={subscribeBeforeLocaleChange}>
      <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
    </BeforeLocaleChangeContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider.");
  }
  return context;
}

export function useBeforeLocaleChange(listener: BeforeLocaleChangeListener): void {
  const subscribe = useContext(BeforeLocaleChangeContext);
  const listenerRef = useRef(listener);

  useEffect(() => {
    listenerRef.current = listener;
  }, [listener]);

  useEffect(() => {
    if (!subscribe) {
      return;
    }
    return subscribe((nextLocale) => {
      listenerRef.current(nextLocale);
    });
  }, [subscribe]);
}
