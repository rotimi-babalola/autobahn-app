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

export const AUTOBAHN_FEED_BUCKET_KEYS = [
  "roadworks",
  "closures",
  "warnings",
  "parking",
  "evStations",
] as const;

export type AutobahnFeedBucketKey = (typeof AUTOBAHN_FEED_BUCKET_KEYS)[number];

export interface AutobahnFeedResult {
  roadsQueried: string[];
  roadworks: AutobahnItem[];
  closures: AutobahnItem[];
  warnings: AutobahnItem[];
  parking: AutobahnItem[];
  evStations: AutobahnItem[];
  degradedSources: string[];
}

export function createEmptyAutobahnFeed(
  overrides: Partial<AutobahnFeedResult> = {},
): AutobahnFeedResult {
  return {
    roadsQueried: [],
    roadworks: [],
    closures: [],
    warnings: [],
    parking: [],
    evStations: [],
    degradedSources: [],
    ...overrides,
  };
}

export interface GetAutobahnFeedOptions {
  corridorKm?: number;
  allowRoadWideFallback?: boolean;
}
