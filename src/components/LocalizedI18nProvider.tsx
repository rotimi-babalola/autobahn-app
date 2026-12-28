"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, type ReactNode } from "react";
import { I18nProvider } from "@/i18n/provider";
import type { Locale } from "@/i18n/types";
import { switchLocaleInPath } from "@/lib/locale-routing";

export interface LocalizedI18nProviderProps {
  readonly initialLocale: Locale;
  readonly children: ReactNode;
}

export function LocalizedI18nProvider({ initialLocale, children }: LocalizedI18nProviderProps) {
  const router = useRouter();
  const pathname = usePathname();

  const handleLocaleChange = useCallback(
    (nextLocale: Locale) => {
      const currentPathname =
        pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/");
      const search = typeof window !== "undefined" ? window.location.search : "";
      const hash = typeof window !== "undefined" ? window.location.hash : "";
      const targetHref = switchLocaleInPath(`${currentPathname}${search}${hash}`, nextLocale);

      router.push(targetHref);
    },
    [pathname, router],
  );

  return (
    <I18nProvider initialLocale={initialLocale} onLocaleChange={handleLocaleChange}>
      {children}
    </I18nProvider>
  );
}
