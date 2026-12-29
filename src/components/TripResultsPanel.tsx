"use client";

import { memo } from "react";
import { useI18n } from "@/i18n/provider";
import type { TripPlanResponse } from "@/types/trip-plan";
import type { MapFocusTarget } from "./app-shell-types";
import { RouteEventsTimeline } from "./RouteEventsTimeline";
import { StopCardList } from "./StopCardList";
import { TripSummaryBanner } from "./TripSummaryBanner";

export interface TripResultsPanelProps {
  readonly plan: TripPlanResponse;
  readonly focusedItem: MapFocusTarget | null;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}

export const TripResultsPanel = memo(function TripResultsPanel({
  plan,
  focusedItem,
  onFocusItem,
}: TripResultsPanelProps) {
  const { t } = useI18n();
  const corridorRoadId =
    plan.route.mode === "corridor" && plan.route.autobahnIds.length === 1
      ? plan.route.autobahnIds[0]?.trim() || undefined
      : undefined;

  return (
    <section aria-label={t("app.resultsRegionLabel")} className="flex min-w-0 flex-col gap-4">
      <TripSummaryBanner plan={plan} />
      <StopCardList
        stops={plan.stops}
        routeMode={plan.route.mode}
        corridorRoadId={corridorRoadId}
        focusedItem={focusedItem}
        onFocusItem={onFocusItem}
      />
      <RouteEventsTimeline
        plan={plan}
        corridorRoadId={corridorRoadId}
        focusedItem={focusedItem}
        onFocusItem={onFocusItem}
      />
    </section>
  );
});
