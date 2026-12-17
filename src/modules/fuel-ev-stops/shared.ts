import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { RouteContext } from "@/modules/route-engine";

export function resolveRoutePolylinePoints(route: RouteContext): GeoPoint[] {
  if (route.mode !== "trip") {
    return [];
  }

  const geometryPoints = route.geometry.filter(isValidGeoPoint);
  if (geometryPoints.length >= 2) {
    return geometryPoints;
  }

  const waypointPoints = route.waypoints.map((waypoint) => waypoint.point).filter(isValidGeoPoint);
  if (waypointPoints.length >= 2) {
    return waypointPoints;
  }

  return geometryPoints.length > 0 ? geometryPoints : waypointPoints;
}
