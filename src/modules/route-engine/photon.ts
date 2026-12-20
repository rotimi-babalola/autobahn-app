import { z } from "zod";
import {
  classifyGermanCountry,
  GeoJsonCoordinateSchema,
  optionalTrimmedString,
  type GermanCountryMatch,
} from "./shared";

export const PhotonFeatureSchema = z.object({
  type: z.literal("Feature"),
  geometry: z.object({
    type: z.literal("Point"),
    coordinates: GeoJsonCoordinateSchema,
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

export type PhotonCountryMatch = GermanCountryMatch;

export function classifyPhotonCountry(feature: PhotonFeature): PhotonCountryMatch {
  return classifyGermanCountry(feature.properties.countrycode, feature.properties.country);
}
