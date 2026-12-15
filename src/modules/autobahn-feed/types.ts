import type { GeoPoint } from "@/lib/geo";

export type AutobahnEventKind =
  "roadwork" | "closure" | "warning" | "webcam" | "parking" | "ev_charging";

export interface AutobahnItem {
  id: string;
  roadId: string;
  kind: AutobahnEventKind;
  title: string;
  subtitle?: string;
  description: string[];
  point: GeoPoint;
  isBlocked: boolean;
  startTimestamp?: string;
  extent?: string;
  imageUrl?: string;
  streamUrl?: string;
  maxPowerKw?: number;
  distanceToRouteKm?: number;
}

export interface AutobahnFeedResult {
  roadsQueried: string[];
  roadworks: AutobahnItem[];
  closures: AutobahnItem[];
  warnings: AutobahnItem[];
  webcams: AutobahnItem[];
  parking: AutobahnItem[];
  evStations: AutobahnItem[];
  degradedSources: string[];
}

export interface GetAutobahnFeedOptions {
  corridorKm?: number;
}
