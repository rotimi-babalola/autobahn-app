import "server-only";
import { mapWithConcurrency } from "@/lib/async";
import { getServerEnv } from "@/lib/env";
import { preparePolyline, roundToOneDecimal } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import { selectFuelSearchAnchors, type FuelSearchAnchor } from "./anchors";
import { parseTankerkoenigListResponse, type NormalizedTankerkoenigStation } from "./schemas";
import { assertServerRuntime, resolveRoutePolylinePoints } from "./shared";
import type { CombustionFuelType, FuelEvStopsResult, FuelStop } from "./types";

assertServerRuntime();

const TANKERKOENIG_LIST_URL = "https://creativecommons.tankerkoenig.de/json/list.php";
export const TANKERKOENIG_DEMO_API_KEY = "00000000-0000-0000-0000-000000000002";
const TANKERKOENIG_RADIUS_KM = 8;
const TANKERKOENIG_CACHE_TTL_SECONDS = 300;
const TANKERKOENIG_MAX_CONCURRENCY = 4;

interface TankerkoenigCredentials {
  readonly apiKey: string;
  readonly isDemoPrices: boolean;
}

type AnchorQueryOutcome =
  | {
      readonly status: "fulfilled";
      readonly anchorIndex: number;
      readonly stations: readonly NormalizedTankerkoenigStation[];
    }
  | {
      readonly status: "rejected";
      readonly anchorIndex: number;
    };

function resolveTankerkoenigCredentials(): TankerkoenigCredentials {
  const configuredKey = getServerEnv().TANKERKOENIG_API_KEY;
  if (configuredKey === undefined || configuredKey === TANKERKOENIG_DEMO_API_KEY) {
    return {
      apiKey: TANKERKOENIG_DEMO_API_KEY,
      isDemoPrices: true,
    };
  }

  return {
    apiKey: configuredKey,
    isDemoPrices: false,
  };
}

function buildTankerkoenigListUrl(
  anchor: FuelSearchAnchor,
  fuelType: CombustionFuelType,
  apiKey: string,
): string {
  const url = new URL(TANKERKOENIG_LIST_URL);
  url.searchParams.set("lat", anchor.point.lat.toFixed(4));
  url.searchParams.set("lng", anchor.point.lon.toFixed(4));
  url.searchParams.set("rad", String(TANKERKOENIG_RADIUS_KM));
  url.searchParams.set("type", fuelType);
  url.searchParams.set("sort", "price");
  url.searchParams.set("apikey", apiKey);
  return url.toString();
}

export async function findCombustionFuelStops(
  route: RouteContext,
  fuelType: CombustionFuelType,
): Promise<FuelEvStopsResult> {
  assertServerRuntime();
  const { apiKey, isDemoPrices } = resolveTankerkoenigCredentials();
  const anchors = selectFuelSearchAnchors(route);

  if (anchors.length === 0) {
    return {
      vehicleType: fuelType,
      isDemoPrices,
      fuelStops: [],
      evStops: [],
      degradedSources: [],
    };
  }

  const keyTier = isDemoPrices ? "demo" : "live";
  const settled = await mapWithConcurrency(
    anchors,
    TANKERKOENIG_MAX_CONCURRENCY,
    async (anchor, anchorIndex): Promise<AnchorQueryOutcome> => {
      const url = buildTankerkoenigListUrl(anchor, fuelType, apiKey);
      const cacheKey = `tankerkoenig:list:${keyTier}:${fuelType}:${anchor.roundedLat}:${anchor.roundedLon}`;

      try {
        const stations = await fetchJsonWithCache(url, {
          ttlSeconds: TANKERKOENIG_CACHE_TTL_SECONDS,
          timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
          cacheKey,
          parse: (raw) => parseTankerkoenigListResponse(raw, fuelType),
        });
        return { status: "fulfilled", anchorIndex, stations };
      } catch {
        return { status: "rejected", anchorIndex };
      }
    },
  );

  const polylinePoints = resolveRoutePolylinePoints(route);
  const preparedRoute = preparePolyline(polylinePoints);
  const fuelStops: FuelStop[] = [];
  let hadFailure = false;

  for (const outcome of settled) {
    if (outcome.status === "rejected") {
      hadFailure = true;
      continue;
    }

    for (const station of outcome.stations) {
      const projection = preparedRoute.project(station.point);
      if (
        !Number.isFinite(projection.distanceFromRouteKm) ||
        !Number.isFinite(projection.routeProgressKm)
      ) {
        continue;
      }

      fuelStops.push({
        ...station,
        distanceFromRouteKm: roundToOneDecimal(projection.distanceFromRouteKm),
        routeProgressKm: roundToOneDecimal(projection.routeProgressKm),
      });
    }
  }

  return {
    vehicleType: fuelType,
    isDemoPrices,
    fuelStops,
    evStops: [],
    degradedSources: hadFailure ? ["tankerkoenig"] : [],
  };
}
