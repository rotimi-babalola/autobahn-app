import type { BundeslandCode } from "@/lib/domain";
import type { PlaceSuggestion, RouteContext, RouteWaypoint } from "@/modules/route-engine/types";

export type TripPresetKey = "munichHamburg" | "frankfurtCologne" | "berlinMunich";

export interface LocalizedCityName {
  readonly en: string;
  readonly de: string;
}

interface TripRoutePresetBase {
  readonly slug: string;
  readonly origin: PlaceSuggestion;
  readonly destination: PlaceSuggestion;
  readonly originName: LocalizedCityName;
  readonly destinationName: LocalizedCityName;
  readonly fallbackAutobahnIds: readonly string[];
}

export interface FeaturedTripRoutePreset extends TripRoutePresetBase {
  readonly id: TripPresetKey;
  readonly featured: true;
}

export interface StandardTripRoutePreset extends TripRoutePresetBase {
  readonly featured: false;
}

export type TripRoutePreset = FeaturedTripRoutePreset | StandardTripRoutePreset;

export type TripPresetSlugResolution =
  | {
      readonly status: "valid";
      readonly preset: TripRoutePreset;
    }
  | {
      readonly status: "redirect";
      readonly canonicalSlug: string;
    }
  | {
      readonly status: "not_found";
    };

interface PresetCityDefinition {
  readonly place: PlaceSuggestion;
  readonly name: LocalizedCityName;
}

const CITIES = {
  munich: {
    place: {
      label: "München, Bayern",
      city: "München",
      state: "BY",
      point: { lat: 48.1351, lon: 11.582 },
    },
    name: { en: "Munich", de: "München" },
  },
  hamburg: {
    place: {
      label: "Hamburg",
      city: "Hamburg",
      state: "HH",
      point: { lat: 53.5511, lon: 9.9937 },
    },
    name: { en: "Hamburg", de: "Hamburg" },
  },
  frankfurt: {
    place: {
      label: "Frankfurt am Main, Hessen",
      city: "Frankfurt am Main",
      state: "HE",
      point: { lat: 50.1109, lon: 8.6821 },
    },
    name: { en: "Frankfurt", de: "Frankfurt" },
  },
  cologne: {
    place: {
      label: "Köln, Nordrhein-Westfalen",
      city: "Köln",
      state: "NW",
      point: { lat: 50.9375, lon: 6.9603 },
    },
    name: { en: "Cologne", de: "Köln" },
  },
  berlin: {
    place: {
      label: "Berlin",
      city: "Berlin",
      state: "BE",
      point: { lat: 52.52, lon: 13.405 },
    },
    name: { en: "Berlin", de: "Berlin" },
  },
  stuttgart: {
    place: {
      label: "Stuttgart, Baden-Württemberg",
      city: "Stuttgart",
      state: "BW",
      point: { lat: 48.7758, lon: 9.1829 },
    },
    name: { en: "Stuttgart", de: "Stuttgart" },
  },
  dusseldorf: {
    place: {
      label: "Düsseldorf, Nordrhein-Westfalen",
      city: "Düsseldorf",
      state: "NW",
      point: { lat: 51.2277, lon: 6.7735 },
    },
    name: { en: "Düsseldorf", de: "Düsseldorf" },
  },
  leipzig: {
    place: {
      label: "Leipzig, Sachsen",
      city: "Leipzig",
      state: "SN",
      point: { lat: 51.3397, lon: 12.3731 },
    },
    name: { en: "Leipzig", de: "Leipzig" },
  },
  dresden: {
    place: {
      label: "Dresden, Sachsen",
      city: "Dresden",
      state: "SN",
      point: { lat: 51.0504, lon: 13.7373 },
    },
    name: { en: "Dresden", de: "Dresden" },
  },
  nuremberg: {
    place: {
      label: "Nürnberg, Bayern",
      city: "Nürnberg",
      state: "BY",
      point: { lat: 49.4521, lon: 11.0767 },
    },
    name: { en: "Nuremberg", de: "Nürnberg" },
  },
  hanover: {
    place: {
      label: "Hannover, Niedersachsen",
      city: "Hannover",
      state: "NI",
      point: { lat: 52.3759, lon: 9.732 },
    },
    name: { en: "Hanover", de: "Hannover" },
  },
  dortmund: {
    place: {
      label: "Dortmund, Nordrhein-Westfalen",
      city: "Dortmund",
      state: "NW",
      point: { lat: 51.5136, lon: 7.4653 },
    },
    name: { en: "Dortmund", de: "Dortmund" },
  },
  bremen: {
    place: {
      label: "Bremen",
      city: "Bremen",
      state: "HB",
      point: { lat: 53.0793, lon: 8.8017 },
    },
    name: { en: "Bremen", de: "Bremen" },
  },
  mannheim: {
    place: {
      label: "Mannheim, Baden-Württemberg",
      city: "Mannheim",
      state: "BW",
      point: { lat: 49.4875, lon: 8.466 },
    },
    name: { en: "Mannheim", de: "Mannheim" },
  },
} as const satisfies Record<string, PresetCityDefinition>;

type PresetCityKey = keyof typeof CITIES;

function createPresetBase(
  originKey: PresetCityKey,
  destinationKey: PresetCityKey,
  fallbackAutobahnIds: readonly string[],
): TripRoutePresetBase {
  return {
    slug: `${originKey}-${destinationKey}`,
    origin: CITIES[originKey].place,
    destination: CITIES[destinationKey].place,
    originName: CITIES[originKey].name,
    destinationName: CITIES[destinationKey].name,
    fallbackAutobahnIds: Object.freeze([...fallbackAutobahnIds]),
  };
}

function defineFeaturedPreset(
  id: TripPresetKey,
  originKey: PresetCityKey,
  destinationKey: PresetCityKey,
  fallbackAutobahnIds: readonly string[],
): FeaturedTripRoutePreset {
  return {
    ...createPresetBase(originKey, destinationKey, fallbackAutobahnIds),
    id,
    featured: true,
  };
}

function definePreset(
  originKey: PresetCityKey,
  destinationKey: PresetCityKey,
  fallbackAutobahnIds: readonly string[],
): StandardTripRoutePreset {
  return {
    ...createPresetBase(originKey, destinationKey, fallbackAutobahnIds),
    featured: false,
  };
}

export const FEATURED_ROUTE_PRESETS: readonly FeaturedTripRoutePreset[] = Object.freeze([
  defineFeaturedPreset("munichHamburg", "munich", "hamburg", ["A9", "A3", "A7"]),
  defineFeaturedPreset("frankfurtCologne", "frankfurt", "cologne", ["A3"]),
  defineFeaturedPreset("berlinMunich", "berlin", "munich", ["A9"]),
]);

export const GERMAN_ROUTE_PRESETS: readonly TripRoutePreset[] = Object.freeze([
  ...FEATURED_ROUTE_PRESETS,
  definePreset("berlin", "hamburg", ["A24", "A1"]),
  definePreset("berlin", "frankfurt", ["A9", "A4", "A5"]),
  definePreset("berlin", "cologne", ["A2", "A1"]),
  definePreset("berlin", "dresden", ["A13", "A4"]),
  definePreset("berlin", "leipzig", ["A9"]),
  definePreset("berlin", "hanover", ["A2"]),
  definePreset("munich", "frankfurt", ["A9", "A3"]),
  definePreset("munich", "stuttgart", ["A8"]),
  definePreset("munich", "nuremberg", ["A9"]),
  definePreset("munich", "cologne", ["A9", "A3"]),
  definePreset("frankfurt", "stuttgart", ["A5", "A8"]),
  definePreset("frankfurt", "hamburg", ["A5", "A7"]),
  definePreset("frankfurt", "nuremberg", ["A3"]),
  definePreset("frankfurt", "dusseldorf", ["A3"]),
  definePreset("frankfurt", "mannheim", ["A67", "A6"]),
  definePreset("hamburg", "cologne", ["A1"]),
  definePreset("hamburg", "hanover", ["A7"]),
  definePreset("hamburg", "bremen", ["A1"]),
  definePreset("hamburg", "dortmund", ["A1"]),
  definePreset("cologne", "stuttgart", ["A3", "A67", "A6", "A81"]),
  definePreset("cologne", "dortmund", ["A1"]),
  definePreset("cologne", "dusseldorf", ["A57", "A46"]),
  definePreset("dusseldorf", "berlin", ["A2"]),
  definePreset("stuttgart", "nuremberg", ["A81", "A6"]),
  definePreset("leipzig", "dresden", ["A14", "A4"]),
]);

const PRESET_BY_SLUG: ReadonlyMap<string, TripRoutePreset> = new Map(
  GERMAN_ROUTE_PRESETS.map((preset) => [preset.slug, preset]),
);

export function listTripPresets(): readonly TripRoutePreset[] {
  return GERMAN_ROUTE_PRESETS;
}

export function getTripPresetBySlug(slug: string): TripRoutePreset | undefined {
  const normalized = slug.trim().toLowerCase();
  if (normalized.length === 0) {
    return undefined;
  }
  return PRESET_BY_SLUG.get(normalized);
}

function decodeSlugParam(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export function resolveTripPresetSlug(rawSlugParam: string): TripPresetSlugResolution {
  const decoded = decodeSlugParam(rawSlugParam);
  if (decoded === undefined || decoded.length === 0) {
    return { status: "not_found" };
  }

  const preset = PRESET_BY_SLUG.get(decoded.toLowerCase());
  if (preset === undefined) {
    return { status: "not_found" };
  }

  if (rawSlugParam !== preset.slug) {
    return {
      status: "redirect",
      canonicalSlug: preset.slug,
    };
  }

  return {
    status: "valid",
    preset,
  };
}

export function buildFallbackTripRoute(
  preset: TripRoutePreset,
  departureIso: string,
): RouteContext {
  const statesCrossed: BundeslandCode[] = [];
  for (const state of [preset.origin.state, preset.destination.state]) {
    if (state !== undefined && !statesCrossed.includes(state)) {
      statesCrossed.push(state);
    }
  }

  const originWaypoint: RouteWaypoint = {
    point: preset.origin.point,
    distanceFromStartKm: 0,
    etaIso: departureIso,
    ...(preset.origin.state !== undefined ? { state: preset.origin.state } : {}),
  };
  const destinationWaypoint: RouteWaypoint = {
    point: preset.destination.point,
    distanceFromStartKm: 0,
    etaIso: departureIso,
    ...(preset.destination.state !== undefined ? { state: preset.destination.state } : {}),
  };

  return {
    mode: "trip",
    origin: preset.origin,
    destination: preset.destination,
    departureIso,
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: [...preset.fallbackAutobahnIds],
    waypoints: [originWaypoint, destinationWaypoint],
    statesCrossed,
  };
}
