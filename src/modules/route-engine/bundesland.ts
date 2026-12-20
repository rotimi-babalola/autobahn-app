import { z } from "zod";
import {
  resolveBundeslandByAgsPrefix,
  resolveBundeslandCode,
  resolveCityStateCode,
} from "@/lib/bundesland";
import { formatRoundedCoord, isValidGeoPoint } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { isWithinGermanyOuterBounds, resolveBundeslandByCoordinates } from "./bundesland-lookup";
import { classifyPhotonCountry, PhotonFeatureCollectionSchema } from "./photon";
import { GEOCODE_USER_AGENT } from "./shared";
import type { BundeslandCode, GeoPoint } from "./types";

export { resolveBundeslandByCoordinates, resolveBundeslandCode, resolveCityStateCode };

const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";
const PHOTON_REVERSE_CACHE_TTL_SECONDS = 3600;
const PHOTON_REVERSE_FALLBACK_TIMEOUT_MS = 2500;
const OPENPLZ_LOCALITIES_URL = "https://openplzapi.org/de/Localities";
const OPENPLZ_CACHE_TTL_SECONDS = 86_400;
const GERMAN_POSTCODE_REGEX = /^\d{5}$/;

const OpenPlzLocalitiesSchema = z.array(
  z.object({
    federalState: z
      .object({
        key: z.string().nullish(),
        name: z.string().nullish(),
      })
      .nullish(),
  }),
);

export interface ResolveBundeslandOptions {
  readonly timeoutMs?: number;
}

export async function resolveBundeslandByPostcode(
  postcode: string,
  options?: ResolveBundeslandOptions,
): Promise<BundeslandCode | undefined> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return undefined;
  }

  const normalizedPostcode = postcode.trim();
  if (!GERMAN_POSTCODE_REGEX.test(normalizedPostcode)) {
    return undefined;
  }

  const params = new URLSearchParams({ postalCode: normalizedPostcode });
  const url = `${OPENPLZ_LOCALITIES_URL}?${params.toString()}`;

  try {
    const localities = await fetchJsonWithCache(url, {
      ttlSeconds: OPENPLZ_CACHE_TTL_SECONDS,
      timeoutMs,
      cacheKey: `openplz:postcode:${normalizedPostcode}`,
      parse: (data) => OpenPlzLocalitiesSchema.parse(data),
    });

    for (const locality of localities) {
      const state = locality.federalState;
      if (!state) {
        continue;
      }
      const fromName = resolveBundeslandCode(state.name);
      if (fromName !== undefined) {
        return fromName;
      }
      const fromKey = resolveBundeslandByAgsPrefix(state.key);
      if (fromKey !== undefined) {
        return fromKey;
      }
    }

    return undefined;
  } catch {
    return undefined;
  }
}

export async function resolveBundeslandForPoint(
  point: GeoPoint,
  options?: ResolveBundeslandOptions,
): Promise<BundeslandCode | undefined> {
  if (!isValidGeoPoint(point)) {
    return undefined;
  }

  const offlineMatch = resolveBundeslandByCoordinates(point);
  if (offlineMatch !== undefined) {
    return offlineMatch;
  }

  if (!isWithinGermanyOuterBounds(point)) {
    return undefined;
  }

  const requestedBudgetMs = options?.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  if (!Number.isFinite(requestedBudgetMs) || requestedBudgetMs <= 0) {
    return undefined;
  }

  const budgetMs = Math.min(requestedBudgetMs, PHOTON_REVERSE_FALLBACK_TIMEOUT_MS);
  const deadlineMs = Date.now() + budgetMs;
  const params = new URLSearchParams({
    lat: String(point.lat),
    lon: String(point.lon),
    lang: "de",
  });
  const url = `${PHOTON_REVERSE_URL}?${params.toString()}`;
  const cacheKey = `photon:reverse:${formatRoundedCoord(point.lat)},${formatRoundedCoord(point.lon)}`;

  try {
    const collection = await fetchJsonWithCache(url, {
      ttlSeconds: PHOTON_REVERSE_CACHE_TTL_SECONDS,
      timeoutMs: budgetMs,
      cacheKey,
      headers: { "user-agent": GEOCODE_USER_AGENT },
      parse: (data) => PhotonFeatureCollectionSchema.parse(data),
    });

    let fallbackPostcode: string | undefined;

    for (const feature of collection.features) {
      const country = classifyPhotonCountry(feature);
      if (country === "foreign") {
        continue;
      }

      const { properties } = feature;
      const resolved = resolveBundeslandCode(properties.state, properties.city, properties.name);
      if (resolved !== undefined) {
        return resolved;
      }

      if (
        country === "german" &&
        fallbackPostcode === undefined &&
        properties.postcode !== undefined &&
        GERMAN_POSTCODE_REGEX.test(properties.postcode)
      ) {
        fallbackPostcode = properties.postcode;
      }
    }

    if (fallbackPostcode !== undefined) {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        return undefined;
      }
      return await resolveBundeslandByPostcode(fallbackPostcode, { timeoutMs: remainingMs });
    }

    return undefined;
  } catch {
    return undefined;
  }
}
