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
const GERMANY_BBOX = "5.86,47.27,15.04,55.06";
const MAX_SEARCH_RESULTS = 6;
const GEOCODE_CACHE_TTL_SECONDS = 600;

const SETTLEMENT_TYPES = new Set(["city", "town", "village", "municipality"]);
const CITY_STATE_FALLBACK_TYPES = new Set([...SETTLEMENT_TYPES, "state"]);

function sameText(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();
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
  properties: PhotonFeature["properties"],
  city: string | undefined,
): string | undefined {
  const streetLine = properties.street
    ? [properties.street, properties.housenumber].filter(Boolean).join(" ")
    : undefined;

  const cityLine = [properties.postcode, city].filter(Boolean).join(" ") || undefined;

  const candidates = [
    !sameText(properties.name, properties.street) && !sameText(properties.name, city)
      ? properties.name
      : undefined,
    streetLine,
    cityLine,
    !sameText(properties.state, city) ? properties.state : undefined,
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

  const params = new URLSearchParams({
    q: trimmedQuery,
    limit: String(MAX_SEARCH_RESULTS),
    lang,
    bbox: GERMANY_BBOX,
  });
  const url = `${PHOTON_SEARCH_URL}?${params.toString()}`;
  const cacheKey = `photon:search:${lang}:${trimmedQuery.toLowerCase()}`;

  let collection;
  try {
    collection = await fetchJsonWithCache(url, {
      ttlSeconds: GEOCODE_CACHE_TTL_SECONDS,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      cacheKey,
      parse: (data) => PhotonFeatureCollectionSchema.parse(data),
    });
  } catch (error: unknown) {
    throw new RouteEngineError("UPSTREAM_UNAVAILABLE", "Photon geocoding service is unavailable.", {
      cause: error,
    });
  }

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

  if (suggestions.length === 0) {
    throw new RouteEngineError(
      "GEOCODE_EMPTY",
      `No matching places found in Germany for "${trimmedQuery}".`,
    );
  }

  return suggestions;
}
