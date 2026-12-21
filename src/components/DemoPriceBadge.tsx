"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";

export interface DemoPriceBadgeProps {
  readonly isDemoPrices: boolean;
}

export const DemoPriceBadge = memo(function DemoPriceBadge({ isDemoPrices }: DemoPriceBadgeProps) {
  const { t } = useI18n();
  const showSetupHint = process.env.NODE_ENV === "development";

  if (isDemoPrices !== true) {
    return null;
  }

  return (
    <div
      role="note"
      aria-label={t("demoPrices.title")}
      data-demo-prices-badge="true"
      className="min-w-0 rounded-card-sm border border-surface-pressed bg-surface-subtle p-3.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          data-demo-prices-pill="true"
          className="inline-flex items-center rounded-pill border border-surface-pressed bg-surface-soft px-3 py-1 text-xs font-medium text-ink"
        >
          {t("demoPrices.badge")}
        </span>
        <p className="text-xs font-medium text-ink">{t("demoPrices.title")}</p>
      </div>
      <p className="mt-2 break-words text-xs leading-5 text-ink-body">
        {t("demoPrices.description")}
      </p>
      {showSetupHint ? (
        <p className="mt-1 break-words text-xs leading-5 text-ink-body">
          {t("demoPrices.setupHint")}
        </p>
      ) : null}
    </div>
  );
});
