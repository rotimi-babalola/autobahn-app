import type { GeoPoint } from "@/lib/geo";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { PlanRequestState } from "./usePlanRequest";

export type MapFocusKind =
  "fuel_stop" | "ev_stop" | "closure" | "warning" | "roadwork" | "webcam" | "weather_segment";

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
  readonly onOpenWebcam: (webcam: AutobahnItem) => void;
}

export type AppShellResultsSlotProps = AppShellSlotProps;
export type AppShellMapSlotProps = AppShellSlotProps;

export interface AppShellWebcamSlotProps {
  readonly webcam: AutobahnItem | null;
  readonly onClose: () => void;
}
