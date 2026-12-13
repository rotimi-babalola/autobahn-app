import { z } from "zod";
import type { GeoPoint } from "./types";

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  });

const PhotonCoordinatesSchema = z.tuple([
  z.number().finite().min(-180).max(180),
  z.number().finite().min(-90).max(90),
]);

export const PhotonFeatureSchema = z.object({
  type: z.literal("Feature"),
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: PhotonCoordinatesSchema,
  }),
  properties: z.object({
    type: optionalTrimmedString,
    name: optionalTrimmedString,
    street: optionalTrimmedString,
    housenumber: optionalTrimmedString,
    postcode: optionalTrimmedString,
    city: optionalTrimmedString,
    locality: optionalTrimmedString,
    district: optionalTrimmedString,
    county: optionalTrimmedString,
    state: optionalTrimmedString,
    country: optionalTrimmedString,
    countrycode: optionalTrimmedString,
  }),
});

export const PhotonFeatureCollectionSchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(PhotonFeatureSchema),
});

export type PhotonFeature = z.infer<typeof PhotonFeatureSchema>;
export type PhotonFeatureCollection = z.infer<typeof PhotonFeatureCollectionSchema>;

export function isGermanPhotonFeature(feature: PhotonFeature): boolean {
  const code = feature.properties.countrycode;
  if (code === undefined) {
    return true;
  }
  return code.toUpperCase() === "DE";
}

export function photonCoordinatesToGeoPoint(coordinates: readonly [number, number]): GeoPoint {
  return {
    lat: coordinates[1],
    lon: coordinates[0],
  };
}
