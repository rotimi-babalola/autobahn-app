"use client";

import { memo, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "@/i18n/provider";
import type { AutobahnFeedResult, AutobahnItem } from "@/modules/autobahn-feed/types";
import type { TripIntelligenceResult } from "@/modules/trip-intelligence/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { MapFocusTarget } from "./app-shell-types";
import {
  AlertCard,
  HolidayCard,
  RoadEventCard,
  TimelineEmptyState,
  WeatherSegmentCard,
  type RoadEventCategory,
} from "./RouteTimelineCards";
import { getNextTabIndex } from "./tablist-navigation";

export type TimelineCategory =
  "closures" | "warnings" | "roadworks" | "alerts" | "holidays" | "weather";

export type RouteEventsTimelinePlan = Pick<TripPlanResponse, "autobahn" | "intelligence">;

const TIMELINE_CATEGORY_ORDER: readonly TimelineCategory[] = [
  "closures",
  "warnings",
  "roadworks",
  "alerts",
  "holidays",
  "weather",
];

const DEFAULT_TAB_PRIORITY: readonly TimelineCategory[] = [
  "closures",
  "alerts",
  "warnings",
  "roadworks",
  "holidays",
  "weather",
];

type RoadEventTabCategory = "closures" | "warnings" | "roadworks";

interface RoadEventTabConfig {
  readonly kind: RoadEventCategory;
  readonly getItems: (feed: AutobahnFeedResult) => readonly AutobahnItem[];
  readonly emptyKey:
    "timeline.emptyClosures" | "timeline.emptyWarnings" | "timeline.emptyRoadworks";
}

const ROAD_EVENT_TAB_CONFIG: Readonly<Record<RoadEventTabCategory, RoadEventTabConfig>> = {
  closures: {
    kind: "closure",
    getItems: (feed) => feed.closures,
    emptyKey: "timeline.emptyClosures",
  },
  warnings: {
    kind: "warning",
    getItems: (feed) => feed.warnings,
    emptyKey: "timeline.emptyWarnings",
  },
  roadworks: {
    kind: "roadwork",
    getItems: (feed) => feed.roadworks,
    emptyKey: "timeline.emptyRoadworks",
  },
};

export interface RouteEventsTimelineProps {
  readonly plan: RouteEventsTimelinePlan;
  readonly focusedItem: MapFocusTarget | null;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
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

function renderTimelineList<T>(
  items: readonly T[],
  emptyMessage: string,
  getKey: (item: T, index: number) => string,
  renderItem: (item: T) => ReactNode,
): ReactNode {
  if (items.length === 0) {
    return <TimelineEmptyState message={emptyMessage} />;
  }
  return (
    <ul className="flex min-w-0 flex-col gap-3">
      {items.map((item, index) => (
        <li key={getKey(item, index)} className="min-w-0">
          {renderItem(item)}
        </li>
      ))}
    </ul>
  );
}

function getTimelineTabForFocus(focusedItem: MapFocusTarget | null): TimelineCategory | null {
  if (focusedItem === null) {
    return null;
  }
  switch (focusedItem.kind) {
    case "closure":
      return "closures";
    case "warning":
      return "warnings";
    case "roadwork":
      return "roadworks";
    case "weather_segment":
      return "weather";
    case "fuel_stop":
    case "ev_stop":
      return null;
  }
}

interface TabSelectionState {
  readonly plan: RouteEventsTimelinePlan;
  readonly focusedItem: MapFocusTarget | null;
  readonly activeTab: TimelineCategory;
}

export const RouteEventsTimeline = memo(function RouteEventsTimeline({
  plan,
  focusedItem,
  onFocusItem,
}: RouteEventsTimelineProps) {
  const { format, t } = useI18n();
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<TimelineCategory, HTMLButtonElement | null>>>({});

  const { autobahn, intelligence } = plan;
  const counts = getCategoryCounts(autobahn, intelligence);
  const defaultTab = getDefaultTimelineTab(counts);

  const [selection, setSelection] = useState<TabSelectionState>(() => ({
    plan,
    focusedItem,
    activeTab: getTimelineTabForFocus(focusedItem) ?? defaultTab,
  }));

  const hasPlanChanged = selection.plan !== plan;
  const hasFocusChanged = selection.focusedItem !== focusedItem;

  let activeTab = selection.activeTab;
  if (hasPlanChanged) {
    activeTab = getTimelineTabForFocus(focusedItem) ?? defaultTab;
    setSelection({
      plan,
      focusedItem,
      activeTab,
    });
  } else if (hasFocusChanged) {
    activeTab = getTimelineTabForFocus(focusedItem) ?? selection.activeTab;
    setSelection({
      plan,
      focusedItem,
      activeTab,
    });
  }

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
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    const nextIndex = getNextTabIndex(event, currentIndex, TIMELINE_CATEGORY_ORDER.length);
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextCategory = TIMELINE_CATEGORY_ORDER[nextIndex];
    if (!nextCategory) {
      return;
    }
    setActiveTab(nextCategory);
    tabRefs.current[nextCategory]?.focus();
  };

  const renderPanelContent = (category: TimelineCategory): ReactNode => {
    switch (category) {
      case "closures":
      case "warnings":
      case "roadworks": {
        const config = ROAD_EVENT_TAB_CONFIG[category];
        return renderTimelineList(
          config.getItems(autobahn),
          t(config.emptyKey),
          (item) => item.id,
          (item) => (
            <RoadEventCard
              item={item}
              categoryKind={config.kind}
              isFocused={focusedItem?.kind === config.kind && focusedItem.id === item.id}
              onFocusItem={onFocusItem}
            />
          ),
        );
      }
      case "alerts":
        return renderTimelineList(
          intelligence.alerts,
          t("alerts.empty"),
          (alert) => alert.id,
          (alert) => <AlertCard alert={alert} />,
        );
      case "holidays":
        return renderTimelineList(
          intelligence.holidayAdvisories,
          t("holidays.empty"),
          (advisory, index) =>
            `${advisory.state}-${advisory.kind}-${advisory.name}-${advisory.startDate}-${advisory.endDate}-${index}`,
          (advisory) => <HolidayCard advisory={advisory} />,
        );
      case "weather":
        return renderTimelineList(
          intelligence.weatherAlongRoute,
          t("weather.empty"),
          (segment) => `${segment.waypointIndex}-${segment.etaIso}`,
          (segment) => {
            const focusId = String(segment.waypointIndex);
            return (
              <WeatherSegmentCard
                segment={segment}
                isFocused={focusedItem?.kind === "weather_segment" && focusedItem.id === focusId}
                onFocusItem={onFocusItem}
              />
            );
          },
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
