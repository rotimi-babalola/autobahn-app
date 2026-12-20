import { z } from "zod";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { resolveBundeslandCode, resolveCityStateCode } from "./bundesland";
import { PhotonFeatureCollectionSchema, type PhotonFeature } from "./photon";
import {
  CoercedLatitudeSchema,
  CoercedLongitudeSchema,
  GEOCODE_USER_AGENT,
  geoJsonCoordinateToGeoPoint,
  LatitudeSchema,
  LongitudeSchema,
  optionalTrimmedString,
} from "./shared";
import type { GeocodeLanguage, GeoPoint } from "./types";

const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";
const OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

const GERMANY_BBOX = "5.86,47.27,15.04,55.06";
export const MAX_SEARCH_RESULTS = 6;
const GEOCODE_CACHE_TTL_SECONDS = 600;

export const PHOTON_MAX_TIMEOUT_MS = 3500;
export const OPEN_METEO_MAX_TIMEOUT_MS = 2500;
export const NOMINATIM_MAX_TIMEOUT_MS = DEFAULT_HTTP_TIMEOUT_MS;

const SETTLEMENT_TYPES = new Set(["city", "town", "village", "municipality"]);
const CITY_STATE_FALLBACK_TYPES = new Set([...SETTLEMENT_TYPES, "state"]);
const INCOMPLETE_POSTCODE_REGEX = /^\d{1,4}$/;
const MIN_NOMINATIM_QUERY_LENGTH = 3;

export interface NormalizedPlaceCandidate {
  readonly point: GeoPoint;
  readonly countryCode?: string;
  readonly country?: string;
  readonly name?: string;
  readonly street?: string;
  readonly housenumber?: string;
  readonly postcode?: string;
  readonly city?: string;
  readonly stateName?: string;
  readonly stateCode?: string;
  readonly fallbackLabel?: string;
}

export interface GeocodeProvider {
  readonly id: "photon" | "open-meteo" | "nominatim";
  readonly authoritativeEmpty: boolean;
  readonly maxTimeoutMs: number;
  readonly supportsQuery?: (trimmedQuery: string) => boolean;
  fetchCandidates(
    trimmedQuery: string,
    lang: GeocodeLanguage,
    timeoutMs: number,
  ): Promise<NormalizedPlaceCandidate[]>;
}

const OpenMeteoResultSchema = z.object({
  name: optionalTrimmedString,
  latitude: LatitudeSchema,
  longitude: LongitudeSchema,
  country_code: optionalTrimmedString,
  country: optionalTrimmedString,
  feature_code: optionalTrimmedString,
  admin1: optionalTrimmedString,
  admin4: optionalTrimmedString,
});

const OpenMeteoSearchResponseSchema = z
  .object({
    results: z.array(OpenMeteoResultSchema).nullish(),
    generationtime_ms: z.number().finite().optional(),
    error: z.boolean().optional(),
  })
  .refine(
    (payload) =>
      payload.error !== true &&
      (Array.isArray(payload.results) || payload.generationtime_ms !== undefined),
    { message: "Unexpected Open-Meteo geocoding payload." },
  );

const NominatimAddressSchema = z
  .object({
    road: optionalTrimmedString,
    house_number: optionalTrimmedString,
    postcode: optionalTrimmedString,
    city: optionalTrimmedString,
    town: optionalTrimmedString,
    village: optionalTrimmedString,
    municipality: optionalTrimmedString,
    state: optionalTrimmedString,
    "ISO3166-2-lvl4": optionalTrimmedString,
    country: optionalTrimmedString,
    country_code: optionalTrimmedString,
  })
  .nullish();

const NominatimResultSchema = z.object({
  lat: CoercedLatitudeSchema,
  lon: CoercedLongitudeSchema,
  name: optionalTrimmedString,
  display_name: optionalTrimmedString,
  address: NominatimAddressSchema,
});

const NominatimSearchResponseSchema = z.array(NominatimResultSchema);

function resolveCityStateFallback(
  name: string | undefined,
  stateCode: string | undefined,
  stateName: string | undefined,
): string | undefined {
  if (name === undefined) {
    return undefined;
  }
  const cityState = resolveCityStateCode(name);
  if (cityState === undefined) {
    return undefined;
  }
  const explicitState = resolveBundeslandCode(stateCode) ?? resolveBundeslandCode(stateName);
  return explicitState === undefined || explicitState === cityState ? name : undefined;
}

function derivePhotonCity(properties: PhotonFeature["properties"]): string | undefined {
  if (properties.city) {
    return properties.city;
  }
  if (properties.locality) {
    return properties.locality;
  }
  if (!properties.name) {
    return undefined;
  }

  const type = properties.type?.toLowerCase();
  if (type && SETTLEMENT_TYPES.has(type)) {
    return properties.name;
  }

  if (type === undefined || CITY_STATE_FALLBACK_TYPES.has(type)) {
    return resolveCityStateFallback(properties.name, undefined, properties.state);
  }

  return undefined;
}

function deriveOpenMeteoCity(item: z.infer<typeof OpenMeteoResultSchema>): string | undefined {
  if (item.admin4) {
    return item.admin4;
  }
  if (!item.name) {
    return undefined;
  }
  if (item.feature_code !== undefined) {
    if (item.feature_code.toUpperCase().startsWith("PPL")) {
      return item.name;
    }
    return resolveCityStateFallback(item.name, undefined, item.admin1);
  }
  if (
    resolveBundeslandCode(item.name) !== undefined &&
    resolveCityStateCode(item.name) === undefined
  ) {
    return undefined;
  }
  if (resolveCityStateCode(item.name) !== undefined) {
    return resolveCityStateFallback(item.name, undefined, item.admin1);
  }
  return item.name;
}

function supportsNominatimQuery(trimmedQuery: string): boolean {
  if (trimmedQuery.length < MIN_NOMINATIM_QUERY_LENGTH) {
    return false;
  }
  return !INCOMPLETE_POSTCODE_REGEX.test(trimmedQuery);
}

export const photonGeocodeProvider: GeocodeProvider = {
  id: "photon",
  authoritativeEmpty: true,
  maxTimeoutMs: PHOTON_MAX_TIMEOUT_MS,
  async fetchCandidates(trimmedQuery, lang, timeoutMs) {
    const params = new URLSearchParams({
      q: trimmedQuery,
      limit: String(MAX_SEARCH_RESULTS),
      lang,
      bbox: GERMANY_BBOX,
    });
    const url = `${PHOTON_SEARCH_URL}?${params.toString()}`;
    const cacheKey = `photon:search:${lang}:${trimmedQuery.toLowerCase()}`;

    const collection = await fetchJsonWithCache(url, {
      ttlSeconds: GEOCODE_CACHE_TTL_SECONDS,
      timeoutMs,
      cacheKey,
      headers: { "user-agent": GEOCODE_USER_AGENT },
      parse: (data) => PhotonFeatureCollectionSchema.parse(data),
    });

    return collection.features.map((feature) => {
      const { properties } = feature;
      return {
        point: geoJsonCoordinateToGeoPoint(feature.geometry.coordinates),
        countryCode: properties.countrycode,
        country: properties.country,
        name: properties.name,
        street: properties.street,
        housenumber: properties.housenumber,
        postcode: properties.postcode,
        city: derivePhotonCity(properties),
        stateName: properties.state,
      };
    });
  },
};

export const openMeteoGeocodeProvider: GeocodeProvider = {
  id: "open-meteo",
  authoritativeEmpty: false,
  maxTimeoutMs: OPEN_METEO_MAX_TIMEOUT_MS,
  async fetchCandidates(trimmedQuery, lang, timeoutMs) {
    const params = new URLSearchParams({
      name: trimmedQuery,
      count: String(MAX_SEARCH_RESULTS),
      language: lang,
      format: "json",
      countryCode: "DE",
    });
    const url = `${OPEN_METEO_GEOCODE_URL}?${params.toString()}`;
    const cacheKey = `open-meteo:search:${lang}:${trimmedQuery.toLowerCase()}`;

    const payload = await fetchJsonWithCache(url, {
      ttlSeconds: GEOCODE_CACHE_TTL_SECONDS,
      timeoutMs,
      cacheKey,
      headers: { "user-agent": GEOCODE_USER_AGENT },
      parse: (data) => OpenMeteoSearchResponseSchema.parse(data),
    });

    return (payload.results ?? []).map((item) => ({
      point: { lat: item.latitude, lon: item.longitude },
      countryCode: item.country_code,
      country: item.country,
      name: item.name,
      city: deriveOpenMeteoCity(item),
      stateName: item.admin1,
    }));
  },
};

export const nominatimGeocodeProvider: GeocodeProvider = {
  id: "nominatim",
  authoritativeEmpty: true,
  maxTimeoutMs: NOMINATIM_MAX_TIMEOUT_MS,
  supportsQuery: supportsNominatimQuery,
  async fetchCandidates(trimmedQuery, lang, timeoutMs) {
    const params = new URLSearchParams({
      q: trimmedQuery,
      format: "jsonv2",
      addressdetails: "1",
      countrycodes: "de",
      limit: String(MAX_SEARCH_RESULTS),
    });
    const url = `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
    const cacheKey = `nominatim:search:${lang}:${trimmedQuery.toLowerCase()}`;

    const payload = await fetchJsonWithCache(url, {
      ttlSeconds: GEOCODE_CACHE_TTL_SECONDS,
      timeoutMs,
      cacheKey,
      headers: {
        "user-agent": GEOCODE_USER_AGENT,
        "accept-language": lang,
      },
      parse: (data) => NominatimSearchResponseSchema.parse(data),
    });

    return payload.map((item) => {
      const address = item.address ?? undefined;
      const stateCode = address?.["ISO3166-2-lvl4"];
      const stateName = address?.state;
      const city =
        address?.city ??
        address?.town ??
        address?.village ??
        address?.municipality ??
        resolveCityStateFallback(item.name, stateCode, stateName);

      return {
        point: { lat: item.lat, lon: item.lon },
        countryCode: address?.country_code,
        country: address?.country,
        name: item.name,
        street: address?.road,
        housenumber: address?.house_number,
        postcode: address?.postcode,
        city,
        stateName,
        stateCode,
        fallbackLabel: item.display_name,
      };
    });
  },
};

export const FALLBACK_GEOCODE_PROVIDERS: readonly GeocodeProvider[] = [
  openMeteoGeocodeProvider,
  nominatimGeocodeProvider,
];
