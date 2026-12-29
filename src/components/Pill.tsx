import type { HTMLAttributes } from "react";

export type PillTone = "soft" | "subtle" | "canvas" | "closure" | "warning" | "roadwork" | "go";
export type PillSize = "sm" | "md";

const TONE_CLASSES: Readonly<Record<PillTone, string>> = {
  soft: "bg-surface-soft text-ink",
  subtle: "bg-surface-subtle text-ink-body",
  canvas: "bg-canvas text-ink",
  closure: "bg-status-closure-bg text-status-closure-text",
  warning: "bg-status-warning-bg text-status-warning-text",
  roadwork: "bg-status-roadwork-bg text-status-roadwork-text",
  go: "bg-status-go-bg text-status-go-text",
};

const SIZE_CLASSES: Readonly<Record<PillSize, string>> = {
  sm: "px-2.5 py-0.5 text-xs",
  md: "px-3 py-1 text-xs",
};

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  readonly tone?: PillTone;
  readonly size?: PillSize;
  readonly tabular?: boolean;
}

export function Pill({
  tone = "soft",
  size = "sm",
  tabular = false,
  className = "",
  children,
  ...rest
}: PillProps) {
  const classes = [
    "inline-flex max-w-full items-center rounded-pill font-medium",
    tabular ? "tabular-nums" : "",
    SIZE_CLASSES[size],
    TONE_CLASSES[tone],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={classes} {...rest}>
      {children}
    </span>
  );
}
