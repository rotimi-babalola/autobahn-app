import { expect, vi } from "vitest";
import type { TripPlanRequest } from "@/types/trip-plan";
import a3ClosureFixture from "../../fixtures/autobahn/a3-closure.json";
import a3EvFixture from "../../fixtures/autobahn/a3-electric-charging-station.json";
import a3ParkingFixture from "../../fixtures/autobahn/a3-parking-lorry.json";
import a3RoadworksFixture from "../../fixtures/autobahn/a3-roadworks.json";
import a3WarningFixture from "../../fixtures/autobahn/a3-warning.json";
import a3WebcamFixture from "../../fixtures/autobahn/a3-webcam.json";
import feiertageBy2026Fixture from "../../fixtures/holidays/feiertage-by-2026.json";
import feiertageHe2026Fixture from "../../fixtures/holidays/feiertage-he-2026.json";
import schulferienBy2026Fixture from "../../fixtures/holidays/schulferien-by-2026.json";
import schulferienHe2026Fixture from "../../fixtures/holidays/schulferien-he-2026.json";
import localities60311Fixture from "../../fixtures/openplz/localities-60311.json";
import reverseBayernFixture from "../../fixtures/photon/reverse-bayern.json";
import reverseMissingStateFixture from "../../fixtures/photon/reverse-missing-state-postcode.json";
import tankerkoenigFrankfurtFixture from "../../fixtures/tankerkoenig/list-a3-frankfurt.json";
import tankerkoenigWuerzburgFixture from "../../fixtures/tankerkoenig/list-a3-wuerzburg.json";
import brightskyAlertsFixture from "../../fixtures/weather-alerts/brightsky-alerts-dwd.json";
import brightskyWeatherFixture from "../../fixtures/weather-alerts/brightsky-weather-hourly.json";
import ninaLhpFixture from "../../fixtures/weather-alerts/nina-lhp-mapdata.json";
import ninaMowasFixture from "../../fixtures/weather-alerts/nina-mowas-mapdata.json";
import ninaPoliceFixture from "../../fixtures/weather-alerts/nina-police-mapdata.json";
import ninaWarningFarFixture from "../../fixtures/weather-alerts/nina-warning-far-same-state.geojson.json";
import ninaWarningNearFixture from "../../fixtures/weather-alerts/nina-warning-near-route.geojson.json";
import ninaWarningOnRouteFixture from "../../fixtures/weather-alerts/nina-warning-on-route.geojson.json";
import { getRequestUrl, jsonResponse } from "../helpers/http";

export const A3_ORIGIN = { lat: 50.05, lon: 8.57 };
export const A3_DESTINATION = { lat: 49.768, lon: 9.94 };
export const DEFAULT_TRIP_DEPARTURE_ISO = "2026-11-15T22:00:00Z";

const A3_OSRM_ROUTE_FIXTURE = {
  code: "Ok",
  routes: [
    {
      distance: 118_000,
      duration: 5_700,
      geometry: {
        type: "LineString",
        coordinates: [
          [8.57, 50.05],
          [8.75, 50.032],
          [8.862, 50.015],
          [9.151, 49.96],
          [9.41, 49.9],
          [9.548, 49.852],
          [9.94, 49.768],
        ],
      },
      legs: [
        {
          distance: 118_000,
          duration: 5_700,
          steps: [
            { distance: 4_000, duration: 300, name: "B 43", ref: "B 43" },
            { distance: 110_000, duration: 5_100, name: "Autobahn A3", ref: "A 3;E 41" },
            { distance: 4_000, duration: 300, name: "B 19", ref: "B 19" },
          ],
        },
      ],
    },
  ],
};

const CLEAR_WEATHER_RESPONSE = {
  weather: [
    {
      timestamp: "2026-11-15T22:00:00+00:00",
      temperature: 15,
      precipitation: 0,
      wind_speed: 10,
      visibility: 10_000,
      condition: "dry",
      icon: "clear-night",
    },
    {
      timestamp: "2026-11-15T23:00:00+00:00",
      temperature: 14,
      precipitation: 0,
      wind_speed: 12,
      visibility: 10_000,
      condition: "dry",
      icon: "clear-night",
    },
    {
      timestamp: "2026-11-16T00:00:00+00:00",
      temperature: 13,
      precipitation: 0,
      wind_speed: 10,
      visibility: 10_000,
      condition: "dry",
      icon: "clear-night",
    },
  ],
};

const NINA_GEOJSON_BY_ID: Readonly<Record<string, unknown>> = {
  "mow.DE-BY-WUE-SE007-20261115-001": ninaWarningOnRouteFixture,
  "mow.DE-BY-PA-SE009-20261115-002": ninaWarningFarFixture,
  "mow.GENERIC-PROXIMITY-20261115-006": ninaWarningNearFixture,
  "lhp.DE-HE-MAIN-20261115-001": ninaWarningNearFixture,
  "pol.DE-BY-WUE-20261115-002": ninaWarningOnRouteFixture,
};

export function createTripRequest(overrides?: Partial<TripPlanRequest>): Request {
  const payload: TripPlanRequest = {
    origin: A3_ORIGIN,
    destination: A3_DESTINATION,
    departureIso: DEFAULT_TRIP_DEPARTURE_ISO,
    vehicleType: "e10",
    ...overrides,
  };
  return new Request("http://localhost/api/trip", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function createFullTripFetchMock(
  override?: (url: string, init?: RequestInit) => Promise<Response> | undefined,
) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = getRequestUrl(input);
    if (override) {
      const custom = override(url, init);
      if (custom !== undefined) {
        return custom;
      }
    }

    if (url.startsWith("https://router.project-osrm.org/route/v1/driving/")) {
      return jsonResponse(A3_OSRM_ROUTE_FIXTURE);
    }
    if (url.startsWith("https://photon.komoot.io/reverse")) {
      const parsed = new URL(url);
      const lon = Number(parsed.searchParams.get("lon"));
      return jsonResponse(lon < 8.9 ? reverseMissingStateFixture : reverseBayernFixture);
    }
    if (url.startsWith("https://openplzapi.org/de/Localities")) {
      return jsonResponse(localities60311Fixture);
    }

    if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/roadworks") {
      return jsonResponse(a3RoadworksFixture);
    }
    if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/closure") {
      return jsonResponse(a3ClosureFixture);
    }
    if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/warning") {
      return jsonResponse(a3WarningFixture);
    }
    if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/webcam") {
      return jsonResponse(a3WebcamFixture);
    }
    if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/parking_lorry") {
      return jsonResponse(a3ParkingFixture);
    }
    if (url === "https://verkehr.autobahn.de/o/autobahn/A3/services/electric_charging_station") {
      return jsonResponse(a3EvFixture);
    }

    if (url.startsWith("https://api.brightsky.dev/weather")) {
      return jsonResponse(brightskyWeatherFixture);
    }
    if (url.startsWith("https://api.brightsky.dev/alerts")) {
      return jsonResponse(brightskyAlertsFixture);
    }
    if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
      return jsonResponse(ninaMowasFixture);
    }
    if (url === "https://warnung.bund.de/api31/lhp/mapData.json") {
      return jsonResponse(ninaLhpFixture);
    }
    if (url === "https://warnung.bund.de/api31/police/mapData.json") {
      return jsonResponse(ninaPoliceFixture);
    }

    const warningPrefix = "https://warnung.bund.de/api31/warnings/";
    if (url.startsWith(warningPrefix) && url.endsWith(".geojson")) {
      const id = decodeURIComponent(url.slice(warningPrefix.length, -".geojson".length));
      if (Object.hasOwn(NINA_GEOJSON_BY_ID, id)) {
        return jsonResponse(NINA_GEOJSON_BY_ID[id]);
      }
    }

    const parsed = new URL(url);
    if (parsed.origin === "https://feiertage-api.de" && parsed.pathname === "/api/") {
      const land = parsed.searchParams.get("nur_land");
      if (land === "BY") {
        return jsonResponse(feiertageBy2026Fixture);
      }
      if (land === "HE") {
        return jsonResponse(feiertageHe2026Fixture);
      }
    }
    if (parsed.origin === "https://www.mehr-schulferien.de") {
      if (parsed.pathname === "/api/v2.1/federal-states/bayern/periods") {
        return jsonResponse(schulferienBy2026Fixture);
      }
      if (parsed.pathname === "/api/v2.1/federal-states/hessen/periods") {
        return jsonResponse(schulferienHe2026Fixture);
      }
    }

    if (url.startsWith("https://creativecommons.tankerkoenig.de/json/list.php")) {
      const lng = Number(parsed.searchParams.get("lng"));
      return jsonResponse(lng < 9.2 ? tankerkoenigFrankfurtFixture : tankerkoenigWuerzburgFixture);
    }

    return new Response("Not Found", { status: 404, statusText: "Not Found" });
  });
}

export function createClearIntelligenceOverride(
  autobahnOverrides?: Readonly<Partial<Record<string, unknown>>>,
) {
  return (url: string): Promise<Response> | undefined => {
    if (autobahnOverrides) {
      for (const [service, payload] of Object.entries(autobahnOverrides)) {
        if (url === `https://verkehr.autobahn.de/o/autobahn/A3/services/${service}`) {
          return Promise.resolve(jsonResponse(payload));
        }
      }
    }
    if (url.startsWith("https://api.brightsky.dev/weather")) {
      return Promise.resolve(jsonResponse(CLEAR_WEATHER_RESPONSE));
    }
    if (url.startsWith("https://api.brightsky.dev/alerts")) {
      return Promise.resolve(jsonResponse({ alerts: [] }));
    }
    if (url.startsWith("https://warnung.bund.de/")) {
      return Promise.resolve(jsonResponse([]));
    }
    return undefined;
  };
}

export function assertHeadersExclude(response: Response, forbidden: string): void {
  response.headers.forEach((value, key) => {
    expect(key).not.toContain(forbidden);
    expect(value).not.toContain(forbidden);
  });
}
