import { test as base, expect, type Page, type Route } from "@playwright/test";
import { OPENFREEMAP_POSITRON_STYLE_URL } from "@/components/map-geometry";
import { normalizeAutobahnId, VEHICLE_FUEL_TYPES, type VehicleFuelType } from "@/lib/domain";
import type { GeoPoint } from "@/lib/geo";
import { isTripPlanResponse } from "@/lib/trip-api";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { TripPlanRequest, TripPlanResponse } from "@/types/trip-plan";

const OPENFREEMAP_STYLE_URL = new URL(OPENFREEMAP_POSITRON_STYLE_URL);
const OPENFREEMAP_ORIGIN = OPENFREEMAP_STYLE_URL.origin;
const OPENFREEMAP_STYLE_PATHNAME = OPENFREEMAP_STYLE_URL.pathname;

const DEFAULT_ALLOWED_LOCAL_ORIGINS: ReadonlySet<string> = new Set([
  "http://127.0.0.1:3000",
  "http://localhost:3000",
]);

const HYDRATION_MISMATCH_PATTERN =
  /hydration|did not match|didn't match|server rendered|client rendered|text content does not match|hydrating/i;

const VEHICLE_FUEL_TYPE_SET: ReadonlySet<string> = new Set(VEHICLE_FUEL_TYPES);

const PLACE_SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "München, Bayern": ["munich", "muenchen"],
  "Köln, Nordrhein-Westfalen": ["cologne", "koeln"],
  "Würzburg, Bayern": ["wuerzburg"],
};

const runtimeHealthByPage = new WeakMap<Page, RuntimeHealthGuard>();

export const LOCAL_MAPLIBRE_STYLE = {
  version: 8,
  name: "Autobahn E2E Local Stub",
  sources: {},
  layers: [
    {
      id: "background",
      type: "background",
      paint: {
        "background-color": "#f6f6f6",
      },
    },
  ],
} as const;

export const E2E_ROADS_CATALOG: readonly string[] = [
  "A1",
  "A2",
  "A3",
  "A5",
  "A7",
  "A8",
  "A9",
  "A66",
];

const FRANKFURT_PLACE: PlaceSuggestion = {
  label: "Frankfurt am Main, Hessen",
  city: "Frankfurt am Main",
  postcode: "60311",
  state: "HE",
  point: { lat: 50.1109, lon: 8.6821 },
};

const WUERZBURG_PLACE: PlaceSuggestion = {
  label: "Würzburg, Bayern",
  city: "Würzburg",
  postcode: "97070",
  state: "BY",
  point: { lat: 49.7913, lon: 9.9534 },
};

export const E2E_PLACES: readonly PlaceSuggestion[] = [
  FRANKFURT_PLACE,
  WUERZBURG_PLACE,
  {
    label: "München, Bayern",
    city: "München",
    postcode: "80331",
    state: "BY",
    point: { lat: 48.1372, lon: 11.5755 },
  },
  {
    label: "Hamburg, Hamburg",
    city: "Hamburg",
    postcode: "20095",
    state: "HH",
    point: { lat: 53.5511, lon: 9.9937 },
  },
  {
    label: "Köln, Nordrhein-Westfalen",
    city: "Köln",
    postcode: "50667",
    state: "NW",
    point: { lat: 50.9375, lon: 6.9603 },
  },
  {
    label: "Berlin, Berlin",
    city: "Berlin",
    postcode: "10115",
    state: "BE",
    point: { lat: 52.52, lon: 13.405 },
  },
];

export const DEFAULT_E2E_DEPARTURE_ISO = "2026-11-15T09:30:00.000Z";

function isVehicleFuelType(value: unknown): value is VehicleFuelType {
  return typeof value === "string" && VEHICLE_FUEL_TYPE_SET.has(value);
}

function resolvePlaceByPoint(
  point: GeoPoint | undefined,
  fallback: PlaceSuggestion,
): PlaceSuggestion {
  if (!point) {
    return fallback;
  }
  const matched = E2E_PLACES.find(
    (place) =>
      Math.abs(place.point.lat - point.lat) < 0.05 && Math.abs(place.point.lon - point.lon) < 0.05,
  );
  if (matched) {
    return { ...matched, point };
  }
  return { ...fallback, point };
}

function normalizeSearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replaceAll("ü", "u")
    .replaceAll("ö", "o")
    .replaceAll("ä", "a")
    .replaceAll("ß", "ss");
}

function filterPlacesForQuery(query: string): PlaceSuggestion[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [];
  }
  const asciiNormalized = normalizeSearchText(query);

  return E2E_PLACES.filter((place) => {
    const aliases = PLACE_SEARCH_ALIASES[place.label] ?? [];
    const haystack =
      `${place.label} ${place.city ?? ""} ${place.postcode ?? ""} ${aliases.join(" ")}`.toLowerCase();
    const asciiHaystack = normalizeSearchText(haystack);
    return haystack.includes(normalized) || asciiHaystack.includes(asciiNormalized);
  });
}

function parseTripRequestPayload(raw: unknown): TripPlanRequest | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const origin = record.origin;
  const destination = record.destination;
  const departureIso = record.departureIso;
  const vehicleType = record.vehicleType;

  if (
    typeof origin !== "object" ||
    origin === null ||
    typeof (origin as Record<string, unknown>).lat !== "number" ||
    typeof (origin as Record<string, unknown>).lon !== "number" ||
    typeof destination !== "object" ||
    destination === null ||
    typeof (destination as Record<string, unknown>).lat !== "number" ||
    typeof (destination as Record<string, unknown>).lon !== "number" ||
    typeof departureIso !== "string" ||
    !isVehicleFuelType(vehicleType)
  ) {
    return null;
  }

  return {
    origin: {
      lat: (origin as { lat: number }).lat,
      lon: (origin as { lon: number }).lon,
    },
    destination: {
      lat: (destination as { lat: number }).lat,
      lon: (destination as { lon: number }).lon,
    },
    departureIso,
    vehicleType,
  };
}

export function buildTripPlanFixture(request?: Partial<TripPlanRequest>): TripPlanResponse {
  const vehicleType: VehicleFuelType =
    request?.vehicleType && isVehicleFuelType(request.vehicleType) ? request.vehicleType : "e10";
  const departureIso = request?.departureIso ?? DEFAULT_E2E_DEPARTURE_ISO;
  const origin = resolvePlaceByPoint(request?.origin, FRANKFURT_PLACE);
  const destination = resolvePlaceByPoint(request?.destination, WUERZBURG_PLACE);

  const response: TripPlanResponse = {
    route: {
      mode: "trip",
      origin,
      destination,
      departureIso,
      distanceKm: 118,
      durationMinutes: 95,
      geometry: [
        { lat: 50.1109, lon: 8.6821 },
        { lat: 50.05, lon: 8.75 },
        { lat: 50.015, lon: 8.862 },
        { lat: 49.96, lon: 9.151 },
        { lat: 49.9, lon: 9.41 },
        { lat: 49.852, lon: 9.548 },
        { lat: 49.7913, lon: 9.9534 },
      ],
      autobahnIds: ["A3", "A66"],
      waypoints: [
        {
          point: { lat: 50.05, lon: 8.75 },
          distanceFromStartKm: 18,
          etaIso: "2026-11-15T09:45:00.000Z",
          state: "HE",
        },
        {
          point: { lat: 49.9, lon: 9.41 },
          distanceFromStartKm: 74,
          etaIso: "2026-11-15T10:35:00.000Z",
          state: "BY",
        },
      ],
      statesCrossed: ["HE", "BY"],
    },
    autobahn: {
      roadsQueried: ["A3", "A66"],
      closures: [
        {
          id: "closure-a3-seligenstadt",
          roadId: "A3",
          kind: "closure",
          title: "A3 Frankfurt -> Würzburg: Full closure at Seligenstadt",
          subtitle: "Between Hanau and Seligenstädter Dreieck",
          description: ["All lanes closed due to bridge inspection. Follow diversion U42."],
          point: { lat: 50.015, lon: 8.862 },
          isBlocked: true,
          startTimestamp: "2026-11-15T08:00:00.000Z",
          extent: "km 186 - km 189",
          distanceToRouteKm: 0.2,
        },
      ],
      warnings: [
        {
          id: "warning-a3-spessart",
          roadId: "A3",
          kind: "warning",
          title: "A3 Spessart: Slow-moving traffic",
          subtitle: "Rohrbrunn to Marktheidenfeld",
          description: ["4 km queue reported on uphill gradient."],
          point: { lat: 49.9, lon: 9.41 },
          isBlocked: false,
          startTimestamp: "2026-11-15T09:15:00.000Z",
          extent: "4 km",
          distanceToRouteKm: 0.4,
        },
      ],
      roadworks: [
        {
          id: "roadwork-a3-aschaffenburg",
          roadId: "A3",
          kind: "roadwork",
          title: "A3 Aschaffenburg-Ost: Bridge rehabilitation",
          subtitle: "Narrowed lanes, 80 km/h speed limit",
          description: ["Two narrowed lanes open in both directions."],
          point: { lat: 49.96, lon: 9.151 },
          isBlocked: false,
          startTimestamp: "2026-11-10T06:00:00.000Z",
          extent: "6.5 km",
          distanceToRouteKm: 0.3,
        },
        {
          id: "roadwork-a3-marktheidenfeld",
          roadId: "A3",
          kind: "roadwork",
          title: "A3 Marktheidenfeld: Surface renewal",
          subtitle: "Right lane closed overnight",
          description: ["Expect minor merging delays near exit 65."],
          point: { lat: 49.852, lon: 9.548 },
          isBlocked: false,
          startTimestamp: "2026-11-14T20:00:00.000Z",
          extent: "3.2 km",
          distanceToRouteKm: 0.5,
        },
      ],
      parking: [
        {
          id: "parking-a3-spessart-sued",
          roadId: "A3",
          kind: "parking",
          title: "Rastanlage Spessart Süd",
          subtitle: "Lorry and car rest area",
          description: ["Restrooms and EV chargers available."],
          point: { lat: 49.895, lon: 9.43 },
          isBlocked: false,
          distanceToRouteKm: 0.2,
        },
      ],
      evStations: [
        {
          id: "ev-a3-spessart-hpc",
          roadId: "A3",
          kind: "ev_charging",
          title: "Ionity Raststätte Spessart Süd",
          subtitle: "6× CCS 350 kW",
          description: ["24/7 ultra-fast charging hub directly off A3."],
          point: { lat: 49.896, lon: 9.432 },
          isBlocked: false,
          maxPowerKw: 350,
          distanceToRouteKm: 0.3,
        },
      ],
      degradedSources: [],
    },
    intelligence: {
      weatherAlongRoute: [
        {
          waypointIndex: 0,
          point: { lat: 50.05, lon: 8.75 },
          etaIso: "2026-11-15T09:45:00.000Z",
          temperatureC: 7.5,
          precipitationMm: 6.2,
          windSpeedKmh: 42,
          visibilityM: 3500,
          condition: "rain",
          icon: "rain",
          hazards: ["heavy_rain"],
        },
        {
          waypointIndex: 1,
          point: { lat: 49.9, lon: 9.41 },
          etaIso: "2026-11-15T10:35:00.000Z",
          temperatureC: 6.0,
          precipitationMm: 0.2,
          windSpeedKmh: 24,
          visibilityM: 9000,
          condition: "cloudy",
          icon: "cloudy",
          hazards: [],
        },
      ],
      alerts: [
        {
          id: "dwd-a3-heavy-rain",
          source: "dwd",
          severity: "severe",
          headline: "Official DWD warning of heavy rainfall in Lower Franconia",
          description: "Localized aquaplaning risk expected along the A3 corridor.",
          effectiveIso: "2026-11-15T08:00:00.000Z",
          expiresIso: "2026-11-15T14:00:00.000Z",
          state: "BY",
        },
        {
          id: "nina-he-civil-advisory",
          source: "nina_mowas",
          severity: "moderate",
          headline: "NINA smoke advisory near Hanau industrial park",
          description: "Keep vehicle windows closed and ventilation switched to recirculation.",
          effectiveIso: "2026-11-15T08:30:00.000Z",
          expiresIso: "2026-11-15T12:30:00.000Z",
          state: "HE",
        },
      ],
      holidayAdvisories: [
        {
          state: "BY",
          kind: "school_vacation",
          name: "Herbstferien Bayern",
          startDate: "2026-11-09",
          endDate: "2026-11-15",
          congestionRisk: "moderate",
        },
      ],
      summary: {
        overallRisk: "high",
        reasons: ["closures_active", "alert_severe", "weather_heavy_rain", "holiday_school_mid"],
      },
      degradedSources: [],
    },
    stops:
      vehicleType === "ev"
        ? {
            vehicleType: "ev",
            isDemoPrices: false,
            fuelStops: [],
            evStops: [
              {
                id: "ev-a3-spessart-hpc",
                roadId: "A3",
                title: "Ionity Raststätte Spessart Süd",
                subtitle: "6× CCS 350 kW",
                description: ["24/7 ultra-fast charging hub directly off A3."],
                point: { lat: 49.896, lon: 9.432 },
                maxPowerKw: 350,
                distanceFromRouteKm: 0.3,
                routeProgressKm: 74,
              },
            ],
            degradedSources: [],
          }
        : {
            vehicleType,
            isDemoPrices: true,
            routeAveragePriceEur: 1.759,
            fuelStops: [
              {
                id: "fuel-a3-wertheim",
                name: "Autohof Wertheim",
                brand: "ARAL",
                street: "Almosenberg 2",
                place: "Wertheim",
                postCode: "97877",
                point: { lat: 49.776, lon: 9.575 },
                priceEur: 1.699,
                fuelType: vehicleType,
                isOpen: true,
                distanceFromRouteKm: 1.4,
                routeProgressKm: 82,
                savingsVsRouteAvgCents: 6,
              },
              {
                id: "fuel-a3-aschaffenburg",
                name: "Tankstelle Aschaffenburg-Ost",
                brand: "Shell",
                street: "Würzburger Str. 48",
                place: "Aschaffenburg",
                postCode: "63743",
                point: { lat: 49.956, lon: 9.168 },
                priceEur: 1.789,
                fuelType: vehicleType,
                isOpen: false,
                distanceFromRouteKm: 2.1,
                routeProgressKm: 45,
              },
            ],
            evStops: [],
            degradedSources: [],
          },
    degradedSources: [],
  };

  if (!isTripPlanResponse(response)) {
    throw new Error("E2E trip fixture failed TripPlanResponse schema validation.");
  }

  return response;
}

export function buildCorridorPlanFixture(
  rawRoadId: string,
  options?: { readonly departureIso?: string; readonly vehicleType?: VehicleFuelType },
): TripPlanResponse {
  const roadId = normalizeAutobahnId(rawRoadId) ?? "A3";
  const vehicleType: VehicleFuelType =
    options?.vehicleType && isVehicleFuelType(options.vehicleType) ? options.vehicleType : "ev";
  const departureIso = options?.departureIso ?? DEFAULT_E2E_DEPARTURE_ISO;

  const corridorGeometry: GeoPoint[] = [
    { lat: 50.9375, lon: 6.9603 },
    { lat: 50.1109, lon: 8.6821 },
    { lat: 49.7913, lon: 9.9534 },
  ];

  const response: TripPlanResponse = {
    route: {
      mode: "corridor",
      departureIso,
      distanceKm: 0,
      durationMinutes: 0,
      geometry: corridorGeometry,
      geometrySegments: [corridorGeometry],
      autobahnIds: [roadId],
      waypoints: [
        {
          point: { lat: 50.1109, lon: 8.6821 },
          distanceFromStartKm: 0,
          etaIso: departureIso,
          state: "HE",
        },
      ],
      statesCrossed: ["NW", "HE", "BY"],
    },
    autobahn: {
      roadsQueried: [roadId],
      closures: [
        {
          id: `corridor-${roadId.toLowerCase()}-closure-1`,
          roadId,
          kind: "closure",
          title: `${roadId} Köln -> Frankfurt: Exit ramp closed at Bad Honnef`,
          subtitle: "Detour signed via Linz",
          description: ["Resurfacing works in progress."],
          point: { lat: 50.642, lon: 7.265 },
          isBlocked: true,
          startTimestamp: "2026-11-15T07:00:00.000Z",
          extent: "1.2 km",
          distanceToRouteKm: 0,
        },
      ],
      warnings: [
        {
          id: `corridor-${roadId.toLowerCase()}-warning-1`,
          roadId,
          kind: "warning",
          title: `${roadId} Limburg: Heavy congestion northbound`,
          subtitle: "Delay approximately 15 minutes",
          description: ["Dense weekend return traffic."],
          point: { lat: 50.388, lon: 8.062 },
          isBlocked: false,
          startTimestamp: "2026-11-15T09:10:00.000Z",
          distanceToRouteKm: 0,
        },
      ],
      roadworks: [
        {
          id: `corridor-${roadId.toLowerCase()}-roadwork-1`,
          roadId,
          kind: "roadwork",
          title: `${roadId} Medenbach: Lane reduction`,
          subtitle: "80 km/h construction zone",
          description: ["Barrier maintenance on right shoulder."],
          point: { lat: 50.118, lon: 8.332 },
          isBlocked: false,
          startTimestamp: "2026-11-12T05:00:00.000Z",
          extent: "3.8 km",
          distanceToRouteKm: 0,
        },
      ],
      parking: [],
      evStations: [
        {
          id: `corridor-${roadId.toLowerCase()}-ev-1`,
          roadId,
          kind: "ev_charging",
          title: `Fastned ${roadId} Limburg-Süd`,
          subtitle: "8× CCS 300 kW",
          description: ["Covered drive-through ultra-fast chargers.", "Direct motorway access."],
          point: { lat: 50.376, lon: 8.081 },
          isBlocked: false,
          maxPowerKw: 300,
          distanceToRouteKm: 0.4,
        },
      ],
      degradedSources: [],
    },
    intelligence: {
      weatherAlongRoute: [
        {
          waypointIndex: 0,
          point: { lat: 50.1109, lon: 8.6821 },
          etaIso: departureIso,
          temperatureC: 9.0,
          precipitationMm: 0,
          windSpeedKmh: 18,
          visibilityM: 10_000,
          condition: "cloudy",
          icon: "cloudy",
          hazards: [],
        },
      ],
      alerts: [
        {
          id: `corridor-${roadId.toLowerCase()}-dwd-alert`,
          source: "dwd",
          severity: "moderate",
          headline: `Wind gusts advisory along ${roadId}`,
          description: "Gusts up to 60 km/h on exposed viaducts.",
          effectiveIso: "2026-11-15T08:00:00.000Z",
          expiresIso: "2026-11-15T16:00:00.000Z",
          state: "HE",
        },
        {
          id: `corridor-${roadId.toLowerCase()}-nina-alert`,
          source: "nina_mowas",
          severity: "minor",
          headline: `NINA traffic advisory near ${roadId} Siegburg`,
          description: "Expect temporary emergency vehicle access lane closures.",
          effectiveIso: "2026-11-15T08:30:00.000Z",
          expiresIso: "2026-11-15T13:00:00.000Z",
          state: "NW",
        },
      ],
      holidayAdvisories: [
        {
          state: "HE",
          kind: "public_holiday",
          name: "Regional travel advisory",
          startDate: "2026-11-15",
          endDate: "2026-11-15",
          congestionRisk: "moderate",
        },
      ],
      summary: {
        overallRisk: "moderate",
        reasons: ["closures_active", "roadworks_active", "warnings_active"],
      },
      degradedSources: [],
    },
    stops:
      vehicleType === "ev"
        ? {
            vehicleType: "ev",
            isDemoPrices: false,
            fuelStops: [],
            evStops: [
              {
                id: `corridor-${roadId.toLowerCase()}-ev-1`,
                roadId,
                title: `Fastned ${roadId} Limburg-Süd`,
                subtitle: "8× CCS 300 kW",
                description: [
                  "Covered drive-through ultra-fast chargers.",
                  "Direct motorway access.",
                ],
                point: { lat: 50.376, lon: 8.081 },
                maxPowerKw: 300,
                distanceFromRouteKm: 0.4,
                routeProgressKm: 0,
              },
            ],
            degradedSources: [],
          }
        : {
            vehicleType,
            isDemoPrices: true,
            routeAveragePriceEur: 1.749,
            fuelStops: [
              {
                id: `corridor-${roadId.toLowerCase()}-fuel-1`,
                name: `Rasthof ${roadId} Limburg`,
                brand: "JET",
                street: "An der Autobahn 1",
                place: "Limburg an der Lahn",
                postCode: "65549",
                point: { lat: 50.381, lon: 8.075 },
                priceEur: 1.689,
                fuelType: vehicleType,
                isOpen: true,
                distanceFromRouteKm: 0.8,
                routeProgressKm: 0,
                savingsVsRouteAvgCents: 6,
              },
            ],
            evStops: [],
            degradedSources: [],
          },
    degradedSources: [],
  };

  if (!isTripPlanResponse(response)) {
    throw new Error("E2E corridor fixture failed TripPlanResponse schema validation.");
  }

  return response;
}

export interface CapturedGeocodeRequest {
  readonly query: string;
  readonly lang: string | null;
}

export interface CapturedCorridorRequest {
  readonly roadId: string;
  readonly departureIso: string | null;
  readonly vehicleType: string | null;
}

export interface E2EApiRecorder {
  readonly geocodeRequests: CapturedGeocodeRequest[];
  readonly roadsRequests: number;
  readonly tripRequests: TripPlanRequest[];
  readonly corridorRequests: CapturedCorridorRequest[];
  readonly mapStyleRequests: string[];
  readonly unexpectedExternalRequests: string[];
  setTripResponseOverride: (
    factory: ((request: TripPlanRequest) => TripPlanResponse) | null,
  ) => void;
  setCorridorResponseOverride: (
    factory:
      | ((
          roadId: string,
          params: { departureIso?: string; vehicleType?: VehicleFuelType },
        ) => TripPlanResponse)
      | null,
  ) => void;
}

export interface RuntimeHealthGuard {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly hydrationWarnings: string[];
  readonly unexpectedExternalRequests: string[];
  assertClean: () => void;
}

function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({
    status,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify(body),
  });
}

export async function installOfflineE2EHarness(
  page: Page,
  baseURL?: string,
): Promise<{
  readonly api: E2EApiRecorder;
  readonly health: RuntimeHealthGuard;
}> {
  const allowedLocalOrigins = new Set(DEFAULT_ALLOWED_LOCAL_ORIGINS);
  if (baseURL) {
    try {
      allowedLocalOrigins.add(new URL(baseURL).origin);
    } catch {
      // Ignore invalid baseURL values; defaults remain active.
    }
  }

  const geocodeRequests: CapturedGeocodeRequest[] = [];
  const tripRequests: TripPlanRequest[] = [];
  const corridorRequests: CapturedCorridorRequest[] = [];
  const mapStyleRequests: string[] = [];
  const unexpectedExternalRequests: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const hydrationWarnings: string[] = [];
  let roadsRequests = 0;

  let tripResponseOverride: ((request: TripPlanRequest) => TripPlanResponse) | null = null;
  let corridorResponseOverride:
    | ((
        roadId: string,
        params: { departureIso?: string; vehicleType?: VehicleFuelType },
      ) => TripPlanResponse)
    | null = null;

  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  page.on("console", (msg) => {
    const type = msg.type();
    const text = msg.text();
    if (type === "error") {
      consoleErrors.push(text);
    }
    if ((type === "error" || type === "warning") && HYDRATION_MISMATCH_PATTERN.test(text)) {
      hydrationWarnings.push(text);
    }
  });

  const context = page.context();
  await context.route("**/*", async (route) => {
    const request = route.request();
    const rawUrl = request.url();

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      await route.continue();
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      await route.continue();
      return;
    }

    if (parsedUrl.origin === OPENFREEMAP_ORIGIN) {
      mapStyleRequests.push(rawUrl);
      if (parsedUrl.pathname === OPENFREEMAP_STYLE_PATHNAME) {
        await fulfillJson(route, LOCAL_MAPLIBRE_STYLE);
        return;
      }
      unexpectedExternalRequests.push(`${request.method()} ${rawUrl}`);
      await route.abort("blockedbyclient");
      return;
    }

    if (!allowedLocalOrigins.has(parsedUrl.origin)) {
      unexpectedExternalRequests.push(`${request.method()} ${rawUrl}`);
      await route.abort("blockedbyclient");
      return;
    }

    const { pathname } = parsedUrl;

    if (pathname === "/api/geocode" && request.method() === "GET") {
      const query = parsedUrl.searchParams.get("q") ?? "";
      const lang = parsedUrl.searchParams.get("lang");
      geocodeRequests.push({ query, lang });
      await fulfillJson(route, filterPlacesForQuery(query));
      return;
    }

    if (pathname === "/api/roads" && request.method() === "GET") {
      roadsRequests += 1;
      await fulfillJson(route, E2E_ROADS_CATALOG);
      return;
    }

    if (pathname === "/api/trip" && request.method() === "POST") {
      let rawBody: unknown = null;
      try {
        rawBody = request.postDataJSON();
      } catch {
        rawBody = null;
      }
      const parsedBody = parseTripRequestPayload(rawBody);
      if (!parsedBody) {
        await fulfillJson(
          route,
          { error: { code: "VALIDATION_ERROR", message: "Invalid trip request payload." } },
          400,
        );
        return;
      }
      tripRequests.push(parsedBody);
      const responseBody = tripResponseOverride
        ? tripResponseOverride(parsedBody)
        : buildTripPlanFixture(parsedBody);
      await fulfillJson(route, responseBody);
      return;
    }

    if (pathname.startsWith("/api/corridor/") && request.method() === "GET") {
      const roadId = decodeURIComponent(pathname.slice("/api/corridor/".length));
      const departureIso = parsedUrl.searchParams.get("departureIso");
      const rawVehicle = parsedUrl.searchParams.get("vehicleType");
      const vehicleType = rawVehicle && isVehicleFuelType(rawVehicle) ? rawVehicle : undefined;
      corridorRequests.push({ roadId, departureIso, vehicleType: rawVehicle });
      const responseBody = corridorResponseOverride
        ? corridorResponseOverride(roadId, {
            departureIso: departureIso ?? undefined,
            vehicleType,
          })
        : buildCorridorPlanFixture(roadId, {
            departureIso: departureIso ?? undefined,
            vehicleType,
          });
      await fulfillJson(route, responseBody);
      return;
    }

    if (pathname.startsWith("/api/")) {
      unexpectedExternalRequests.push(`${request.method()} ${rawUrl}`);
      await route.abort("blockedbyclient");
      return;
    }

    await route.continue();
  });

  const api: E2EApiRecorder = {
    geocodeRequests,
    get roadsRequests() {
      return roadsRequests;
    },
    tripRequests,
    corridorRequests,
    mapStyleRequests,
    unexpectedExternalRequests,
    setTripResponseOverride(factory) {
      tripResponseOverride = factory;
    },
    setCorridorResponseOverride(factory) {
      corridorResponseOverride = factory;
    },
  };

  const health: RuntimeHealthGuard = {
    consoleErrors,
    pageErrors,
    hydrationWarnings,
    unexpectedExternalRequests,
    assertClean() {
      expect(unexpectedExternalRequests, "No unexpected external HTTP requests").toEqual([]);
      expect(pageErrors, "No uncaught runtime page errors").toEqual([]);
      expect(consoleErrors, "No console errors").toEqual([]);
      expect(hydrationWarnings, "No React hydration mismatch warnings").toEqual([]);
    },
  };

  return { api, health };
}

interface E2EFixtures {
  readonly offlineApi: E2EApiRecorder;
  readonly runtimeHealth: RuntimeHealthGuard;
}

export const test = base.extend<E2EFixtures>({
  offlineApi: [
    async ({ page, baseURL }, provideFixture) => {
      const { api, health } = await installOfflineE2EHarness(page, baseURL);
      runtimeHealthByPage.set(page, health);
      await provideFixture(api);
      health.assertClean();
    },
    { auto: true },
  ],
  runtimeHealth: async ({ page, offlineApi: _offlineApi }, provideFixture) => {
    void _offlineApi;
    const health = runtimeHealthByPage.get(page);
    if (!health) {
      throw new Error("Offline E2E harness was not initialized before runtimeHealth fixture.");
    }
    await provideFixture(health);
  },
});

export { expect };
