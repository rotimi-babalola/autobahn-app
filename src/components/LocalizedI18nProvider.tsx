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
      const currentPathname = pathname ?? window.location.pathname;
      const targetHref = switchLocaleInPath(
        `${currentPathname}${window.location.search}${window.location.hash}`,
        nextLocale,
      );

      router.push(targetHref, { scroll: false });
    },
    [pathname, router],
  );

  return (
    <I18nProvider initialLocale={initialLocale} onLocaleChange={handleLocaleChange}>
      {children}
    </I18nProvider>
  );
}
