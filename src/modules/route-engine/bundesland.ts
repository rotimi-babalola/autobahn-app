import { z } from "zod";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { isGermanPhotonFeature, PhotonFeatureCollectionSchema } from "./photon";
import type { BundeslandCode, GeoPoint } from "./types";

const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";
const PHOTON_REVERSE_CACHE_TTL_SECONDS = 3600;
const OPENPLZ_LOCALITIES_URL = "https://openplzapi.org/de/Localities";
const OPENPLZ_CACHE_TTL_SECONDS = 86_400;
const GERMAN_POSTCODE_REGEX = /^\d{5}$/;

const AGS_STATE_KEY_MAP: ReadonlyMap<string, BundeslandCode> = new Map<string, BundeslandCode>([
  ["01", "SH"],
  ["02", "HH"],
  ["03", "NI"],
  ["04", "HB"],
  ["05", "NW"],
  ["06", "HE"],
  ["07", "RP"],
  ["08", "BW"],
  ["09", "BY"],
  ["10", "SL"],
  ["11", "BE"],
  ["12", "BB"],
  ["13", "MV"],
  ["14", "SN"],
  ["15", "ST"],
  ["16", "TH"],
]);

const OpenPlzLocalitiesSchema = z.array(
  z.object({
    federalState: z
      .object({
        key: z.string().optional(),
        name: z.string().optional(),
      })
      .optional(),
  }),
);

const CANONICAL_CODES: ReadonlySet<string> = new Set<BundeslandCode>([
  "BW",
  "BY",
  "BE",
  "BB",
  "HB",
  "HH",
  "HE",
  "MV",
  "NI",
  "NW",
  "RP",
  "SL",
  "SN",
  "ST",
  "SH",
  "TH",
]);

const OFFICIAL_PREFIX_REGEX =
  /^(?:freistaat|freie und hansestadt|freie hansestadt|hansestadt|land)\s+/;

const STATE_NAME_MAP: ReadonlyMap<string, BundeslandCode> = new Map<string, BundeslandCode>([
  ["baden wurttemberg", "BW"],
  ["baden wuerttemberg", "BW"],
  ["bayern", "BY"],
  ["bavaria", "BY"],
  ["berlin", "BE"],
  ["brandenburg", "BB"],
  ["bremen", "HB"],
  ["hamburg", "HH"],
  ["hessen", "HE"],
  ["hesse", "HE"],
  ["mecklenburg vorpommern", "MV"],
  ["mecklenburg western pomerania", "MV"],
  ["mecklenburg west pomerania", "MV"],
  ["niedersachsen", "NI"],
  ["lower saxony", "NI"],
  ["nordrhein westfalen", "NW"],
  ["north rhine westphalia", "NW"],
  ["rheinland pfalz", "RP"],
  ["rhineland palatinate", "RP"],
  ["saarland", "SL"],
  ["sachsen", "SN"],
  ["saxony", "SN"],
  ["sachsen anhalt", "ST"],
  ["saxony anhalt", "ST"],
  ["schleswig holstein", "SH"],
  ["thuringen", "TH"],
  ["thueringen", "TH"],
  ["thuringia", "TH"],
]);

const CITY_STATE_MAP: ReadonlyMap<string, BundeslandCode> = new Map<string, BundeslandCode>([
  ["berlin", "BE"],
  ["hamburg", "HH"],
  ["bremen", "HB"],
  ["bremerhaven", "HB"],
]);

function normalizeStateKey(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function lookupWithPrefixFallback(
  normalized: string,
  map: ReadonlyMap<string, BundeslandCode>,
): BundeslandCode | undefined {
  const direct = map.get(normalized);
  if (direct !== undefined) {
    return direct;
  }

  const stripped = normalized.replace(OFFICIAL_PREFIX_REGEX, "");
  if (stripped !== normalized) {
    return map.get(stripped);
  }

  return undefined;
}

function matchStateText(raw: string): BundeslandCode | undefined {
  const normalized = normalizeStateKey(raw);
  if (!normalized) {
    return undefined;
  }

  const upper = normalized.toUpperCase();
  if (CANONICAL_CODES.has(upper)) {
    return upper as BundeslandCode;
  }
  if (upper.startsWith("DE ")) {
    const suffix = upper.slice(3);
    if (CANONICAL_CODES.has(suffix)) {
      return suffix as BundeslandCode;
    }
  }

  return lookupWithPrefixFallback(normalized, STATE_NAME_MAP);
}

function matchCityStateHint(raw: string): BundeslandCode | undefined {
  const normalized = normalizeStateKey(raw);
  if (!normalized) {
    return undefined;
  }

  return lookupWithPrefixFallback(normalized, CITY_STATE_MAP);
}

export function resolveBundeslandCode(
  stateName: string | null | undefined,
  ...cityStateHints: ReadonlyArray<string | null | undefined>
): BundeslandCode | undefined {
  if (stateName) {
    const resolved = matchStateText(stateName);
    if (resolved !== undefined) {
      return resolved;
    }
  }

  for (const hint of cityStateHints) {
    if (!hint) {
      continue;
    }
    const resolved = matchCityStateHint(hint);
    if (resolved !== undefined) {
      return resolved;
    }
  }

  return undefined;
}

export async function resolveBundeslandByPostcode(
  postcode: string,
): Promise<BundeslandCode | undefined> {
  const normalizedPostcode = postcode.trim();
  if (!GERMAN_POSTCODE_REGEX.test(normalizedPostcode)) {
    return undefined;
  }

  const params = new URLSearchParams({ postalCode: normalizedPostcode });
  const url = `${OPENPLZ_LOCALITIES_URL}?${params.toString()}`;

  try {
    const localities = await fetchJsonWithCache(url, {
      ttlSeconds: OPENPLZ_CACHE_TTL_SECONDS,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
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
      const key = state.key?.trim();
      if (key) {
        const fromKey = AGS_STATE_KEY_MAP.get(key);
        if (fromKey !== undefined) {
          return fromKey;
        }
      }
    }

    return undefined;
  } catch {
    return undefined;
  }
}

function isValidGeoPoint(point: GeoPoint): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lon >= -180 &&
    point.lon <= 180
  );
}

function formatRoundedCoord(value: number): string {
  const rounded = Number(value.toFixed(2));
  return Object.is(rounded, -0) ? "0.00" : rounded.toFixed(2);
}

export async function resolveBundeslandForPoint(
  point: GeoPoint,
): Promise<BundeslandCode | undefined> {
  if (!isValidGeoPoint(point)) {
    return undefined;
  }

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
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      cacheKey,
      parse: (data) => PhotonFeatureCollectionSchema.parse(data),
    });

    let fallbackPostcode: string | undefined;

    for (const feature of collection.features) {
      if (!isGermanPhotonFeature(feature)) {
        continue;
      }

      const { properties } = feature;
      const resolved = resolveBundeslandCode(properties.state, properties.city, properties.name);
      if (resolved !== undefined) {
        return resolved;
      }

      if (
        fallbackPostcode === undefined &&
        properties.postcode !== undefined &&
        GERMAN_POSTCODE_REGEX.test(properties.postcode)
      ) {
        fallbackPostcode = properties.postcode;
      }
    }

    if (fallbackPostcode !== undefined) {
      return await resolveBundeslandByPostcode(fallbackPostcode);
    }

    return undefined;
  } catch {
    return undefined;
  }
}
