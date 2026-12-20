import { DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import { resolveBundeslandCode, resolveCityStateCode } from "./bundesland";
import {
  FALLBACK_GEOCODE_PROVIDERS,
  MAX_SEARCH_RESULTS,
  photonGeocodeProvider,
  type NormalizedPlaceCandidate,
} from "./geocode-providers";
import { classifyGermanCountry } from "./shared";
import {
  MAX_GEOCODE_QUERY_LENGTH,
  RouteEngineError,
  type GeocodeLanguage,
  type PlaceSuggestion,
} from "./types";

export { MAX_GEOCODE_QUERY_LENGTH };

function sameText(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();
}

function formatSuggestionLabel(candidate: NormalizedPlaceCandidate): string | undefined {
  const { name, street, housenumber, postcode, city, stateName } = candidate;
  const streetLine = street ? [street, housenumber].filter(Boolean).join(" ") : undefined;
  const cityLine = [postcode, city].filter(Boolean).join(" ") || undefined;

  const cityStateCode = resolveCityStateCode(city);
  const isRedundantCityState =
    cityStateCode !== undefined &&
    resolveBundeslandCode(city) === cityStateCode &&
    cityStateCode === resolveBundeslandCode(stateName);

  const candidates = [
    !sameText(name, street) && !sameText(name, city) && !sameText(name, postcode)
      ? name
      : undefined,
    streetLine,
    cityLine,
    !sameText(stateName, city) && !isRedundantCityState ? stateName : undefined,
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

function buildPlaceSuggestion(candidate: NormalizedPlaceCandidate): PlaceSuggestion | undefined {
  if (classifyGermanCountry(candidate.countryCode, candidate.country) === "foreign") {
    return undefined;
  }

  const label = formatSuggestionLabel(candidate) ?? candidate.fallbackLabel;
  if (!label) {
    return undefined;
  }

  const state =
    resolveBundeslandCode(candidate.stateCode) ??
    resolveBundeslandCode(candidate.stateName, candidate.city, candidate.name);

  const suggestion: PlaceSuggestion = {
    label,
    point: candidate.point,
  };

  if (candidate.city !== undefined) {
    suggestion.city = candidate.city;
  }
  if (candidate.postcode !== undefined) {
    suggestion.postcode = candidate.postcode;
  }
  if (state !== undefined) {
    suggestion.state = state;
  }

  return suggestion;
}

function finalizeSuggestions(candidates: readonly NormalizedPlaceCandidate[]): PlaceSuggestion[] {
  const unique: PlaceSuggestion[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    const suggestion = buildPlaceSuggestion(candidate);
    if (suggestion === undefined) {
      continue;
    }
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

  let primaryError: unknown;
  try {
    const primaryTimeoutMs = Math.min(photonGeocodeProvider.maxTimeoutMs, DEFAULT_HTTP_TIMEOUT_MS);
    const candidates = await photonGeocodeProvider.fetchCandidates(
      trimmedQuery,
      lang,
      primaryTimeoutMs,
    );
    const suggestions = finalizeSuggestions(candidates);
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
    primaryError = error;
  }

  let authoritativeEmpty = false;
  let anyFallbackSucceeded = false;
  let anyFallbackFailed = false;

  for (const provider of FALLBACK_GEOCODE_PROVIDERS) {
    if (provider.supportsQuery && !provider.supportsQuery(trimmedQuery)) {
      continue;
    }

    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      anyFallbackFailed = true;
      break;
    }

    try {
      const candidates = await provider.fetchCandidates(
        trimmedQuery,
        lang,
        Math.min(provider.maxTimeoutMs, remainingMs),
      );
      const suggestions = finalizeSuggestions(candidates);
      if (suggestions.length > 0) {
        return suggestions;
      }
      anyFallbackSucceeded = true;
      if (provider.authoritativeEmpty) {
        authoritativeEmpty = true;
      }
    } catch {
      anyFallbackFailed = true;
    }
  }

  if (authoritativeEmpty || (anyFallbackSucceeded && !anyFallbackFailed)) {
    throw new RouteEngineError(
      "GEOCODE_EMPTY",
      `No matching places found in Germany for "${trimmedQuery}".`,
    );
  }

  throw new RouteEngineError("UPSTREAM_UNAVAILABLE", "Geocoding services are unavailable.", {
    cause: primaryError,
  });
}
