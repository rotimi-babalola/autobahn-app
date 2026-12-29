"use client";

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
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
import { readUrlParam, updateUrlParams } from "./url-view-state";

export type TimelineCategory =
  "closures" | "warnings" | "roadworks" | "alerts" | "holidays" | "weather";

export type RouteEventsTimelinePlan = Pick<TripPlanResponse, "autobahn" | "intelligence">;

export const INITIAL_VISIBLE_TIMELINE_ITEMS = 8;
export const TIMELINE_PAGE_INCREMENT = 10;

const TIMELINE_CATEGORY_ORDER: readonly TimelineCategory[] = [
  "closures",
  "warnings",
  "roadworks",
  "alerts",
  "holidays",
  "weather",
];

function isTimelineCategory(value: string | null): value is TimelineCategory {
  return value !== null && (TIMELINE_CATEGORY_ORDER as readonly string[]).includes(value);
}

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
  readonly corridorRoadId?: string;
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

interface RoadFilterOption {
  readonly roadId: string;
  readonly count: number;
}

function getRoadFilterOptions(items: readonly AutobahnItem[]): readonly RoadFilterOption[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const roadId = item.roadId.trim();
    if (roadId.length === 0) {
      continue;
    }
    counts.set(roadId, (counts.get(roadId) ?? 0) + 1);
  }
  return Array.from(counts, ([roadId, count]) => ({ roadId, count }));
}

function isRoadEventCategory(category: TimelineCategory): category is RoadEventTabCategory {
  return category === "closures" || category === "warnings" || category === "roadworks";
}

function findFocusedItemIndex(
  plan: RouteEventsTimelinePlan,
  category: TimelineCategory,
  focusedItem: MapFocusTarget | null,
  selectedRoad: string | null,
): { readonly index: number; readonly needsRoadReset: boolean } {
  if (focusedItem === null) {
    return { index: -1, needsRoadReset: false };
  }
  if (isRoadEventCategory(category)) {
    const config = ROAD_EVENT_TAB_CONFIG[category];
    if (focusedItem.kind !== config.kind) {
      return { index: -1, needsRoadReset: false };
    }
    const allItems = config.getItems(plan.autobahn);
    const allIndex = allItems.findIndex((item) => item.id === focusedItem.id);
    if (allIndex === -1) {
      return { index: -1, needsRoadReset: false };
    }
    if (selectedRoad !== null && allItems[allIndex].roadId.trim() !== selectedRoad) {
      return { index: allIndex, needsRoadReset: true };
    }
    const filteredItems =
      selectedRoad === null
        ? allItems
        : allItems.filter((item) => item.roadId.trim() === selectedRoad);
    return {
      index: filteredItems.findIndex((item) => item.id === focusedItem.id),
      needsRoadReset: false,
    };
  }
  if (category === "weather" && focusedItem.kind === "weather_segment") {
    return {
      index: plan.intelligence.weatherAlongRoute.findIndex(
        (segment) => String(segment.waypointIndex) === focusedItem.id,
      ),
      needsRoadReset: false,
    };
  }
  return { index: -1, needsRoadReset: false };
}

function getFocusedIdForCategory(
  category: TimelineCategory,
  focusedItem: MapFocusTarget | null,
): string | null {
  if (focusedItem === null) {
    return null;
  }
  if (isRoadEventCategory(category)) {
    return focusedItem.kind === ROAD_EVENT_TAB_CONFIG[category].kind ? focusedItem.id : null;
  }
  if (category === "weather" && focusedItem.kind === "weather_segment") {
    return focusedItem.id;
  }
  return null;
}

interface TimelinePanelProps {
  readonly category: TimelineCategory;
  readonly panelId: string;
  readonly tabId: string;
  readonly isSelected: boolean;
  readonly visibleCount: number;
  readonly selectedRoad: string | null;
  readonly corridorRoadId?: string;
  readonly focusedItemId: string | null;
  readonly autobahn: AutobahnFeedResult;
  readonly intelligence: TripIntelligenceResult;
  readonly onSelectRoad: (nextRoad: string | null) => void;
  readonly onShowMore: (totalItems: number) => void;
  readonly onShowAll: (totalItems: number) => void;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}

const TimelinePanel = memo(function TimelinePanel({
  category,
  panelId,
  tabId,
  isSelected,
  visibleCount,
  selectedRoad,
  corridorRoadId,
  focusedItemId,
  autobahn,
  intelligence,
  onSelectRoad,
  onShowMore,
  onShowAll,
  onFocusItem,
}: TimelinePanelProps) {
  const { format, t } = useI18n();

  const renderPaginatedList = <T,>(
    items: readonly T[],
    emptyMessage: string,
    getKey: (item: T, index: number) => string,
    renderItem: (item: T) => ReactNode,
  ): ReactNode => {
    if (items.length === 0) {
      return <TimelineEmptyState message={emptyMessage} />;
    }

    const shownItems = items.slice(0, visibleCount);
    const remainingCount = items.length - shownItems.length;
    const nextBatch = Math.min(TIMELINE_PAGE_INCREMENT, remainingCount);

    return (
      <div className="flex min-w-0 flex-col gap-3">
        {renderTimelineList(shownItems, emptyMessage, getKey, renderItem)}

        {remainingCount > 0 ? (
          <div
            data-timeline-pagination="true"
            className="flex min-w-0 flex-col items-center gap-2 pt-1"
          >
            <p className="tabular-nums text-xs text-ink-body">
              {t("timeline.showingCount", {
                shown: format.number(shownItems.length),
                total: format.number(items.length),
              })}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-timeline-show-more="true"
                onClick={() => onShowMore(items.length)}
                className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill bg-surface-soft px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black"
              >
                {t("timeline.showMore", { count: format.number(nextBatch) })}
              </button>
              {remainingCount > TIMELINE_PAGE_INCREMENT ? (
                <button
                  type="button"
                  data-timeline-show-all="true"
                  onClick={() => onShowAll(items.length)}
                  className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill border border-surface-pressed bg-canvas px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black"
                >
                  {t("timeline.showAll", { total: format.number(items.length) })}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  let content: ReactNode;
  switch (category) {
    case "closures":
    case "warnings":
    case "roadworks": {
      const config = ROAD_EVENT_TAB_CONFIG[category];
      const allItems = config.getItems(autobahn);
      const roadOptions = getRoadFilterOptions(allItems);
      const activeRoadFilter =
        selectedRoad !== null && roadOptions.some((option) => option.roadId === selectedRoad)
          ? selectedRoad
          : null;
      const filteredItems =
        activeRoadFilter === null
          ? allItems
          : allItems.filter((item) => item.roadId.trim() === activeRoadFilter);

      content = (
        <div className="flex min-w-0 flex-col gap-3">
          {roadOptions.length >= 2 ? (
            <div
              role="group"
              aria-label={t("timeline.filterByRoadLabel")}
              data-road-filter="true"
              className="flex min-w-0 flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                aria-pressed={activeRoadFilter === null}
                data-road-filter-option="all"
                onClick={() => onSelectRoad(null)}
                className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black ${
                  activeRoadFilter === null
                    ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                    : "bg-surface-soft text-ink hover:bg-surface-pressed"
                }`}
              >
                <span>{t("timeline.filterAllRoads")}</span>
                <span
                  className={`tabular-nums inline-flex min-w-[20px] items-center justify-center rounded-pill px-1.5 py-0.5 text-[11px] font-medium leading-4 ${
                    activeRoadFilter === null
                      ? "bg-uber-black-elevated text-canvas"
                      : "bg-canvas text-ink"
                  }`}
                >
                  {format.number(allItems.length)}
                </span>
              </button>

              {roadOptions.map((option) => {
                const isActive = activeRoadFilter === option.roadId;
                return (
                  <button
                    key={option.roadId}
                    type="button"
                    aria-pressed={isActive}
                    data-road-filter-option={option.roadId}
                    onClick={() => onSelectRoad(option.roadId)}
                    className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-uber-black ${
                      isActive
                        ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                        : "bg-surface-soft text-ink hover:bg-surface-pressed"
                    }`}
                  >
                    <span className="tabular-nums">{option.roadId}</span>
                    <span
                      className={`tabular-nums inline-flex min-w-[20px] items-center justify-center rounded-pill px-1.5 py-0.5 text-[11px] font-medium leading-4 ${
                        isActive ? "bg-uber-black-elevated text-canvas" : "bg-canvas text-ink"
                      }`}
                    >
                      {format.number(option.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {renderPaginatedList(
            filteredItems,
            t(config.emptyKey),
            (item) => item.id,
            (item) => (
              <RoadEventCard
                item={item}
                categoryKind={config.kind}
                hideRoadId={corridorRoadId}
                isFocused={focusedItemId === item.id}
                onFocusItem={onFocusItem}
              />
            ),
          )}
        </div>
      );
      break;
    }
    case "alerts":
      content = renderPaginatedList(
        intelligence.alerts,
        t("alerts.empty"),
        (alert) => alert.id,
        (alert) => <AlertCard alert={alert} />,
      );
      break;
    case "holidays":
      content = renderPaginatedList(
        intelligence.holidayAdvisories,
        t("holidays.empty"),
        (advisory, index) =>
          `${advisory.state}-${advisory.kind}-${advisory.name}-${advisory.startDate}-${advisory.endDate}-${index}`,
        (advisory) => <HolidayCard advisory={advisory} />,
      );
      break;
    case "weather":
      content = renderPaginatedList(
        intelligence.weatherAlongRoute,
        t("weather.empty"),
        (segment) => `${segment.waypointIndex}-${segment.etaIso}`,
        (segment) => (
          <WeatherSegmentCard
            segment={segment}
            isFocused={focusedItemId === String(segment.waypointIndex)}
            onFocusItem={onFocusItem}
          />
        ),
      );
      break;
  }

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      hidden={!isSelected}
      className="min-w-0"
    >
      {content}
    </div>
  );
});

interface TabSelectionState {
  readonly plan: RouteEventsTimelinePlan;
  readonly focusedItem: MapFocusTarget | null;
  readonly activeTab: TimelineCategory;
  readonly selectedRoad: string | null;
  readonly visibleCount: number;
}

export const RouteEventsTimeline = memo(function RouteEventsTimeline({
  plan,
  corridorRoadId,
  focusedItem,
  onFocusItem,
}: RouteEventsTimelineProps) {
  const { format, t } = useI18n();
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<TimelineCategory, HTMLButtonElement | null>>>({});
  const previousPlanRef = useRef<RouteEventsTimelinePlan>(plan);

  const { autobahn, intelligence } = plan;
  const counts = getCategoryCounts(autobahn, intelligence);
  const defaultTab = getDefaultTimelineTab(counts);

  const [selection, setSelection] = useState<TabSelectionState>(() => {
    const initialTab = getTimelineTabForFocus(focusedItem) ?? defaultTab;
    const focusMatch = findFocusedItemIndex(plan, initialTab, focusedItem, null);
    return {
      plan,
      focusedItem,
      activeTab: initialTab,
      selectedRoad: null,
      visibleCount: Math.max(INITIAL_VISIBLE_TIMELINE_ITEMS, focusMatch.index + 1),
    };
  });

  // Hydrate initial tab and road filter from URL query params post-mount to avoid SSR hydration mismatches.
  useEffect(() => {
    if (focusedItem !== null) {
      return;
    }
    const urlTab = readUrlParam("tab");
    const urlRoad = readUrlParam("road");
    const nextTab = isTimelineCategory(urlTab) ? urlTab : null;
    const nextRoad = urlRoad !== null && urlRoad.trim().length > 0 ? urlRoad.trim() : null;
    if (nextTab === null && nextRoad === null) {
      return;
    }

    setSelection((prev) => {
      const targetTab = nextTab ?? prev.activeTab;
      const resolvedRoad =
        nextRoad !== null &&
        isRoadEventCategory(targetTab) &&
        getRoadFilterOptions(ROAD_EVENT_TAB_CONFIG[targetTab].getItems(prev.plan.autobahn)).some(
          (option) => option.roadId === nextRoad,
        )
          ? nextRoad
          : prev.selectedRoad;
      if (targetTab === prev.activeTab && resolvedRoad === prev.selectedRoad) {
        return prev;
      }
      return {
        ...prev,
        activeTab: targetTab,
        selectedRoad: targetTab === prev.activeTab ? resolvedRoad : nextRoad,
        visibleCount: INITIAL_VISIBLE_TIMELINE_ITEMS,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Clear stale tab/road URL query params when a new plan replaces the current one.
  useEffect(() => {
    if (previousPlanRef.current !== plan) {
      previousPlanRef.current = plan;
      updateUrlParams({ tab: null, road: null });
    }
  }, [plan]);

  const hasPlanChanged = selection.plan !== plan;
  const hasFocusChanged = selection.focusedItem !== focusedItem;

  let activeTab = selection.activeTab;
  let selectedRoad = selection.selectedRoad;
  let visibleCount = selection.visibleCount;

  if (hasPlanChanged || hasFocusChanged) {
    activeTab =
      getTimelineTabForFocus(focusedItem) ?? (hasPlanChanged ? defaultTab : selection.activeTab);
    selectedRoad =
      hasPlanChanged || activeTab !== selection.activeTab ? null : selection.selectedRoad;
    visibleCount =
      hasPlanChanged || activeTab !== selection.activeTab
        ? INITIAL_VISIBLE_TIMELINE_ITEMS
        : selection.visibleCount;

    const focusMatch = findFocusedItemIndex(plan, activeTab, focusedItem, selectedRoad);
    if (focusMatch.needsRoadReset) {
      selectedRoad = null;
    }
    if (focusMatch.index >= visibleCount) {
      visibleCount = focusMatch.index + 1;
    }

    setSelection({
      plan,
      focusedItem,
      activeTab,
      selectedRoad,
      visibleCount,
    });
  }

  const setActiveTab = useCallback(
    (nextTab: TimelineCategory) => {
      updateUrlParams({ tab: nextTab === defaultTab ? null : nextTab, road: null });
      setSelection((prev) =>
        prev.activeTab === nextTab
          ? prev
          : {
              ...prev,
              activeTab: nextTab,
              selectedRoad: null,
              visibleCount: INITIAL_VISIBLE_TIMELINE_ITEMS,
            },
      );
    },
    [defaultTab],
  );

  const setSelectedRoad = useCallback((nextRoad: string | null) => {
    updateUrlParams({ road: nextRoad });
    setSelection((prev) =>
      prev.selectedRoad === nextRoad
        ? prev
        : {
            ...prev,
            selectedRoad: nextRoad,
            visibleCount: INITIAL_VISIBLE_TIMELINE_ITEMS,
          },
    );
  }, []);

  const showMoreItems = useCallback((totalItems: number) => {
    setSelection((prev) => ({
      ...prev,
      visibleCount: Math.min(totalItems, prev.visibleCount + TIMELINE_PAGE_INCREMENT),
    }));
  }, []);

  const showAllItems = useCallback((totalItems: number) => {
    setSelection((prev) => ({
      ...prev,
      visibleCount: totalItems,
    }));
  }, []);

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
              className={`inline-flex min-h-[44px] min-w-[44px] max-w-full cursor-pointer items-center gap-1.5 rounded-pill px-3.5 py-2 text-xs font-medium transition-colors ${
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
          <TimelinePanel
            key={category}
            category={category}
            panelId={panelId}
            tabId={tabId}
            isSelected={isSelected}
            visibleCount={isSelected ? visibleCount : INITIAL_VISIBLE_TIMELINE_ITEMS}
            selectedRoad={isSelected ? selectedRoad : null}
            corridorRoadId={corridorRoadId}
            focusedItemId={getFocusedIdForCategory(category, focusedItem)}
            autobahn={autobahn}
            intelligence={intelligence}
            onSelectRoad={setSelectedRoad}
            onShowMore={showMoreItems}
            onShowAll={showAllItems}
            onFocusItem={onFocusItem}
          />
        );
      })}
    </section>
  );
});
