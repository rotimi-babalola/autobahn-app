import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { resolveBundeslandCode } from "./bundesland";
import {
  isGermanPhotonFeature,
  photonCoordinatesToGeoPoint,
  PhotonFeatureCollectionSchema,
  type PhotonFeature,
} from "./photon";
import { RouteEngineError, type GeocodeLanguage, type PlaceSuggestion } from "./types";

const PHOTON_SEARCH_URL = "https://photon.komoot.io/api/";
const GERMANY_BBOX = "5.86,47.27,15.04,55.06";
const MAX_SEARCH_RESULTS = 6;
const GEOCODE_CACHE_TTL_SECONDS = 600;

const SETTLEMENT_TYPES = new Set(["city", "town", "village", "municipality"]);

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function deriveCity(properties: PhotonFeature["properties"]): string | undefined {
  if (properties.city) {
    return properties.city;
  }
  if (properties.locality) {
    return properties.locality;
  }
  if (properties.name) {
    if (properties.type && SETTLEMENT_TYPES.has(properties.type.toLowerCase())) {
      return properties.name;
    }
    if (resolveBundeslandCode(undefined, properties.name) !== undefined) {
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
    ? properties.housenumber
      ? `${properties.street} ${properties.housenumber}`
      : properties.street
    : undefined;

  const cityLine =
    properties.postcode && city ? `${properties.postcode} ${city}` : (city ?? properties.postcode);

  const parts: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (part: string | undefined) => {
    if (!part) {
      return;
    }
    const key = normalizeToken(part);
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    parts.push(part);
  };

  const nameMatchesStreet =
    properties.name !== undefined &&
    properties.street !== undefined &&
    normalizeToken(properties.name) === normalizeToken(properties.street);

  const nameMatchesCity =
    properties.name !== undefined &&
    city !== undefined &&
    normalizeToken(properties.name) === normalizeToken(city);

  if (properties.name && !nameMatchesStreet && !nameMatchesCity) {
    pushUnique(properties.name);
  }

  pushUnique(streetLine);
  pushUnique(cityLine);

  const stateMatchesCity =
    properties.state !== undefined &&
    city !== undefined &&
    normalizeToken(properties.state) === normalizeToken(city);

  if (!stateMatchesCity) {
    pushUnique(properties.state);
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
    point: photonCoordinatesToGeoPoint(feature.geometry.coordinates),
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
  if (!trimmedQuery) {
    throw new RouteEngineError("GEOCODE_EMPTY", "Geocode search query must not be empty.");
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
    if (!isGermanPhotonFeature(feature)) {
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
