import { roundToOneDecimal, type PreparedPolyline } from "@/lib/geo";
import type { FuelSearchAnchor } from "./anchors";
import type { NormalizedTankerkoenigStation } from "./schemas";
import type { FuelStop } from "./types";

const PREFERRED_OFF_ROUTE_KM = 5;
const MAX_PICKS_PER_SEGMENT = 4;

interface ProjectedFuelCandidate {
  readonly station: NormalizedTankerkoenigStation;
  readonly exactDistanceFromRouteKm: number;
  readonly exactRouteProgressKm: number;
}

export interface RankedFuelStops {
  readonly routeAveragePriceEur?: number;
  readonly fuelStops: FuelStop[];
}

function isBetterDuplicate(
  candidate: ProjectedFuelCandidate,
  existing: ProjectedFuelCandidate,
): boolean {
  if (candidate.exactDistanceFromRouteKm !== existing.exactDistanceFromRouteKm) {
    return candidate.exactDistanceFromRouteKm < existing.exactDistanceFromRouteKm;
  }
  if (candidate.exactRouteProgressKm !== existing.exactRouteProgressKm) {
    return candidate.exactRouteProgressKm < existing.exactRouteProgressKm;
  }
  return candidate.station.priceEur < existing.station.priceEur;
}

function findClosestSegmentIndex(
  routeProgressKm: number,
  anchors: readonly FuelSearchAnchor[],
): number {
  let bestIndex = 0;
  let bestDelta = Number.POSITIVE_INFINITY;

  for (let i = 0; i < anchors.length; i += 1) {
    const delta = Math.abs(routeProgressKm - anchors[i].anchorProgressKm);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestIndex = i;
    }
  }

  return bestIndex;
}

function compareSegmentCandidates(a: ProjectedFuelCandidate, b: ProjectedFuelCandidate): number {
  const withinPreferredA = a.exactDistanceFromRouteKm <= PREFERRED_OFF_ROUTE_KM ? 0 : 1;
  const withinPreferredB = b.exactDistanceFromRouteKm <= PREFERRED_OFF_ROUTE_KM ? 0 : 1;
  if (withinPreferredA !== withinPreferredB) {
    return withinPreferredA - withinPreferredB;
  }
  if (a.station.priceEur !== b.station.priceEur) {
    return a.station.priceEur - b.station.priceEur;
  }
  if (a.exactDistanceFromRouteKm !== b.exactDistanceFromRouteKm) {
    return a.exactDistanceFromRouteKm - b.exactDistanceFromRouteKm;
  }
  if (a.exactRouteProgressKm !== b.exactRouteProgressKm) {
    return a.exactRouteProgressKm - b.exactRouteProgressKm;
  }
  return a.station.id < b.station.id ? -1 : a.station.id > b.station.id ? 1 : 0;
}

function roundToThreeDecimals(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

export function rankRouteFuelStops(
  stationBatches: ReadonlyArray<readonly NormalizedTankerkoenigStation[]>,
  preparedRoute: PreparedPolyline,
  anchors: readonly FuelSearchAnchor[],
): RankedFuelStops {
  const uniqueById = new Map<string, ProjectedFuelCandidate>();

  for (const stations of stationBatches) {
    for (const station of stations) {
      const projection = preparedRoute.project(station.point);
      if (
        !Number.isFinite(projection.distanceFromRouteKm) ||
        !Number.isFinite(projection.routeProgressKm)
      ) {
        continue;
      }

      const candidate: ProjectedFuelCandidate = {
        station,
        exactDistanceFromRouteKm: projection.distanceFromRouteKm,
        exactRouteProgressKm: projection.routeProgressKm,
      };
      const existing = uniqueById.get(station.id);
      if (existing === undefined || isBetterDuplicate(candidate, existing)) {
        uniqueById.set(station.id, candidate);
      }
    }
  }

  const uniqueCandidates = Array.from(uniqueById.values());
  if (uniqueCandidates.length === 0) {
    return { fuelStops: [] };
  }

  let totalPriceEur = 0;
  for (const candidate of uniqueCandidates) {
    totalPriceEur += candidate.station.priceEur;
  }
  const rawAveragePriceEur = totalPriceEur / uniqueCandidates.length;
  const routeAveragePriceEur = roundToThreeDecimals(rawAveragePriceEur);

  const segmentCount = Math.max(1, anchors.length);
  const segmentBuckets: ProjectedFuelCandidate[][] = Array.from({ length: segmentCount }, () => []);

  for (const candidate of uniqueCandidates) {
    const segmentIndex =
      anchors.length > 0 ? findClosestSegmentIndex(candidate.exactRouteProgressKm, anchors) : 0;
    segmentBuckets[segmentIndex].push(candidate);
  }

  const fuelStops: FuelStop[] = [];
  for (const bucket of segmentBuckets) {
    bucket.sort(compareSegmentCandidates);
    const picks = bucket.slice(0, MAX_PICKS_PER_SEGMENT);

    for (const candidate of picks) {
      fuelStops.push({
        ...candidate.station,
        distanceFromRouteKm: roundToOneDecimal(candidate.exactDistanceFromRouteKm),
        routeProgressKm: roundToOneDecimal(candidate.exactRouteProgressKm),
        savingsVsRouteAvgCents: roundToOneDecimal(
          (rawAveragePriceEur - candidate.station.priceEur) * 100,
        ),
      });
    }
  }

  return {
    routeAveragePriceEur,
    fuelStops,
  };
}
