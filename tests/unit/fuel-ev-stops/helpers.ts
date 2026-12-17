import type { AutobahnFeedResult, AutobahnItem } from "@/modules/autobahn-feed";
import type { RouteContext } from "@/modules/route-engine";

export const DEMO_TANKERKOENIG_KEY = "00000000-0000-0000-0000-000000000002";

export const A3_ROUTE_GEOMETRY = [
  { lat: 50.05, lon: 8.57 },
  { lat: 50.01, lon: 8.86 },
  { lat: 49.99, lon: 9.15 },
  { lat: 49.85, lon: 9.55 },
  { lat: 49.76, lon: 9.95 },
];

export function createA3TripRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 105,
    durationMinutes: 70,
    geometry: A3_ROUTE_GEOMETRY,
    autobahnIds: ["A3"],
    waypoints: [
      { point: A3_ROUTE_GEOMETRY[0], distanceFromStartKm: 0, etaIso: "2026-04-15T10:00:00.000Z" },
      {
        point: A3_ROUTE_GEOMETRY[2],
        distanceFromStartKm: 42.1,
        etaIso: "2026-04-15T10:28:00.000Z",
      },
      { point: A3_ROUTE_GEOMETRY[4], distanceFromStartKm: 105, etaIso: "2026-04-15T11:10:00.000Z" },
    ],
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

export function createLongTripRoute(overrides?: Partial<RouteContext>): RouteContext {
  const geometry = [
    { lat: 50.1, lon: 8.6 },
    { lat: 49.9, lon: 9.0 },
    { lat: 49.6, lon: 9.5 },
    { lat: 49.2, lon: 10.1 },
    { lat: 48.8, lon: 10.7 },
    { lat: 48.3, lon: 11.4 },
    { lat: 48.14, lon: 11.58 },
  ];

  return {
    mode: "trip",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 400,
    durationMinutes: 240,
    geometry,
    autobahnIds: ["A3", "A9"],
    waypoints: [
      { point: geometry[0], distanceFromStartKm: 0, etaIso: "2026-04-15T10:00:00.000Z" },
      { point: geometry[1], distanceFromStartKm: 60, etaIso: "2026-04-15T10:36:00.000Z" },
      { point: geometry[2], distanceFromStartKm: 110, etaIso: "2026-04-15T11:06:00.000Z" },
      { point: geometry[3], distanceFromStartKm: 195, etaIso: "2026-04-15T11:57:00.000Z" },
      { point: geometry[4], distanceFromStartKm: 295, etaIso: "2026-04-15T12:57:00.000Z" },
      { point: geometry[5], distanceFromStartKm: 360, etaIso: "2026-04-15T13:36:00.000Z" },
      { point: geometry[6], distanceFromStartKm: 400, etaIso: "2026-04-15T14:00:00.000Z" },
    ],
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

export function createCorridorRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "corridor",
    departureIso: "2026-04-15T10:00:00.000Z",
    distanceKm: 0,
    durationMinutes: 0,
    geometry: [],
    autobahnIds: ["A3"],
    waypoints: [],
    statesCrossed: [],
    ...overrides,
  };
}

export function createAutobahnFeed(evStations: AutobahnItem[] = []): AutobahnFeedResult {
  return {
    roadsQueried: ["A3"],
    roadworks: [],
    closures: [],
    warnings: [],
    webcams: [],
    parking: [],
    evStations,
    degradedSources: [],
  };
}

export function createEvStation(overrides: Partial<AutobahnItem> & { id: string }): AutobahnItem {
  return {
    roadId: "A3",
    kind: "ev_charging",
    title: "Raststätte",
    description: ["CCS 150 kW"],
    point: { lat: 50.01, lon: 8.86 },
    isBlocked: false,
    ...overrides,
  };
}

export interface RawStationFixture {
  id: string;
  name: string;
  brand: string;
  street: string;
  houseNumber?: string | number;
  place: string;
  postCode: string | number;
  lat: number;
  lng: number;
  price: number;
  isOpen: boolean;
}

export function createTankerkoenigStation(
  overrides: Partial<RawStationFixture> & { id: string },
): RawStationFixture {
  return {
    name: "Station",
    brand: "JET",
    street: "Hauptstr.",
    place: "Frankfurt",
    postCode: "60311",
    lat: 49.99,
    lng: 9.15,
    price: 1.7,
    isOpen: true,
    ...overrides,
  };
}
