import { normalizeAutobahnId } from "@/lib/domain";
import { parseDepartureIso } from "./shared";
import { RouteEngineError, type RouteContext } from "./types";

export async function buildCorridorRoute(
  roadId: string,
  departureIso: string,
): Promise<RouteContext> {
  const normalizedRoadId = normalizeAutobahnId(roadId);
  if (normalizedRoadId === undefined) {
    throw new RouteEngineError("ROUTE_NOT_FOUND", `Invalid Autobahn road identifier: "${roadId}".`);
  }

  const { isoUtc } = parseDepartureIso(departureIso);

  return {
    mode: "corridor",
    departureIso: isoUtc,
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: [normalizedRoadId],
    waypoints: [],
    statesCrossed: [],
  };
}
