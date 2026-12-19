"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
import { formatLocalDateTimeInput } from "@/lib/departure-time";

export interface DeparturePickerProps {
  readonly id: string;
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly invalid?: boolean;
  readonly errorId?: string;
}

export const DeparturePicker = memo(function DeparturePicker({
  id,
  value,
  onChange,
  invalid = false,
  errorId,
}: DeparturePickerProps) {
  const { t } = useI18n();

  const handleNowClick = () => {
    onChange(formatLocalDateTimeInput(new Date()));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-ink-body">
        {t("tripForm.departureLabel")}
      </label>

      <div className="flex items-center gap-2">
        <div className="flex min-h-[44px] min-w-0 flex-1 items-center rounded-input bg-surface-subtle transition-shadow focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-uber-black">
          <input
            id={id}
            type="datetime-local"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            aria-invalid={invalid ? "true" : undefined}
            aria-describedby={invalid && errorId ? errorId : undefined}
            className="tabular-nums min-h-[44px] w-full min-w-0 bg-transparent px-3.5 py-2 text-sm text-ink focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={handleNowClick}
          className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-pill bg-surface-soft px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-pressed"
        >
          {t("tripForm.departNow")}
        </button>
      </div>
    </div>
  );
});
