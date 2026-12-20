import { z } from "zod";
import { isValidGeoPoint } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { resolveBundeslandCode, resolveCityStateCode } from "./bundesland";
import { classifyPhotonCountry, PhotonFeatureCollectionSchema, type PhotonFeature } from "./photon";
import { geoJsonCoordinateToGeoPoint } from "./shared";
import {
  MAX_GEOCODE_QUERY_LENGTH,
  RouteEngineError,
  type GeocodeLanguage,
  type PlaceSuggestion,
} from "./types";

export { MAX_GEOCODE_QUERY_LENGTH };

const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";
const OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const GEOCODE_USER_AGENT = "AutobahnCoPilot/1.0";
const GERMANY_BBOX = "5.86,47.27,15.04,55.06";
const MAX_SEARCH_RESULTS = 6;
const GEOCODE_CACHE_TTL_SECONDS = 600;

const SETTLEMENT_TYPES = new Set(["city", "town", "village", "municipality"]);
const CITY_STATE_FALLBACK_TYPES = new Set([...SETTLEMENT_TYPES, "state"]);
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

const OpenMeteoResultSchema = z.object({
  name: optionalTrimmedString,
  latitude: z.number().finite(),
  longitude: z.number().finite(),
  country_code: optionalTrimmedString,
  country: optionalTrimmedString,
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
      (payload.results !== undefined || payload.generationtime_ms !== undefined),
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
  lat: z.union([z.string(), z.number()]),
  lon: z.union([z.string(), z.number()]),
  name: optionalTrimmedString,
  display_name: optionalTrimmedString,
  address: NominatimAddressSchema,
});

const NominatimSearchResponseSchema = z.array(NominatimResultSchema);

interface SuggestionLabelParts {
  readonly name?: string;
  readonly street?: string;
  readonly housenumber?: string;
  readonly postcode?: string;
  readonly state?: string;
}

function sameText(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();
}

function isForeignCountry(
  countryCode: string | undefined,
  country: string | undefined,
): boolean {
  if (countryCode !== undefined) {
    return countryCode.toUpperCase() !== "DE";
  }
  if (country !== undefined) {
    return !GERMAN_COUNTRY_NAMES.has(country.toLowerCase());
  }
  return false;
}

function deriveCity(properties: PhotonFeature["properties"]): string | undefined {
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
    const cityState = resolveCityStateCode(properties.name);
    const explicitState = resolveBundeslandCode(properties.state);
    if (cityState !== undefined && (explicitState === undefined || explicitState === cityState)) {
      return properties.name;
    }
  }

  return undefined;
}

function formatSuggestionLabel(
  properties: SuggestionLabelParts,
  city: string | undefined,
): string | undefined {
  const streetLine = properties.street
    ? [properties.street, properties.housenumber].filter(Boolean).join(" ")
    : undefined;

  const cityLine = [properties.postcode, city].filter(Boolean).join(" ") || undefined;

  const isRedundantCityState =
    city !== undefined &&
    properties.state !== undefined &&
    resolveCityStateCode(city) !== undefined &&
    resolveCityStateCode(city) === resolveBundeslandCode(properties.state);

  const candidates = [
    !sameText(properties.name, properties.street) &&
    !sameText(properties.name, city) &&
    !sameText(properties.name, properties.postcode)
      ? properties.name
      : undefined,
    streetLine,
    cityLine,
    !sameText(properties.state, city) && !isRedundantCityState ? properties.state : undefined,
  ];

  const parts: string[] = [];
  const seen = new Set<string>();
  for (const part of candidates) {
    if (!part) {
      continue;
    }
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      parts.push(part);
    }
  }

  return parts.length > 0 ? parts.join(", ") : undefined;
}

function toPlaceSuggestion(feature: PhotonFeature): PlaceSuggestion | undefined {
  const { properties } = feature;
  const city = deriveCity(properties);
  const label = formatSuggestionLabel(properties, city);

  if (!label) {
    return undefined;
  }

  const state = resolveBundeslandCode(properties.state, city, properties.name);

  const suggestion: PlaceSuggestion = {
    label,
    point: geoJsonCoordinateToGeoPoint(feature.geometry.coordinates),
  };

  if (city !== undefined) {
    suggestion.city = city;
  }
  if (properties.postcode !== undefined) {
    suggestion.postcode = properties.postcode;
  }
  if (state !== undefined) {
    suggestion.state = state;
  }

  return suggestion;
}

function toOpenMeteoSuggestion(
  item: z.infer<typeof OpenMeteoResultSchema>,
): PlaceSuggestion | undefined {
  if (isForeignCountry(item.country_code, item.country)) {
    return undefined;
  }

  const point = { lat: item.latitude, lon: item.longitude };
  if (!isValidGeoPoint(point)) {
    return undefined;
  }

  const city = item.admin4 ?? item.name;
  const label = formatSuggestionLabel({ name: item.name, state: item.admin1 }, city);
  if (!label) {
    return undefined;
  }

  const state = resolveBundeslandCode(item.admin1, city, item.name);
  const suggestion: PlaceSuggestion = { label, point };

  if (city !== undefined) {
    suggestion.city = city;
  }
  if (state !== undefined) {
    suggestion.state = state;
  }

  return suggestion;
}

function toNominatimSuggestion(
  item: z.infer<typeof NominatimResultSchema>,
): PlaceSuggestion | undefined {
  const address = item.address ?? undefined;
  if (isForeignCountry(address?.country_code, address?.country)) {
    return undefined;
  }

  const point = { lat: Number(item.lat), lon: Number(item.lon) };
  if (!isValidGeoPoint(point)) {
    return undefined;
  }

  const city =
    address?.city ??
    address?.town ??
    address?.village ??
    address?.municipality ??
    (item.name !== undefined && resolveCityStateCode(item.name) !== undefined
      ? item.name
      : undefined);

  const label =
    formatSuggestionLabel(
      {
        name: item.name,
        street: address?.road,
        housenumber: address?.house_number,
        postcode: address?.postcode,
        state: address?.state,
      },
      city,
    ) ?? item.display_name;

  if (!label) {
    return undefined;
  }

  const state = resolveBundeslandCode(
    address?.["ISO3166-2-lvl4"],
    address?.state,
    city,
    item.name,
  );

  const suggestion: PlaceSuggestion = { label, point };
  if (city !== undefined) {
    suggestion.city = city;
  }
  if (address?.postcode !== undefined) {
    suggestion.postcode = address.postcode;
  }
  if (state !== undefined) {
    suggestion.state = state;
  }

  return suggestion;
}

function dedupeAndCapSuggestions(items: readonly PlaceSuggestion[]): PlaceSuggestion[] {
  const unique: PlaceSuggestion[] = [];
  const seen = new Set<string>();
  for (const suggestion of items) {
    const key = suggestion.label.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(suggestion);
    if (unique.length >= MAX_SEARCH_RESULTS) {
      break;
    }
  }
  return unique;
}

async function searchWithPhoton(
  trimmedQuery: string,
  lang: GeocodeLanguage,
  timeoutMs: number,
): Promise<PlaceSuggestion[]> {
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

  const suggestions: PlaceSuggestion[] = [];
  for (const feature of collection.features) {
    if (classifyPhotonCountry(feature) === "foreign") {
      continue;
    }
    const suggestion = toPlaceSuggestion(feature);
    if (suggestion !== undefined) {
      suggestions.push(suggestion);
    }
    if (suggestions.length >= MAX_SEARCH_RESULTS) {
      break;
    }
  }

  return suggestions;
}

async function searchWithOpenMeteo(
  trimmedQuery: string,
  lang: GeocodeLanguage,
  timeoutMs: number,
): Promise<PlaceSuggestion[]> {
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

  const mapped: PlaceSuggestion[] = [];
  for (const item of payload.results ?? []) {
    const suggestion = toOpenMeteoSuggestion(item);
    if (suggestion !== undefined) {
      mapped.push(suggestion);
    }
  }

  return dedupeAndCapSuggestions(mapped);
}

async function searchWithNominatim(
  trimmedQuery: string,
  lang: GeocodeLanguage,
  timeoutMs: number,
): Promise<PlaceSuggestion[]> {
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

  const mapped: PlaceSuggestion[] = [];
  for (const item of payload) {
    const suggestion = toNominatimSuggestion(item);
    if (suggestion !== undefined) {
      mapped.push(suggestion);
    }
  }

  return dedupeAndCapSuggestions(mapped);
}

export async function searchPlaces(
  query: string,
  lang: GeocodeLanguage,
): Promise<PlaceSuggestion[]> {
  const trimmedQuery = query.trim();
  if (!trimmedQuery || trimmedQuery.length > MAX_GEOCODE_QUERY_LENGTH) {
    throw new RouteEngineError(
      "GEOCODE_EMPTY",
      `Geocode search query must be between 1 and ${MAX_GEOCODE_QUERY_LENGTH} characters.`,
    );
  }

  const deadlineMs = Date.now() + DEFAULT_HTTP_TIMEOUT_MS;

  let photonError: unknown;
  try {
    const suggestions = await searchWithPhoton(trimmedQuery, lang, DEFAULT_HTTP_TIMEOUT_MS);
    if (suggestions.length === 0) {
      throw new RouteEngineError(
        "GEOCODE_EMPTY",
        `No matching places found in Germany for "${trimmedQuery}".`,
      );
    }
    return suggestions;
  } catch (error: unknown) {
    if (error instanceof RouteEngineError) {
      throw error;
    }
    photonError = error;
  }

  let anyFallbackSucceeded = false;

  const openMeteoTimeoutMs = deadlineMs - Date.now();
  if (openMeteoTimeoutMs > 0) {
    try {
      const suggestions = await searchWithOpenMeteo(trimmedQuery, lang, openMeteoTimeoutMs);
      anyFallbackSucceeded = true;
      if (suggestions.length > 0) {
        return suggestions;
      }
    } catch {
      // Fall through to Nominatim when Open-Meteo is unavailable.
    }
  }

  const nominatimTimeoutMs = deadlineMs - Date.now();
  if (nominatimTimeoutMs > 0) {
    try {
      const suggestions = await searchWithNominatim(trimmedQuery, lang, nominatimTimeoutMs);
      anyFallbackSucceeded = true;
      if (suggestions.length > 0) {
        return suggestions;
      }
    } catch {
      // Fall through to error handling below.
    }
  }

  if (anyFallbackSucceeded) {
    throw new RouteEngineError(
      "GEOCODE_EMPTY",
      `No matching places found in Germany for "${trimmedQuery}".`,
    );
  }

  throw new RouteEngineError("UPSTREAM_UNAVAILABLE", "Photon geocoding service is unavailable.", {
    cause: photonError,
  });
}
