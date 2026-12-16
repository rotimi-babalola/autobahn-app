import type { BundeslandCode } from "./domain";

const OFFICIAL_PREFIX_REGEX =
  /^(?:freistaat|freie und hansestadt|freie hansestadt|hansestadt|land)\s+/;

interface BundeslandDefinition<K extends BundeslandCode = BundeslandCode> {
  readonly code: K;
  readonly ags: string;
  readonly slug: string;
  readonly names: readonly string[];
  readonly cityStateNames?: readonly string[];
}

type BundeslandRegistry = {
  readonly [K in BundeslandCode]: BundeslandDefinition<K>;
};

const BUNDESLAND_REGISTRY: BundeslandRegistry = {
  SH: { code: "SH", ags: "01", slug: "schleswig-holstein", names: ["schleswig holstein"] },
  HH: { code: "HH", ags: "02", slug: "hamburg", names: ["hamburg"], cityStateNames: ["hamburg"] },
  NI: {
    code: "NI",
    ags: "03",
    slug: "niedersachsen",
    names: ["niedersachsen", "lower saxony"],
  },
  HB: {
    code: "HB",
    ags: "04",
    slug: "bremen",
    names: ["bremen"],
    cityStateNames: ["bremen", "bremerhaven"],
  },
  NW: {
    code: "NW",
    ags: "05",
    slug: "nordrhein-westfalen",
    names: ["nordrhein westfalen", "north rhine westphalia"],
  },
  HE: { code: "HE", ags: "06", slug: "hessen", names: ["hessen", "hesse"] },
  RP: {
    code: "RP",
    ags: "07",
    slug: "rheinland-pfalz",
    names: ["rheinland pfalz", "rhineland palatinate"],
  },
  BW: {
    code: "BW",
    ags: "08",
    slug: "baden-wuerttemberg",
    names: ["baden wurttemberg", "baden wuerttemberg"],
  },
  BY: { code: "BY", ags: "09", slug: "bayern", names: ["bayern", "bavaria"] },
  SL: { code: "SL", ags: "10", slug: "saarland", names: ["saarland"] },
  BE: { code: "BE", ags: "11", slug: "berlin", names: ["berlin"], cityStateNames: ["berlin"] },
  BB: { code: "BB", ags: "12", slug: "brandenburg", names: ["brandenburg"] },
  MV: {
    code: "MV",
    ags: "13",
    slug: "mecklenburg-vorpommern",
    names: [
      "mecklenburg vorpommern",
      "mecklenburg western pomerania",
      "mecklenburg west pomerania",
    ],
  },
  SN: { code: "SN", ags: "14", slug: "sachsen", names: ["sachsen", "saxony"] },
  ST: {
    code: "ST",
    ags: "15",
    slug: "sachsen-anhalt",
    names: ["sachsen anhalt", "saxony anhalt"],
  },
  TH: {
    code: "TH",
    ags: "16",
    slug: "thueringen",
    names: ["thuringen", "thueringen", "thuringia"],
  },
};

const VALID_BUNDESLAND_CODES = new Set<string>();
const AGS_STATE_KEY_MAP = new Map<string, BundeslandCode>();
const STATE_NAME_MAP = new Map<string, BundeslandCode>();
const CITY_STATE_MAP = new Map<string, BundeslandCode>();

for (const definition of Object.values(BUNDESLAND_REGISTRY)) {
  const { code } = definition;
  const lowerCode = code.toLowerCase();

  VALID_BUNDESLAND_CODES.add(code);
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

export function isBundeslandCode(value: string): value is BundeslandCode {
  return VALID_BUNDESLAND_CODES.has(value);
}

export function getBundeslandSlug(code: BundeslandCode): string {
  return BUNDESLAND_REGISTRY[code].slug;
}

export function resolveBundeslandByAgsPrefix(
  prefix: string | null | undefined,
): BundeslandCode | undefined {
  if (!prefix) {
    return undefined;
  }
  return AGS_STATE_KEY_MAP.get(prefix.trim());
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
