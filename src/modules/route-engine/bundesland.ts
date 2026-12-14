import { z } from "zod";
import { isValidGeoPoint } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import { classifyPhotonCountry, PhotonFeatureCollectionSchema } from "./photon";
import type { BundeslandCode, GeoPoint } from "./types";

const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";
const PHOTON_REVERSE_CACHE_TTL_SECONDS = 3600;
const OPENPLZ_LOCALITIES_URL = "https://openplzapi.org/de/Localities";
const OPENPLZ_CACHE_TTL_SECONDS = 86_400;
const GERMAN_POSTCODE_REGEX = /^\d{5}$/;

const OFFICIAL_PREFIX_REGEX =
  /^(?:freistaat|freie und hansestadt|freie hansestadt|hansestadt|land)\s+/;

interface BundeslandDefinition<K extends BundeslandCode = BundeslandCode> {
  readonly code: K;
  readonly ags: string;
  readonly names: readonly string[];
  readonly cityStateNames?: readonly string[];
}

type BundeslandRegistry = {
  readonly [K in BundeslandCode]: BundeslandDefinition<K>;
};

const BUNDESLAND_REGISTRY: BundeslandRegistry = {
  SH: { code: "SH", ags: "01", names: ["schleswig holstein"] },
  HH: { code: "HH", ags: "02", names: ["hamburg"], cityStateNames: ["hamburg"] },
  NI: { code: "NI", ags: "03", names: ["niedersachsen", "lower saxony"] },
  HB: { code: "HB", ags: "04", names: ["bremen"], cityStateNames: ["bremen", "bremerhaven"] },
  NW: { code: "NW", ags: "05", names: ["nordrhein westfalen", "north rhine westphalia"] },
  HE: { code: "HE", ags: "06", names: ["hessen", "hesse"] },
  RP: { code: "RP", ags: "07", names: ["rheinland pfalz", "rhineland palatinate"] },
  BW: { code: "BW", ags: "08", names: ["baden wurttemberg", "baden wuerttemberg"] },
  BY: { code: "BY", ags: "09", names: ["bayern", "bavaria"] },
  SL: { code: "SL", ags: "10", names: ["saarland"] },
  BE: { code: "BE", ags: "11", names: ["berlin"], cityStateNames: ["berlin"] },
  BB: { code: "BB", ags: "12", names: ["brandenburg"] },
  MV: {
    code: "MV",
    ags: "13",
    names: [
      "mecklenburg vorpommern",
      "mecklenburg western pomerania",
      "mecklenburg west pomerania",
    ],
  },
  SN: { code: "SN", ags: "14", names: ["sachsen", "saxony"] },
  ST: { code: "ST", ags: "15", names: ["sachsen anhalt", "saxony anhalt"] },
  TH: { code: "TH", ags: "16", names: ["thuringen", "thueringen", "thuringia"] },
};

const AGS_STATE_KEY_MAP = new Map<string, BundeslandCode>();
const STATE_NAME_MAP = new Map<string, BundeslandCode>();
const CITY_STATE_MAP = new Map<string, BundeslandCode>();

for (const definition of Object.values(BUNDESLAND_REGISTRY)) {
  const { code } = definition;
  const lowerCode = code.toLowerCase();

  AGS_STATE_KEY_MAP.set(definition.ags, code);
  STATE_NAME_MAP.set(lowerCode, code);
  STATE_NAME_MAP.set(`de ${lowerCode}`, code);

  for (const name of definition.names) {
    STATE_NAME_MAP.set(name, code);
  }
  for (const cityName of definition.cityStateNames ?? []) {
    CITY_STATE_MAP.set(cityName, code);
  }
}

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

function lookupBundesland(
  raw: string,
  map: ReadonlyMap<string, BundeslandCode>,
): BundeslandCode | undefined {
  const normalized = normalizeStateKey(raw);
  if (!normalized) {
    return undefined;
  }

  const direct = map.get(normalized);
  if (direct !== undefined) {
    return direct;
  }

  const stripped = normalized.replace(OFFICIAL_PREFIX_REGEX, "");
  return stripped !== normalized ? map.get(stripped) : undefined;
}

export function resolveCityStateCode(name: string | null | undefined): BundeslandCode | undefined {
  return name ? lookupBundesland(name, CITY_STATE_MAP) : undefined;
}

export function resolveBundeslandCode(
  stateName: string | null | undefined,
  ...cityStateHints: ReadonlyArray<string | null | undefined>
): BundeslandCode | undefined {
  if (stateName) {
    const resolved = lookupBundesland(stateName, STATE_NAME_MAP);
    if (resolved !== undefined) {
      return resolved;
    }
  }

  for (const hint of cityStateHints) {
    const resolved = resolveCityStateCode(hint);
    if (resolved !== undefined) {
      return resolved;
    }
  }

  return undefined;
}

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

function formatRoundedCoord(value: number): string {
  const formatted = value.toFixed(2);
  return formatted === "-0.00" ? "0.00" : formatted;
}

export async function resolveBundeslandForPoint(
  point: GeoPoint,
  options?: ResolveBundeslandOptions,
): Promise<BundeslandCode | undefined> {
  if (!isValidGeoPoint(point)) {
    return undefined;
  }

  const budgetMs = options?.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
  if (!Number.isFinite(budgetMs) || budgetMs <= 0) {
    return undefined;
  }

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
