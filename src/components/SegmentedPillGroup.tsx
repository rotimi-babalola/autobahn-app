"use client";

export interface SegmentedPillOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly ariaLabel?: string;
}

export interface SegmentedPillGroupProps<T extends string> {
  readonly ariaLabel: string;
  readonly value: T;
  readonly onChange: (nextValue: T) => void;
  readonly options: readonly SegmentedPillOption<T>[];
  readonly className?: string;
  readonly optionClassName?: string;
}

export function SegmentedPillGroup<T extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  className = "",
  optionClassName = "",
}: SegmentedPillGroupProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 rounded-pill bg-surface-soft p-1 ${className}`.trim()}
    >
      {options.map((option) => {
        const isSelected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isSelected}
            aria-label={option.ariaLabel}
            onClick={() => onChange(option.value)}
            className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill text-sm font-medium transition-colors ${optionClassName} ${
              isSelected
                ? "bg-uber-black text-canvas hover:bg-uber-black-elevated focus-visible:ring-2 focus-visible:ring-canvas"
                : "bg-surface-soft text-ink hover:bg-surface-pressed"
            }`.trim()}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
