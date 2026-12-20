import { describe, expect, it } from "vitest";
import { buildAppleMapsDirectionsUrl, buildGoogleMapsDirectionsUrl } from "@/lib/navigation-links";

describe("navigation-links", () => {
  it("builds deterministic Google Maps and Apple Maps driving URLs for valid coordinates", () => {
    const point = { lat: 50.052, lon: 8.765 };

    expect(buildGoogleMapsDirectionsUrl(point)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=50.052,8.765",
    );
    expect(buildAppleMapsDirectionsUrl(point)).toBe(
      "https://maps.apple.com/?daddr=50.052,8.765&dirflg=d",
    );
  });

  it("supports boundary and negative WGS84 coordinates", () => {
    const southWest = { lat: -90, lon: -180 };
    const northEast = { lat: 90, lon: 180 };

    expect(buildGoogleMapsDirectionsUrl(southWest)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=-90,-180",
    );
    expect(buildAppleMapsDirectionsUrl(northEast)).toBe(
      "https://maps.apple.com/?daddr=90,180&dirflg=d",
    );
  });

  it.each([
    { label: "NaN latitude", point: { lat: Number.NaN, lon: 8.765 } },
    { label: "Infinity longitude", point: { lat: 50.052, lon: Number.POSITIVE_INFINITY } },
    { label: "latitude > 90", point: { lat: 90.001, lon: 8.765 } },
    { label: "latitude < -90", point: { lat: -90.001, lon: 8.765 } },
    { label: "longitude > 180", point: { lat: 50.052, lon: 180.001 } },
    { label: "longitude < -180", point: { lat: 50.052, lon: -180.001 } },
  ])("returns null for invalid GeoPoint ($label)", ({ point }) => {
    expect(buildGoogleMapsDirectionsUrl(point)).toBeNull();
    expect(buildAppleMapsDirectionsUrl(point)).toBeNull();
  });
});
