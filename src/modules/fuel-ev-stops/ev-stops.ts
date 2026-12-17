import { isValidGeoPoint, preparePolyline, roundToOneDecimal } from "@/lib/geo";
import type { AutobahnFeedResult, AutobahnItem } from "@/modules/autobahn-feed";
import type { RouteContext } from "@/modules/route-engine";
import { resolveRoutePolylinePoints } from "./shared";
import type { EvStop } from "./types";

interface ProjectedEvCandidate {
  readonly item: AutobahnItem;
  readonly id: string;
  readonly maxPowerKw?: number;
  readonly exactDistanceFromRouteKm: number;
  readonly exactRouteProgressKm: number;
}

function normalizePositivePowerKw(raw: number | undefined): number | undefined {
  return raw !== undefined && Number.isFinite(raw) && raw > 0 ? raw : undefined;
}

function normalizeOptionalSubtitle(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function toEvStop(candidate: ProjectedEvCandidate): EvStop {
  const { item, id, maxPowerKw, exactDistanceFromRouteKm, exactRouteProgressKm } = candidate;
  const stop: EvStop = {
    id,
    roadId: item.roadId,
    title: item.title,
    description: [...item.description],
    point: { lat: item.point.lat, lon: item.point.lon },
    distanceFromRouteKm: roundToOneDecimal(exactDistanceFromRouteKm),
    routeProgressKm: roundToOneDecimal(exactRouteProgressKm),
  };

  const subtitle = normalizeOptionalSubtitle(item.subtitle);
  if (subtitle !== undefined) {
    stop.subtitle = subtitle;
  }

  if (maxPowerKw !== undefined) {
    stop.maxPowerKw = maxPowerKw;
  }

  return stop;
}

export function deriveEvStops(route: RouteContext, autobahnFeed: AutobahnFeedResult): EvStop[] {
  const polylinePoints = resolveRoutePolylinePoints(route);
  const preparedRoute = polylinePoints.length > 0 ? preparePolyline(polylinePoints) : undefined;
  const bestById = new Map<string, ProjectedEvCandidate>();

  for (const item of autobahnFeed.evStations) {
    if (item.isBlocked === true) {
      continue;
    }

    const id = item.id.trim();
    if (id.length === 0 || !isValidGeoPoint(item.point)) {
      continue;
    }

    let exactDistanceFromRouteKm = 0;
    let exactRouteProgressKm = 0;

    if (preparedRoute !== undefined) {
      const projection = preparedRoute.project(item.point);
      if (
        !Number.isFinite(projection.distanceFromRouteKm) ||
        !Number.isFinite(projection.routeProgressKm)
      ) {
        continue;
      }
      exactDistanceFromRouteKm = projection.distanceFromRouteKm;
      exactRouteProgressKm = projection.routeProgressKm;
    }

    const existing = bestById.get(id);
    if (
      existing === undefined ||
      (preparedRoute !== undefined && exactDistanceFromRouteKm < existing.exactDistanceFromRouteKm)
    ) {
      bestById.set(id, {
        item,
        id,
        maxPowerKw: normalizePositivePowerKw(item.maxPowerKw),
        exactDistanceFromRouteKm,
        exactRouteProgressKm,
      });
    }
  }

  const retained = Array.from(bestById.values());
  retained.sort((a, b) => {
    if (a.exactRouteProgressKm !== b.exactRouteProgressKm) {
      return a.exactRouteProgressKm - b.exactRouteProgressKm;
    }
    const powerA = a.maxPowerKw ?? -1;
    const powerB = b.maxPowerKw ?? -1;
    if (powerA !== powerB) {
      return powerB - powerA;
    }
    if (a.exactDistanceFromRouteKm !== b.exactDistanceFromRouteKm) {
      return a.exactDistanceFromRouteKm - b.exactDistanceFromRouteKm;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return retained.map(toEvStop);
}
