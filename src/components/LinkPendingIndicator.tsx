"use client";

import { useLinkStatus } from "next/link";
import { useI18n } from "@/i18n/provider";

export interface LinkPendingIndicatorProps {
  readonly className?: string;
}

export function LinkPendingIndicator({ className }: LinkPendingIndicatorProps) {
  const { pending } = useLinkStatus();
  const { t } = useI18n();

  if (!pending) {
    return null;
  }

  return (
    <span
      role="status"
      aria-live="polite"
      data-link-pending="true"
      className={
        className
          ? `inline-flex shrink-0 items-center ${className}`
          : "inline-flex shrink-0 items-center"
      }
    >
      <span
        aria-hidden="true"
        className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      <span className="sr-only">{t("navigation.loadingPage")}</span>
    </span>
  );
}
