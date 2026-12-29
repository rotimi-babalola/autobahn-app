import "server-only";
import { ZodError } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { normalizeUniqueRoadIds, type AutobahnServiceKey } from "@/lib/domain";
import { preparePolyline, roundToOneDecimal, type PreparedPolyline } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache, UpstreamParseError } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import { parseAutobahnRoadsResponse, parseAutobahnServiceResponse } from "./schemas";
import {
  AUTOBAHN_FEED_BUCKET_KEYS,
  createEmptyAutobahnFeed,
  type AutobahnEventKind,
  type AutobahnFeedBucketKey,
  type AutobahnFeedResult,
  type AutobahnItem,
  type GetAutobahnFeedOptions,
} from "./types";

const AUTOBAHN_API_BASE_URL = "https://verkehr.autobahn.de/o/autobahn";
const ROADS_CACHE_TTL_SECONDS = 86_400;
const ROADS_CACHE_KEY = "autobahn:roads";
const VOLATILE_SERVICE_TTL_SECONDS = 120;
const STATIC_SERVICE_TTL_SECONDS = 300;
const MAX_CONCURRENT_REQUESTS = 6;
const DEFAULT_CORRIDOR_KM = 3;

interface ServiceDefinition {
  readonly service: AutobahnServiceKey;
  readonly kind: AutobahnEventKind;
  readonly bucket: AutobahnFeedBucketKey;
  readonly ttlSeconds: number;
}

const AUTOBAHN_SERVICES: readonly ServiceDefinition[] = [
  {
    service: "roadworks",
    kind: "roadwork",
    bucket: "roadworks",
    ttlSeconds: STATIC_SERVICE_TTL_SECONDS,
  },
  {
    service: "closure",
    kind: "closure",
    bucket: "closures",
    ttlSeconds: VOLATILE_SERVICE_TTL_SECONDS,
  },
  {
    service: "warning",
    kind: "warning",
    bucket: "warnings",
    ttlSeconds: VOLATILE_SERVICE_TTL_SECONDS,
  },
  {
    service: "parking_lorry",
    kind: "parking",
    bucket: "parking",
    ttlSeconds: STATIC_SERVICE_TTL_SECONDS,
  },
  {
    service: "electric_charging_station",
    kind: "ev_charging",
    bucket: "evStations",
    ttlSeconds: STATIC_SERVICE_TTL_SECONDS,
  },
];

interface ServiceTask {
  readonly roadId: string;
  readonly definition: ServiceDefinition;
}

type SettledServiceResult =
  | {
      readonly status: "fulfilled";
      readonly bucket: AutobahnFeedBucketKey;
      readonly items: AutobahnItem[];
    }
  | {
      readonly status: "rejected";
      readonly degradedKey: string;
    };

interface ProjectedItem {
  readonly item: AutobahnItem;
  readonly distanceFromRouteKm: number;
  readonly routeProgressKm: number;
}

function validateCorridorKm(corridorKm: number | undefined): number {
  const resolved = corridorKm ?? DEFAULT_CORRIDOR_KM;
  if (!Number.isFinite(resolved) || resolved < 0) {
    throw new RangeError(`corridorKm must be a non-negative finite number, received ${resolved}`);
  }
  return resolved;
}

function deduplicateCorridorItems(items: readonly AutobahnItem[]): AutobahnItem[] {
  const seen = new Set<string>();
  const unique: AutobahnItem[] = [];

  for (const item of items) {
    if (seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    unique.push(item);
  }

  return unique;
}

function filterAndSortTripItems(
  items: readonly AutobahnItem[],
  preparedRoute: PreparedPolyline,
  corridorKm: number,
): AutobahnItem[] {
  const bestById = new Map<string, ProjectedItem>();

  for (const item of items) {
    const { distanceFromRouteKm, routeProgressKm } = preparedRoute.project(item.point);
    if (!Number.isFinite(distanceFromRouteKm) || distanceFromRouteKm > corridorKm) {
      continue;
    }

    const existing = bestById.get(item.id);
    if (existing === undefined || distanceFromRouteKm < existing.distanceFromRouteKm) {
      bestById.set(item.id, { item, distanceFromRouteKm, routeProgressKm });
    }
  }

  const retained = Array.from(bestById.values());
  retained.sort((a, b) => {
    if (a.routeProgressKm !== b.routeProgressKm) {
      return a.routeProgressKm - b.routeProgressKm;
    }
    if (a.distanceFromRouteKm !== b.distanceFromRouteKm) {
      return a.distanceFromRouteKm - b.distanceFromRouteKm;
    }
    if (a.item.id < b.item.id) {
      return -1;
    }
    if (a.item.id > b.item.id) {
      return 1;
    }
    return 0;
  });

  return retained.map(({ item, distanceFromRouteKm }) => ({
    ...item,
    distanceToRouteKm: roundToOneDecimal(distanceFromRouteKm),
  }));
}

function finalizeFeedBuckets(
  feed: AutobahnFeedResult,
  route: RouteContext,
  corridorKm: number,
  useRoadWideFallback: boolean,
): AutobahnFeedResult {
  const transform =
    route.mode === "trip" && !useRoadWideFallback
      ? (() => {
          const preparedRoute = preparePolyline(route.geometry);
          return (items: readonly AutobahnItem[]) =>
            filterAndSortTripItems(items, preparedRoute, corridorKm);
        })()
      : deduplicateCorridorItems;

  for (const key of AUTOBAHN_FEED_BUCKET_KEYS) {
    feed[key] = transform(feed[key]);
  }

  return feed;
}

export async function listAutobahnRoads(): Promise<string[]> {
  const url = `${AUTOBAHN_API_BASE_URL}/`;
  return fetchJsonWithCache(url, {
    ttlSeconds: ROADS_CACHE_TTL_SECONDS,
    timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
    cacheKey: ROADS_CACHE_KEY,
    parse: (raw) => {
      try {
        return parseAutobahnRoadsResponse(raw);
      } catch (error: unknown) {
        if (error instanceof ZodError) {
          throw new UpstreamParseError(url, error);
        }
        throw error;
      }
    },
  });
}

export async function getAutobahnFeed(
  route: RouteContext,
  options?: GetAutobahnFeedOptions,
): Promise<AutobahnFeedResult> {
  const corridorKm = validateCorridorKm(options?.corridorKm);
  const roadsQueried = normalizeUniqueRoadIds(route.autobahnIds);
  const useRoadWideFallback =
    route.mode === "trip" && route.geometry.length === 0 && options?.allowRoadWideFallback === true;

  if (
    roadsQueried.length === 0 ||
    (route.mode === "trip" && route.geometry.length === 0 && !useRoadWideFallback)
  ) {
    return createEmptyAutobahnFeed();
  }

  const tasks: ServiceTask[] = [];
  for (const roadId of roadsQueried) {
    for (const definition of AUTOBAHN_SERVICES) {
      tasks.push({ roadId, definition });
    }
  }

  const settled = await mapWithConcurrency(
    tasks,
    MAX_CONCURRENT_REQUESTS,
    async (task): Promise<SettledServiceResult> => {
      const { roadId, definition } = task;
      const url = `${AUTOBAHN_API_BASE_URL}/${encodeURIComponent(roadId)}/services/${definition.service}`;
      const cacheKey = `autobahn:service:${roadId}:${definition.service}`;

      try {
        const items = await fetchJsonWithCache(url, {
          ttlSeconds: definition.ttlSeconds,
          timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
          cacheKey,
          parse: (raw) =>
            parseAutobahnServiceResponse(raw, definition.service, roadId, definition.kind),
        });
        return { status: "fulfilled", bucket: definition.bucket, items };
      } catch {
        return { status: "rejected", degradedKey: `${roadId}:${definition.service}` };
      }
    },
  );

  const feed = createEmptyAutobahnFeed({ roadsQueried });
  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      feed[outcome.bucket].push(...outcome.items);
    } else {
      feed.degradedSources.push(outcome.degradedKey);
    }
  }

  return finalizeFeedBuckets(feed, route, corridorKm, useRoadWideFallback);
}
