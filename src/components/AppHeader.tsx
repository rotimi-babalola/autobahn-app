"use client";

import { useI18n } from "@/i18n/provider";

export function AppHeader() {
  const { locale, setLocale, t } = useI18n();

  return (
    <header className="fixed inset-x-3 top-3 z-30 flex items-center justify-between gap-3 rounded-card border border-surface-pressed bg-canvas px-4 py-2 shadow-float lg:sticky lg:inset-auto lg:top-0 lg:w-full lg:rounded-none lg:border-0 lg:border-b lg:border-surface-pressed lg:px-6 lg:py-3 lg:shadow-none">
      <div className="flex min-w-0 items-center gap-2.5">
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
        <h1 className="font-display truncate text-base font-bold text-ink lg:text-xl">
          {t("app.name")}
        </h1>
      </div>

      <div
        role="group"
        aria-label={t("app.languageLabel")}
        className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-surface-soft p-1"
      >
        <button
          type="button"
          aria-pressed={locale === "en"}
          aria-label={t("app.switchToEn")}
          onClick={() => setLocale("en")}
          className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 text-sm font-medium transition-colors ${
            locale === "en"
              ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
              : "bg-surface-soft text-ink hover:bg-surface-pressed"
          }`}
        >
          {t("app.localeEn")}
        </button>
        <button
          type="button"
          aria-pressed={locale === "de"}
          aria-label={t("app.switchToDe")}
          onClick={() => setLocale("de")}
          className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 text-sm font-medium transition-colors ${
            locale === "de"
              ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
              : "bg-surface-soft text-ink hover:bg-surface-pressed"
          }`}
        >
          {t("app.localeDe")}
        </button>
      </div>
    </header>
  );
}
