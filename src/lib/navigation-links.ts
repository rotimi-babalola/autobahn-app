import type { GeoPoint } from "./geo";

export function buildGoogleMapsDirectionsUrl(point: GeoPoint): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lon}`;
}

export function buildAppleMapsDirectionsUrl(point: GeoPoint): string {
  return `https://maps.apple.com/?daddr=${point.lat},${point.lon}&dirflg=d`;
}
