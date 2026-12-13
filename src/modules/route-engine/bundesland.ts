import type { BundeslandCode } from "./types";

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
