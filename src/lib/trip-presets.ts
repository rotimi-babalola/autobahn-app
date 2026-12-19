import type { PlaceSuggestion } from "@/modules/route-engine/types";

export type TripPresetKey = "munichHamburg" | "frankfurtCologne" | "berlinMunich";

export interface TripRoutePreset {
  readonly id: TripPresetKey;
  readonly origin: PlaceSuggestion;
  readonly destination: PlaceSuggestion;
}

const MUNICH: PlaceSuggestion = {
  label: "München, Bayern",
  city: "München",
  state: "BY",
  point: { lat: 48.1351, lon: 11.582 },
};

const HAMBURG: PlaceSuggestion = {
  label: "Hamburg",
  city: "Hamburg",
  state: "HH",
  point: { lat: 53.5511, lon: 9.9937 },
};

const FRANKFURT: PlaceSuggestion = {
  label: "Frankfurt am Main, Hessen",
  city: "Frankfurt am Main",
  state: "HE",
  point: { lat: 50.1109, lon: 8.6821 },
};

const COLOGNE: PlaceSuggestion = {
  label: "Köln, Nordrhein-Westfalen",
  city: "Köln",
  state: "NW",
  point: { lat: 50.9375, lon: 6.9603 },
};

const BERLIN: PlaceSuggestion = {
  label: "Berlin",
  city: "Berlin",
  state: "BE",
  point: { lat: 52.52, lon: 13.405 },
};

export const GERMAN_ROUTE_PRESETS: readonly TripRoutePreset[] = [
  {
    id: "munichHamburg",
    origin: MUNICH,
    destination: HAMBURG,
  },
  {
    id: "frankfurtCologne",
    origin: FRANKFURT,
    destination: COLOGNE,
  },
  {
    id: "berlinMunich",
    origin: BERLIN,
    destination: MUNICH,
  },
];
