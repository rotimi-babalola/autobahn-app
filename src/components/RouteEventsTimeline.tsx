"use client";

import { memo, useId, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "@/i18n/provider";
import type { AutobahnFeedResult, AutobahnItem } from "@/modules/autobahn-feed/types";
import type { TripIntelligenceResult } from "@/modules/trip-intelligence/types";
import type { MapFocusTarget } from "./app-shell-types";
import {
  AlertCard,
  HolidayCard,
  RoadEventCard,
  TimelineEmptyState,
  WeatherSegmentCard,
  WebcamCard,
} from "./RouteTimelineCards";

export type TimelineCategory =
  "closures" | "warnings" | "roadworks" | "alerts" | "holidays" | "weather" | "webcams";

const TIMELINE_CATEGORY_ORDER: readonly TimelineCategory[] = [
  "closures",
  "warnings",
  "roadworks",
  "alerts",
  "holidays",
  "weather",
  "webcams",
];

const DEFAULT_TAB_PRIORITY: readonly TimelineCategory[] = [
  "closures",
  "alerts",
  "warnings",
  "roadworks",
  "holidays",
  "weather",
  "webcams",
];

export interface RouteEventsTimelineProps {
  readonly autobahn: AutobahnFeedResult;
  readonly intelligence: TripIntelligenceResult;
  readonly focusedItem: MapFocusTarget | null;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
  readonly onOpenWebcam: (webcam: AutobahnItem) => void;
  readonly resetKey?: unknown;
}

function getCategoryCounts(
  autobahn: AutobahnFeedResult,
  intelligence: TripIntelligenceResult,
): Readonly<Record<TimelineCategory, number>> {
  return {
    closures: autobahn.closures.length,
    warnings: autobahn.warnings.length,
    roadworks: autobahn.roadworks.length,
    alerts: intelligence.alerts.length,
    holidays: intelligence.holidayAdvisories.length,
    weather: intelligence.weatherAlongRoute.length,
    webcams: autobahn.webcams.length,
  };
}

function getDefaultTimelineTab(
  counts: Readonly<Record<TimelineCategory, number>>,
): TimelineCategory {
  for (const category of DEFAULT_TAB_PRIORITY) {
    if (counts[category] > 0) {
      return category;
    }
  }
  return "closures";
}

interface TabSelectionState {
  readonly resetKey: unknown;
  readonly autobahn: AutobahnFeedResult;
  readonly intelligence: TripIntelligenceResult;
  readonly activeTab: TimelineCategory;
}

export const RouteEventsTimeline = memo(function RouteEventsTimeline({
  autobahn,
  intelligence,
  focusedItem,
  onFocusItem,
  onOpenWebcam,
  resetKey,
}: RouteEventsTimelineProps) {
  const { format, t } = useI18n();
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<TimelineCategory, HTMLButtonElement | null>>>({});

  const counts = getCategoryCounts(autobahn, intelligence);
  const defaultTab = getDefaultTimelineTab(counts);

  const [selection, setSelection] = useState<TabSelectionState>(() => ({
    resetKey,
    autobahn,
    intelligence,
    activeTab: defaultTab,
  }));

  const hasPlanChanged =
    resetKey !== undefined || selection.resetKey !== undefined
      ? selection.resetKey !== resetKey
      : selection.autobahn !== autobahn || selection.intelligence !== intelligence;

  if (hasPlanChanged) {
    setSelection({
      resetKey,
      autobahn,
      intelligence,
      activeTab: defaultTab,
    });
  }

  const activeTab = hasPlanChanged ? defaultTab : selection.activeTab;

  const setActiveTab = (nextTab: TimelineCategory) => {
    setSelection((prev) => (prev.activeTab === nextTab ? prev : { ...prev, activeTab: nextTab }));
  };

  const tabLabels: Readonly<Record<TimelineCategory, string>> = {
    closures: t("timeline.closuresTab"),
    warnings: t("timeline.warningsTab"),
    roadworks: t("timeline.roadworksTab"),
    alerts: t("timeline.alertsTab"),
    holidays: t("timeline.holidaysTab"),
    weather: t("timeline.weatherTab"),
    webcams: t("timeline.webcamsTab"),
  };

  const activateByIndex = (nextIndex: number) => {
    const nextCategory = TIMELINE_CATEGORY_ORDER[nextIndex];
    if (!nextCategory) {
      return;
    }
    setActiveTab(nextCategory);
    tabRefs.current[nextCategory]?.focus();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        activateByIndex((currentIndex + 1) % TIMELINE_CATEGORY_ORDER.length);
        break;
      case "ArrowLeft":
        event.preventDefault();
        activateByIndex(
          (currentIndex - 1 + TIMELINE_CATEGORY_ORDER.length) % TIMELINE_CATEGORY_ORDER.length,
        );
        break;
      case "Home":
        event.preventDefault();
        activateByIndex(0);
        break;
      case "End":
        event.preventDefault();
        activateByIndex(TIMELINE_CATEGORY_ORDER.length - 1);
        break;
      default:
        break;
    }
  };

  const renderPanelContent = (category: TimelineCategory) => {
    switch (category) {
      case "closures":
        if (autobahn.closures.length === 0) {
          return <TimelineEmptyState message={t("timeline.emptyClosures")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {autobahn.closures.map((item) => (
              <li key={item.id} className="min-w-0">
                <RoadEventCard
                  item={item}
                  categoryKind="closure"
                  isFocused={focusedItem?.kind === "closure" && focusedItem.id === item.id}
                  onFocusItem={onFocusItem}
                />
              </li>
            ))}
          </ul>
        );
      case "warnings":
        if (autobahn.warnings.length === 0) {
          return <TimelineEmptyState message={t("timeline.emptyWarnings")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {autobahn.warnings.map((item) => (
              <li key={item.id} className="min-w-0">
                <RoadEventCard
                  item={item}
                  categoryKind="warning"
                  isFocused={focusedItem?.kind === "warning" && focusedItem.id === item.id}
                  onFocusItem={onFocusItem}
                />
              </li>
            ))}
          </ul>
        );
      case "roadworks":
        if (autobahn.roadworks.length === 0) {
          return <TimelineEmptyState message={t("timeline.emptyRoadworks")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {autobahn.roadworks.map((item) => (
              <li key={item.id} className="min-w-0">
                <RoadEventCard
                  item={item}
                  categoryKind="roadwork"
                  isFocused={focusedItem?.kind === "roadwork" && focusedItem.id === item.id}
                  onFocusItem={onFocusItem}
                />
              </li>
            ))}
          </ul>
        );
      case "alerts":
        if (intelligence.alerts.length === 0) {
          return <TimelineEmptyState message={t("alerts.empty")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {intelligence.alerts.map((alert) => (
              <li key={alert.id} className="min-w-0">
                <AlertCard alert={alert} />
              </li>
            ))}
          </ul>
        );
      case "holidays":
        if (intelligence.holidayAdvisories.length === 0) {
          return <TimelineEmptyState message={t("holidays.empty")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {intelligence.holidayAdvisories.map((advisory, index) => (
              <li
                key={`${advisory.state}-${advisory.kind}-${advisory.name}-${advisory.startDate}-${advisory.endDate}-${index}`}
                className="min-w-0"
              >
                <HolidayCard advisory={advisory} />
              </li>
            ))}
          </ul>
        );
      case "weather":
        if (intelligence.weatherAlongRoute.length === 0) {
          return <TimelineEmptyState message={t("weather.empty")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {intelligence.weatherAlongRoute.map((segment) => {
              const focusId = String(segment.waypointIndex);
              return (
                <li key={`${segment.waypointIndex}-${segment.etaIso}`} className="min-w-0">
                  <WeatherSegmentCard
                    segment={segment}
                    isFocused={
                      focusedItem?.kind === "weather_segment" && focusedItem.id === focusId
                    }
                    onFocusItem={onFocusItem}
                  />
                </li>
              );
            })}
          </ul>
        );
      case "webcams":
        if (autobahn.webcams.length === 0) {
          return <TimelineEmptyState message={t("timeline.emptyWebcams")} />;
        }
        return (
          <ul className="flex min-w-0 flex-col gap-3">
            {autobahn.webcams.map((item) => (
              <li key={item.id} className="min-w-0">
                <WebcamCard
                  item={item}
                  isFocused={focusedItem?.kind === "webcam" && focusedItem.id === item.id}
                  onFocusItem={onFocusItem}
                  onOpenWebcam={onOpenWebcam}
                />
              </li>
            ))}
          </ul>
        );
    }
  };

  const heading = t("timeline.heading");

  return (
    <section aria-label={heading} className="flex min-w-0 flex-col gap-3">
      <h2 className="font-display text-base font-bold text-ink">{heading}</h2>

      <div role="tablist" aria-label={heading} className="flex min-w-0 flex-wrap gap-2">
        {TIMELINE_CATEGORY_ORDER.map((category, index) => {
          const isSelected = activeTab === category;
          const tabId = `${baseId}-tab-${category}`;
          const panelId = `${baseId}-panel-${category}`;

          return (
            <button
              key={category}
              ref={(node) => {
                tabRefs.current[category] = node;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(category)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`inline-flex min-h-[44px] max-w-full cursor-pointer items-center gap-1.5 rounded-pill px-3.5 py-2 text-xs font-medium transition-colors ${
                isSelected
                  ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                  : "bg-surface-soft text-ink hover:bg-surface-pressed"
              }`}
            >
              <span>{tabLabels[category]}</span>{" "}
              <span
                className={`tabular-nums inline-flex min-w-[20px] items-center justify-center rounded-pill px-1.5 py-0.5 text-[11px] font-medium leading-4 ${
                  isSelected ? "bg-uber-black-elevated text-canvas" : "bg-canvas text-ink"
                }`}
              >
                {format.number(counts[category])}
              </span>
            </button>
          );
        })}
      </div>

      {TIMELINE_CATEGORY_ORDER.map((category) => {
        const isSelected = activeTab === category;
        const tabId = `${baseId}-tab-${category}`;
        const panelId = `${baseId}-panel-${category}`;

        return (
          <div
            key={category}
            id={panelId}
            role="tabpanel"
            aria-labelledby={tabId}
            hidden={!isSelected}
            className="min-w-0"
          >
            {isSelected ? renderPanelContent(category) : null}
          </div>
        );
      })}
    </section>
  );
});
