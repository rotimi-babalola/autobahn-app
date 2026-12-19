"use client";

import { memo, useRef, type KeyboardEvent } from "react";
import { useI18n } from "@/i18n/provider";

export type PlanningMode = "trip" | "corridor";

export interface ModeSwitcherProps {
  readonly mode: PlanningMode;
  readonly onModeChange: (nextMode: PlanningMode) => void;
  readonly tripTabId: string;
  readonly corridorTabId: string;
  readonly tripPanelId: string;
  readonly corridorPanelId: string;
}

export const ModeSwitcher = memo(function ModeSwitcher({
  mode,
  onModeChange,
  tripTabId,
  corridorTabId,
  tripPanelId,
  corridorPanelId,
}: ModeSwitcherProps) {
  const { t } = useI18n();
  const tripTabRef = useRef<HTMLButtonElement | null>(null);
  const corridorTabRef = useRef<HTMLButtonElement | null>(null);

  const tabs = [
    {
      value: "trip" as const,
      id: tripTabId,
      panelId: tripPanelId,
      label: t("modes.tripPlanner"),
      ref: tripTabRef,
    },
    {
      value: "corridor" as const,
      id: corridorTabId,
      panelId: corridorPanelId,
      label: t("modes.corridorExplorer"),
      ref: corridorTabRef,
    },
  ];

  const activateByIndex = (nextIndex: number) => {
    const target = tabs[nextIndex];
    if (!target) {
      return;
    }
    onModeChange(target.value);
    target.ref.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        activateByIndex((currentIndex + 1) % tabs.length);
        break;
      case "ArrowLeft":
        event.preventDefault();
        activateByIndex((currentIndex - 1 + tabs.length) % tabs.length);
        break;
      case "Home":
        event.preventDefault();
        activateByIndex(0);
        break;
      case "End":
        event.preventDefault();
        activateByIndex(tabs.length - 1);
        break;
      default:
        break;
    }
  };

  return (
    <div
      role="tablist"
      aria-label={t("modes.switcherLabel")}
      className="grid w-full grid-cols-2 gap-1 rounded-pill bg-surface-soft p-1"
    >
      {tabs.map((tab, index) => {
        const isSelected = mode === tab.value;
        return (
          <button
            key={tab.value}
            ref={tab.ref}
            id={tab.id}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={tab.panelId}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onModeChange(tab.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-pill-tab px-3 py-2 text-center text-sm font-medium transition-colors ${
              isSelected
                ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                : "bg-transparent text-ink hover:bg-surface-pressed"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
});
