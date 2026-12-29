import "server-only";
import { normalizeAutobahnId, sortAutobahnIds, toAutobahnSlug } from "@/lib/domain";
import { assertServerRuntime } from "@/lib/env";
import { isKnownStaticAutobahnId, STATIC_AUTOBAHN_ROADS } from "@/lib/static-autobahn-roads";
import { listAutobahnRoads } from "@/modules/autobahn-feed";

assertServerRuntime("Autobahn road catalog");

export interface AutobahnRoadCatalogResult {
  readonly roads: readonly string[];
  readonly isDegraded: boolean;
}

export type CorridorRoadResolution =
  | {
      readonly status: "valid";
      readonly roadId: string;
      readonly canonicalSlug: string;
      readonly catalog: AutobahnRoadCatalogResult;
    }
  | {
      readonly status: "redirect";
      readonly roadId: string;
      readonly canonicalSlug: string;
      readonly catalog: AutobahnRoadCatalogResult;
    }
  | {
      readonly status: "not_found";
    };

export function getStaticAutobahnRoads(): readonly string[] {
  return STATIC_AUTOBAHN_ROADS;
}

function decodeRouteParam(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export function resolveStaticCorridorRoadId(rawRoadParam: string): string | undefined {
  assertServerRuntime("Autobahn road catalog");

  const decoded = decodeRouteParam(rawRoadParam);
  if (decoded === undefined) {
    return undefined;
  }

  const normalizedRoadId = normalizeAutobahnId(decoded);
  if (normalizedRoadId === undefined || !isKnownStaticAutobahnId(normalizedRoadId)) {
    return undefined;
  }

  return normalizedRoadId;
}

export async function getAutobahnRoadCatalog(): Promise<AutobahnRoadCatalogResult> {
  assertServerRuntime("Autobahn road catalog");

  try {
    const liveRoads = await listAutobahnRoads();
    const sortedLive = sortAutobahnIds(liveRoads);
    if (sortedLive.length > 0) {
      return {
        roads: sortAutobahnIds([...STATIC_AUTOBAHN_ROADS, ...sortedLive]),
        isDegraded: false,
      };
    }
  } catch {
    // Fall through to the bundled static corridor catalog.
  }

  return {
    roads: STATIC_AUTOBAHN_ROADS,
    isDegraded: true,
  };
}

export async function resolveCorridorRoad(rawRoadParam: string): Promise<CorridorRoadResolution> {
  assertServerRuntime("Autobahn road catalog");

  const decoded = decodeRouteParam(rawRoadParam);
  if (decoded === undefined) {
    return { status: "not_found" };
  }

  const normalizedRoadId = normalizeAutobahnId(decoded);
  if (normalizedRoadId === undefined) {
    return { status: "not_found" };
  }

  const catalog = await getAutobahnRoadCatalog();
  if (!catalog.roads.includes(normalizedRoadId)) {
    return { status: "not_found" };
  }

  const canonicalSlug = toAutobahnSlug(normalizedRoadId);
  if (rawRoadParam !== canonicalSlug) {
    return {
      status: "redirect",
      roadId: normalizedRoadId,
      canonicalSlug,
      catalog,
    };
  }

  return {
    status: "valid",
    roadId: normalizedRoadId,
    canonicalSlug,
    catalog,
  };
}
