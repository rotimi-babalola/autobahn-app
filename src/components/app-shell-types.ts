import type { GeoPoint } from "@/lib/geo";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { PlanRequestState } from "./usePlanRequest";

export type MobileView = "list" | "map";

export interface TripDraftState {
  readonly originText: string;
  readonly originSuggestion: PlaceSuggestion | null;
  readonly destinationText: string;
  readonly destinationSuggestion: PlaceSuggestion | null;
}

export interface CorridorDraftState {
  readonly roadId: string;
}

export type MapFocusKind =
  "fuel_stop" | "ev_stop" | "closure" | "warning" | "roadwork" | "weather_segment";

export type MapFocusTarget = {
  [K in MapFocusKind]: {
    readonly kind: K;
    readonly id: string;
    readonly point: GeoPoint;
  };
}[MapFocusKind];

export interface AppShellSlotProps {
  readonly requestState: PlanRequestState;
  readonly focusedItem: MapFocusTarget | null;
  readonly onFocusItem: (target: MapFocusTarget | null) => void;
}
