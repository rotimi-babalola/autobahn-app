import type { GeoPoint } from "@/lib/geo";

export type AutobahnEventKind = "roadwork" | "closure" | "warning" | "parking" | "ev_charging";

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
  maxPowerKw?: number;
  distanceToRouteKm?: number;
}

export interface AutobahnFeedResult {
  roadsQueried: string[];
  roadworks: AutobahnItem[];
  closures: AutobahnItem[];
  warnings: AutobahnItem[];
  parking: AutobahnItem[];
  evStations: AutobahnItem[];
  degradedSources: string[];
}

export interface GetAutobahnFeedOptions {
  corridorKm?: number;
}
