import "server-only";
import {
  compareAutobahnIds,
  MAJOR_AUTOBAHN_IDS,
  normalizeAutobahnId,
  sortAutobahnIds,
  toAutobahnSlug,
} from "@/lib/domain";
import { assertServerRuntime } from "@/lib/env";
import { listAutobahnRoads } from "@/modules/autobahn-feed";
import { listStaticCorridorRoadIds } from "@/modules/route-engine";

assertServerRuntime("Autobahn road catalog");

export { compareAutobahnIds, MAJOR_AUTOBAHN_IDS, sortAutobahnIds, toAutobahnSlug };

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
      readonly catalog?: AutobahnRoadCatalogResult;
    };

const STATIC_AUTOBAHN_ROADS: readonly string[] = Object.freeze(
  sortAutobahnIds(listStaticCorridorRoadIds()),
);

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

export async function getAutobahnRoadCatalog(): Promise<AutobahnRoadCatalogResult> {
  assertServerRuntime("Autobahn road catalog");

  try {
    const liveRoads = await listAutobahnRoads();
    const sorted = sortAutobahnIds(liveRoads);
    if (sorted.length > 0) {
      return {
        roads: sorted,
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
    return { status: "not_found", catalog };
  }

  const canonicalSlug = normalizedRoadId.toLowerCase();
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
