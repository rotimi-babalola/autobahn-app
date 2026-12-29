"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { memo, useCallback } from "react";
import { useI18n } from "@/i18n/provider";
import type { Locale } from "@/i18n/types";
import { APP_NAME } from "@/lib/brand";
import { buildLocalizedPath, stripLocaleFromPathname } from "@/lib/locale-routing";
import { SegmentedPillGroup } from "./SegmentedPillGroup";

export interface AppHeaderProps {
  readonly onBeforeLocaleChange?: (nextLocale: Locale) => void;
  readonly brandAsHeading?: boolean;
}

export const AppHeader = memo(function AppHeader({
  onBeforeLocaleChange,
  brandAsHeading = true,
}: AppHeaderProps) {
  const { locale, setLocale, t } = useI18n();
  const pathname = usePathname();
  const homeHref = buildLocalizedPath(locale);
  const directoryHref = buildLocalizedPath(locale, "/autobahn");
  const isDirectoryPage = pathname !== null && stripLocaleFromPathname(pathname) === "/autobahn";

  const handleLocaleChange = useCallback(
    (nextLocale: Locale) => {
      if (nextLocale === locale) {
        return;
      }

      try {
        onBeforeLocaleChange?.(nextLocale);
      } catch {
        // Never allow pre-switch hooks (e.g. handoff capture) to block locale persistence or navigation.
      }

      setLocale(nextLocale);
    },
    [locale, onBeforeLocaleChange, setLocale],
  );

  const BrandWrapper = brandAsHeading ? "h1" : "div";

  return (
    <header className="fixed inset-x-3 top-3 z-30 flex items-center justify-between gap-2 rounded-card border border-surface-pressed bg-canvas px-3 py-2 shadow-float sm:gap-3 sm:px-4 lg:sticky lg:inset-auto lg:top-0 lg:w-full lg:rounded-none lg:border-0 lg:border-b lg:border-surface-pressed lg:px-6 lg:py-3 lg:shadow-none">
      <BrandWrapper className="flex min-w-0 items-center">
        <Link
          href={homeHref}
          className="inline-flex min-h-[44px] min-w-[44px] max-w-full items-center gap-2 rounded-input text-ink transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black sm:gap-2.5"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-input bg-uber-black text-canvas"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 18 18"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M5.5 15L7.5 3M12.5 15L10.5 3M9 5.5V7.5M9 10.5V13"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="font-display truncate text-base font-bold text-ink lg:text-xl">
            {APP_NAME}
          </span>
        </Link>
      </BrandWrapper>

      <div className="flex shrink-0 items-center gap-2">
        <nav aria-label={t("navigation.primaryLabel")}>
          <Link
            href={directoryHref}
            aria-label={t("navigation.directoryLinkLabel")}
            aria-current={isDirectoryPage ? "page" : undefined}
            className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-pill px-3 text-xs font-medium transition-colors ${
              isDirectoryPage
                ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                : "bg-surface-soft text-ink hover:bg-surface-pressed"
            }`}
          >
            {t("navigation.directoryLink")}
          </Link>
        </nav>

        <SegmentedPillGroup
          ariaLabel={t("app.languageLabel")}
          value={locale}
          onChange={handleLocaleChange}
          className="shrink-0"
          optionClassName="min-w-[44px] px-3.5"
          options={[
            { value: "en", label: t("app.localeEn"), ariaLabel: t("app.switchToEn") },
            { value: "de", label: t("app.localeDe"), ariaLabel: t("app.switchToDe") },
          ]}
        />
      </div>
    </header>
  );
});
