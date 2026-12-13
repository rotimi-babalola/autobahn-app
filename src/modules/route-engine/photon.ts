import { z } from "zod";
import type { GeoPoint } from "./types";

const GERMAN_COUNTRY_NAMES = new Set(["de", "deu", "deutschland", "germany"]);

const optionalTrimmedString = z
  .string()
  .nullish()
  .transform((value) => {
    if (value === undefined || value === null) {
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

export type PhotonCountryMatch = "german" | "foreign" | "unknown";

export function classifyPhotonCountry(feature: PhotonFeature): PhotonCountryMatch {
  const { countrycode, country } = feature.properties;
  if (countrycode !== undefined) {
    return countrycode.toUpperCase() === "DE" ? "german" : "foreign";
  }
  if (country !== undefined) {
    return GERMAN_COUNTRY_NAMES.has(country.toLowerCase()) ? "german" : "foreign";
  }
  return "unknown";
}

export function photonCoordinatesToGeoPoint(coordinates: readonly [number, number]): GeoPoint {
  return {
    lat: coordinates[1],
    lon: coordinates[0],
  };
}
