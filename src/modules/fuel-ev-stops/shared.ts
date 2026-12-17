import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { RouteContext } from "@/modules/route-engine";

export function assertServerRuntime(): void {
  if (typeof window !== "undefined") {
    throw new Error("Server-only module fuel-ev-stops cannot be accessed in a browser runtime.");
  }
}

export function resolveRoutePolylinePoints(route: RouteContext): GeoPoint[] {
  if (route.mode !== "trip") {
    return [];
  }

  const geometryPoints = route.geometry.filter(isValidGeoPoint);
  if (geometryPoints.length > 0) {
    return geometryPoints;
  }

  return route.waypoints.map((waypoint) => waypoint.point).filter(isValidGeoPoint);
}
