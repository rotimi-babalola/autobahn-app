import { isValidGeoPoint, type GeoPoint } from "./geo";

export function buildGoogleMapsDirectionsUrl(point: GeoPoint): string | null {
  if (!isValidGeoPoint(point)) {
    return null;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lon}`;
}

export function buildAppleMapsDirectionsUrl(point: GeoPoint): string | null {
  if (!isValidGeoPoint(point)) {
    return null;
  }
  return `https://maps.apple.com/?daddr=${point.lat},${point.lon}&dirflg=d`;
}
