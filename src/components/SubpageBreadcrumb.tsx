import Link from "next/link";
import { createTranslator, type Locale } from "@/i18n";
import { buildLocalizedPath } from "@/lib/locale-routing";

export interface SubpageBreadcrumbProps {
  readonly locale: Locale;
  readonly currentLabel: string;
}

export function SubpageBreadcrumb({ locale, currentLabel }: SubpageBreadcrumbProps) {
  const t = createTranslator(locale);
  const directoryHref = buildLocalizedPath(locale, "/autobahn");

  return (
    <nav aria-label={t("navigation.breadcrumbLabel")} data-subpage-breadcrumb="true">
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-ink-body">
        <li>
          <Link
            href={directoryHref}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-pill border border-surface-pressed bg-surface-subtle px-3 text-xs font-medium text-ink transition-colors hover:border-uber-black hover:bg-surface-soft"
          >
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M8.5 3L4.5 7L8.5 11"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{t("navigation.allAutobahnen")}</span>
          </Link>
        </li>
        <li aria-hidden="true" className="select-none text-ink-body">
          /
        </li>
        <li>
          <span aria-current="page" className="tabular-nums font-medium text-ink">
            {currentLabel}
          </span>
        </li>
      </ol>
    </nav>
  );
}
