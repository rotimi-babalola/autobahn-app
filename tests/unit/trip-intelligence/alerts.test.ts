import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { RouteContext, RouteWaypoint } from "@/modules/route-engine";
import { getOfficialAlerts, getRouteWeather } from "@/modules/trip-intelligence";
import {
  MAX_NINA_GEOJSON_CANDIDATES,
  NINA_GEOJSON_BUDGET_MS,
} from "@/modules/trip-intelligence/nina-alerts";
import brightskyAlertsFixture from "../../fixtures/weather-alerts/brightsky-alerts-dwd.json";
import brightskyWeatherFixture from "../../fixtures/weather-alerts/brightsky-weather-hourly.json";
import ninaLhpFixture from "../../fixtures/weather-alerts/nina-lhp-mapdata.json";
import ninaMowasFixture from "../../fixtures/weather-alerts/nina-mowas-mapdata.json";
import ninaPoliceFixture from "../../fixtures/weather-alerts/nina-police-mapdata.json";
import ninaWarningFarFixture from "../../fixtures/weather-alerts/nina-warning-far-same-state.geojson.json";
import ninaWarningNearFixture from "../../fixtures/weather-alerts/nina-warning-near-route.geojson.json";
import ninaWarningOnRouteFixture from "../../fixtures/weather-alerts/nina-warning-on-route.geojson.json";
import { createHangingFetch, jsonResponse } from "../helpers/http";

function getRequestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

const A3_FRANKFURT_WUERZBURG_WAYPOINTS: RouteWaypoint[] = [
  {
    point: { lat: 50.05, lon: 8.57 },
    distanceFromStartKm: 0,
    etaIso: "2026-11-15T22:00:00.000Z",
    state: "HE",
  },
  {
    point: { lat: 49.99, lon: 9.15 },
    distanceFromStartKm: 55,
    etaIso: "2026-11-15T22:35:00.000Z",
    state: "BY",
  },
  {
    point: { lat: 49.76, lon: 9.95 },
    distanceFromStartKm: 118,
    etaIso: "2026-11-15T23:15:00.000Z",
    state: "BY",
  },
];

function createA3AlertsRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-11-15T22:00:00.000Z",
    distanceKm: 118,
    durationMinutes: 75,
    geometry: A3_FRANKFURT_WUERZBURG_WAYPOINTS.map((wp) => wp.point),
    autobahnIds: ["A3"],
    waypoints: A3_FRANKFURT_WUERZBURG_WAYPOINTS,
    statesCrossed: ["HE", "BY"],
    ...overrides,
  };
}

function createAlertsFetchMock() {
  const geojsonById: Record<string, unknown> = {
    "mow.DE-BY-WUE-SE007-20261115-001": ninaWarningOnRouteFixture,
    "mow.DE-BY-PA-SE009-20261115-002": ninaWarningFarFixture,
    "mow.GENERIC-PROXIMITY-20261115-006": ninaWarningNearFixture,
    "lhp.DE-HE-MAIN-20261115-001": ninaWarningNearFixture,
    "pol.DE-BY-WUE-20261115-002": ninaWarningOnRouteFixture,
  };

  return vi.fn<typeof fetch>(async (input) => {
    const url = getRequestUrl(input);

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
      if (Object.hasOwn(geojsonById, id)) {
        return jsonResponse(geojsonById[id]);
      }
    }

    return new Response("Not Found", { status: 404, statusText: "Not Found" });
  });
}

describe("getOfficialAlerts (Bright Sky DWD + NINA MOWAS/LHP/Police)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("returns empty alerts with zero fetch calls when route has no waypoints, geometry, or statesCrossed", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(
      createA3AlertsRoute({ mode: "corridor", waypoints: [], geometry: [], statesCrossed: [] }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ alerts: [], degradedSources: [] });
  });

  it("fetches DWD and NINA alerts, selectively downloads GeoJSON only for state/proximity candidates, filters distant alerts, deduplicates, and sorts by severity", async () => {
    const fetchMock = createAlertsFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    expect(result.degradedSources).toEqual([]);

    const calledUrls = fetchMock.mock.calls.map((call) => getRequestUrl(call[0]));
    const geojsonUrls = calledUrls.filter((u) => u.includes("/api31/warnings/"));
    expect(geojsonUrls.sort()).toEqual([
      "https://warnung.bund.de/api31/warnings/lhp.DE-HE-MAIN-20261115-001.geojson",
      "https://warnung.bund.de/api31/warnings/mow.DE-BY-PA-SE009-20261115-002.geojson",
      "https://warnung.bund.de/api31/warnings/mow.DE-BY-WUE-SE007-20261115-001.geojson",
      "https://warnung.bund.de/api31/warnings/mow.GENERIC-PROXIMITY-20261115-006.geojson",
      "https://warnung.bund.de/api31/warnings/pol.DE-BY-WUE-20261115-002.geojson",
    ]);

    expect(
      result.alerts.map((a) => ({ id: a.id, source: a.source, severity: a.severity })),
    ).toEqual([
      { id: "mow.DE-BY-WUE-SE007-20261115-001", source: "nina_mowas", severity: "extreme" },
      {
        id: "2.49.0.0.276.0.DWD.PVW.1763240400000.severe-wind",
        source: "dwd",
        severity: "severe",
      },
      { id: "lhp.DE-HE-MAIN-20261115-001", source: "nina_lhp", severity: "severe" },
      { id: "mow.GENERIC-PROXIMITY-20261115-006", source: "nina_mowas", severity: "moderate" },
      { id: "pol.DE-BY-WUE-20261115-002", source: "nina_police", severity: "moderate" },
      {
        id: "2.49.0.0.276.0.DWD.PVW.1763240400000.minor-frost",
        source: "dwd",
        severity: "minor",
      },
    ]);

    expect(result.alerts[0]).toEqual({
      id: "mow.DE-BY-WUE-SE007-20261115-001",
      source: "nina_mowas",
      severity: "extreme",
      headline: "Gefahrenmeldung: Großbrand mit starker Rauchentwicklung nahe A3",
      description: "Sichtbehinderung durch dichten Rauch zwischen Aschaffenburg und Würzburg.",
      effectiveIso: "2026-11-15T20:00:00+01:00",
      expiresIso: "2026-11-16T08:00:00+01:00",
      state: "BY",
    });

    expect(result.alerts[1]).toEqual({
      id: "2.49.0.0.276.0.DWD.PVW.1763240400000.severe-wind",
      source: "dwd",
      severity: "severe",
      headline: "Amtliche WARNUNG vor STURMBÖEN",
      description: "Es treten Sturmböen mit Geschwindigkeiten bis 85 km/h auf.",
      effectiveIso: "2026-11-15T21:00:00+00:00",
      expiresIso: "2026-11-16T06:00:00+00:00",
      state: "HE",
    });
  });

  it("caches Bright Sky DWD alerts, NINA mapData feeds, and NINA warning GeoJSON for 3 minutes (180s)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const fetchMock = createAlertsFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const route = createA3AlertsRoute();
    await getOfficialAlerts(route);
    const initialCalls = fetchMock.mock.calls.length;
    expect(initialCalls).toBe(11);

    await vi.advanceTimersByTimeAsync(179_000);
    await getOfficialAlerts(route);
    expect(fetchMock).toHaveBeenCalledTimes(initialCalls);

    await vi.advanceTimersByTimeAsync(1_000);
    await getOfficialAlerts(route);
    expect(fetchMock).toHaveBeenCalledTimes(initialCalls * 2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("degrades gracefully when warnung.bund.de times out while still returning weather and DWD alerts", async () => {
    vi.useFakeTimers();

    const baseMock = createAlertsFetchMock();
    let failNina = true;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (failNina && url.startsWith("https://warnung.bund.de/")) {
        return createHangingFetch()(input, init);
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createA3AlertsRoute();
    const weatherPromise = getRouteWeather(route);
    const alertsPromise = getOfficialAlerts(route);

    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const [weatherResult, alertsResult] = await Promise.all([weatherPromise, alertsPromise]);

    expect(vi.getTimerCount()).toBe(0);
    expect(weatherResult.weatherAlongRoute).toHaveLength(3);
    expect(weatherResult.degradedSources).toEqual([]);
    expect(alertsResult.degradedSources).toEqual(["nina"]);
    expect(alertsResult.alerts.map((a) => a.source)).toEqual(["dwd", "dwd"]);

    failNina = false;
    const recoveredAlerts = await getOfficialAlerts(route);
    expect(recoveredAlerts.degradedSources).toEqual([]);
    expect(recoveredAlerts.alerts.some((a) => a.source === "nina_mowas")).toBe(true);
    expect(recoveredAlerts.alerts.some((a) => a.source === "nina_lhp")).toBe(true);
    expect(recoveredAlerts.alerts.some((a) => a.source === "nina_police")).toBe(true);
  });

  it("degrades gracefully when Bright Sky alerts fail while still returning NINA alerts", async () => {
    const baseMock = createAlertsFetchMock();
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    expect(result.degradedSources).toEqual(["brightsky"]);
    expect(result.alerts.every((a) => a.source !== "dwd")).toBe(true);
    expect(result.alerts.map((a) => a.id)).toEqual([
      "mow.DE-BY-WUE-SE007-20261115-001",
      "lhp.DE-HE-MAIN-20261115-001",
      "mow.GENERIC-PROXIMITY-20261115-006",
      "pol.DE-BY-WUE-20261115-002",
    ]);
  });

  it("matches state-only routes without geometry and tolerates individual GeoJSON parse failures", async () => {
    const baseMock = createAlertsFetchMock();
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.endsWith("mow.DE-BY-PA-SE009-20261115-002.geojson")) {
        return Promise.resolve(new Response("{broken json", { status: 200 }));
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const stateOnlyResult = await getOfficialAlerts(
      createA3AlertsRoute({
        waypoints: [],
        geometry: [],
        statesCrossed: ["HE"],
      }),
    );
    expect(stateOnlyResult.degradedSources).toEqual([]);
    expect(stateOnlyResult.alerts.map((a) => a.id)).toEqual(["lhp.DE-HE-MAIN-20261115-001"]);

    clearHttpCache();
    const partialGeoJsonResult = await getOfficialAlerts(createA3AlertsRoute());
    expect(partialGeoJsonResult.degradedSources).toEqual(["nina"]);
    expect(
      partialGeoJsonResult.alerts.some((a) => a.id === "mow.DE-BY-WUE-SE007-20261115-001"),
    ).toBe(true);
  });

  it("correctly classifies WARNCELLID, ARS, AGS, and ignores POSTCODE/unknown schemes without misclassifying Bavaria as Saarland", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return jsonResponse({ alerts: [] });
      }
      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return jsonResponse([
          // WARNCELLID 109663000 = Landkreis Würzburg (BY), starts with "10" -> must resolve to BY (NOT SL!)
          {
            id: "mow.WARNCELL-WUE-01",
            severity: "Severe",
            type: "Alert",
            i18nTitle: { de: "Unwetter Landkreis Würzburg" },
            geocode: [{ valueName: "WARNCELLID", value: "109663000" }],
          },
          // WARNCELLID 101001000 = Flensburg (SH) -> unrelated state, must be pre-filtered OUT
          {
            id: "mow.WARNCELL-SH-01",
            severity: "Extreme",
            type: "Alert",
            i18nTitle: { de: "Sturm Flensburg" },
            geocode: [{ valueName: "WARNCELLID", value: "101001000" }],
          },
          // POSTCODE 10115 (Berlin) must NOT be misclassified as AGS 10 (SL)
          {
            id: "mow.POSTCODE-GENERIC-01",
            severity: "Moderate",
            type: "Alert",
            i18nTitle: { de: "Meldung mit PLZ" },
            geocode: [{ valueName: "POSTCODE", value: "10115" }],
          },
          // Untagged 12-digit ARS 010010000000 (SH) -> unrelated state, pre-filtered OUT
          {
            id: "mow.ARS-SH-01",
            severity: "Extreme",
            type: "Alert",
            i18nTitle: { de: "Schleswig-Holstein via ARS" },
            geocode: [{ value: "010010000000" }],
          },
          // Non-actual NINA status ("Test") must be ignored
          {
            id: "mow.DE-BY-TEST-01",
            severity: "Extreme",
            type: "Alert",
            status: "Test",
            i18nTitle: { de: "NINA Testwarnung" },
          },
          // Path traversal ID must be rejected
          {
            id: "../traversal-bad",
            severity: "Extreme",
            type: "Alert",
            i18nTitle: { de: "Traversal attempt" },
          },
        ]);
      }
      if (url === "https://warnung.bund.de/api31/lhp/mapData.json") {
        return jsonResponse([]);
      }
      if (url === "https://warnung.bund.de/api31/police/mapData.json") {
        return jsonResponse([]);
      }
      if (url.endsWith("/mow.WARNCELL-WUE-01.geojson")) {
        return jsonResponse(ninaWarningOnRouteFixture);
      }
      if (url.endsWith("/mow.POSTCODE-GENERIC-01.geojson")) {
        return jsonResponse(ninaWarningNearFixture);
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    const calledUrls = fetchMock.mock.calls.map((c) => getRequestUrl(c[0]));
    expect(calledUrls.some((u) => u.includes("mow.WARNCELL-SH-01"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("mow.ARS-SH-01"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("mow.DE-BY-TEST-01"))).toBe(false);
    expect(calledUrls.some((u) => u.includes("traversal-bad"))).toBe(false);

    expect(result.degradedSources).toEqual([]);
    expect(result.alerts).toEqual([
      {
        id: "mow.WARNCELL-WUE-01",
        source: "nina_mowas",
        severity: "severe",
        headline: "Unwetter Landkreis Würzburg",
        description: "Sichtbehinderung durch dichten Rauch zwischen Aschaffenburg und Würzburg.",
        state: "BY",
      },
      {
        id: "mow.POSTCODE-GENERIC-01",
        source: "nina_mowas",
        severity: "moderate",
        headline: "Meldung mit PLZ",
        description: "Pegel steigt im Bereich Hanau / Aschaffenburg.",
      },
    ]);
  });

  it("caps NINA GeoJSON fanout to the highest-severity candidates and reports nina as degraded on truncation", async () => {
    const totalCandidates = MAX_NINA_GEOJSON_CANDIDATES + 5;
    const mapData = Array.from({ length: totalCandidates }, (_, i) => ({
      id: `mow.BULK-${String(i).padStart(3, "0")}`,
      severity: i < 5 ? "Minor" : "Severe",
      type: "Alert",
      i18nTitle: { de: `Meldung ${i}` },
    }));

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return jsonResponse({ alerts: [] });
      }
      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return jsonResponse(mapData);
      }
      if (url.endsWith("/mapData.json")) {
        return jsonResponse([]);
      }
      if (url.includes("/api31/warnings/")) {
        return jsonResponse(ninaWarningFarFixture);
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute({ statesCrossed: [] }));

    const geoCalls = fetchMock.mock.calls
      .map((c) => getRequestUrl(c[0]))
      .filter((u) => u.includes("/api31/warnings/"));

    expect(geoCalls).toHaveLength(MAX_NINA_GEOJSON_CANDIDATES);
    // All 5 low-priority "Minor" alerts (000..004) were dropped in favor of the 30 "Severe" alerts
    expect(geoCalls.some((u) => u.includes("mow.BULK-000"))).toBe(false);
    expect(result.degradedSources).toEqual(["nina"]);
  });

  it("enforces the shared NINA GeoJSON verification budget when warning requests hang", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const mapData = Array.from({ length: 12 }, (_, i) => ({
      id: `mow.DE-BY-SLOW-${i}`,
      severity: "Severe",
      type: "Alert",
      i18nTitle: { de: `Langsame Meldung ${i}` },
    }));

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return Promise.resolve(jsonResponse({ alerts: [] }));
      }
      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return Promise.resolve(jsonResponse(mapData));
      }
      if (url.endsWith("/mapData.json")) {
        return Promise.resolve(jsonResponse([]));
      }
      return createHangingFetch()(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const promise = getOfficialAlerts(createA3AlertsRoute());
    await vi.advanceTimersByTimeAsync(NINA_GEOJSON_BUDGET_MS);
    const result = await promise;

    expect(vi.getTimerCount()).toBe(0);
    expect(result.degradedSources).toEqual(["nina"]);
  });

  it("merges duplicate alerts across waypoints and feeds keeping higher severity and metadata", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = getRequestUrl(input);
      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        const lat = Number(new URL(url).searchParams.get("lat"));
        if (lat === A3_FRANKFURT_WUERZBURG_WAYPOINTS[0].point.lat) {
          return jsonResponse({
            alerts: [
              {
                alert_id: "dwd-merged",
                status: "actual",
                severity: "moderate",
                headline_de: "Warnung vor Wind",
              },
            ],
          });
        }
        return jsonResponse({
          alerts: [
            {
              alert_id: "dwd-merged",
              status: "actual",
              severity: "severe",
              headline_de: "Unwetterwarnung vor Orkanböen",
              description_de: "Orkanböen über 100 km/h",
            },
          ],
        });
      }
      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return jsonResponse([
          {
            id: "shared.DE-BY-DUP",
            severity: "Minor",
            type: "Alert",
            i18nTitle: { de: "Geteilte Warnung (MOWAS)" },
          },
        ]);
      }
      if (url === "https://warnung.bund.de/api31/lhp/mapData.json") {
        return jsonResponse([
          {
            id: "shared.DE-BY-DUP",
            severity: "Severe",
            type: "Alert",
            i18nTitle: { de: "Geteilte Hochwasserwarnung (LHP)" },
          },
        ]);
      }
      if (url === "https://warnung.bund.de/api31/police/mapData.json") {
        return jsonResponse([]);
      }
      if (url.endsWith("/shared.DE-BY-DUP.geojson")) {
        return jsonResponse(ninaWarningOnRouteFixture);
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(createA3AlertsRoute());

    expect(result.alerts).toEqual([
      {
        id: "dwd-merged",
        source: "dwd",
        severity: "severe",
        headline: "Unwetterwarnung vor Orkanböen",
        description: "Orkanböen über 100 km/h",
        state: "BY",
      },
      {
        id: "shared.DE-BY-DUP",
        source: "nina_lhp",
        severity: "severe",
        headline: "Geteilte Hochwasserwarnung (LHP)",
        description: "Sichtbehinderung durch dichten Rauch zwischen Aschaffenburg und Würzburg.",
        state: "BY",
      },
    ]);
  });

  it("skips invalid DWD waypoints without blaming brightsky and falls back to Date.now() when departureIso is invalid", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-15T22:00:00.000Z"));

    const fetchMock = createAlertsFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getOfficialAlerts(
      createA3AlertsRoute({
        departureIso: "not-a-date",
        waypoints: [
          {
            point: { lat: Number.NaN, lon: 9.0 },
            distanceFromStartKm: 0,
            etaIso: "2026-11-15T22:00:00.000Z",
          },
        ],
      }),
    );

    expect(result.degradedSources).toEqual([]);
    // Expired NINA alert (2026-11-15T12:00:00+01:00) was still filtered out via Date.now()
    expect(result.alerts.some((a) => a.id === "mow.DE-HE-F-SE005-20261114-005")).toBe(false);
  });

  it("supports explicit state names, avoids numeric-ID AGS false positives, falls back to crossed state on geometry-less GeoJSON, and caps GeoJSON concurrency at 6", async () => {
    let activeGeoRequests = 0;
    let peakGeoConcurrency = 0;
    const geoResolvers: Array<() => void> = [];

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = getRequestUrl(input);

      if (url.startsWith("https://api.brightsky.dev/alerts")) {
        return Promise.resolve(jsonResponse({ alerts: [] }));
      }
      if (url === "https://warnung.bund.de/api31/mowas/mapData.json") {
        return Promise.resolve(
          jsonResponse([
            {
              id: "mow.NAME-SH-01",
              severity: "Extreme",
              type: "Alert",
              region: "Schleswig-Holstein",
              i18nTitle: { de: "Sturmflut Nordsee" },
            },
            {
              id: "mow.NAME-BY-NOGEOM",
              severity: "Moderate",
              type: "Alert",
              area: "Freistaat Bayern",
              i18nTitle: { de: "Landesweite Bayern-Warnung ohne Geometrie" },
            },
            {
              id: "01-20261115-generic",
              severity: "Moderate",
              type: "Alert",
              i18nTitle: { de: "Numerische Meldungs-ID nahe Route" },
            },
            ...Array.from({ length: 7 }, (_, i) => ({
              id: `mow.DE-BY-CONC-${i}`,
              severity: "Minor",
              type: "Alert",
              i18nTitle: { de: `Parallele Warnung ${i}` },
            })),
          ]),
        );
      }
      if (url.endsWith("/mapData.json")) {
        return Promise.resolve(jsonResponse([]));
      }

      if (url.includes("/api31/warnings/")) {
        activeGeoRequests += 1;
        peakGeoConcurrency = Math.max(peakGeoConcurrency, activeGeoRequests);

        const body = url.endsWith("/mow.NAME-BY-NOGEOM.geojson")
          ? {
              type: "FeatureCollection",
              features: [{ type: "Feature", properties: {}, geometry: null }],
            }
          : url.endsWith("/01-20261115-generic.geojson")
            ? {
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: { geocode: [{ value: "064120000000" }] },
                    geometry: { type: "Point", coordinates: [8.6, 50.04] },
                  },
                ],
              }
            : ninaWarningFarFixture;

        return new Promise<Response>((resolve) => {
          geoResolvers.push(() => {
            activeGeoRequests -= 1;
            resolve(jsonResponse(body));
          });
        });
      }

      return Promise.resolve(new Response("Not Found", { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const routePromise = getOfficialAlerts(createA3AlertsRoute());

    await vi.waitFor(() => {
      expect(activeGeoRequests).toBe(6);
    });
    expect(peakGeoConcurrency).toBe(6);

    const expectedGeoCount = 9;
    let resolvedGeoCount = 0;
    while (resolvedGeoCount < expectedGeoCount) {
      await vi.waitFor(() => {
        expect(geoResolvers.length).toBeGreaterThan(0);
      });
      geoResolvers.shift()?.();
      resolvedGeoCount += 1;
    }

    const result = await routePromise;
    expect(peakGeoConcurrency).toBe(6);
    expect(activeGeoRequests).toBe(0);

    const calledUrls = fetchMock.mock.calls.map((c) => getRequestUrl(c[0]));
    expect(calledUrls.some((u) => u.includes("mow.NAME-SH-01"))).toBe(false);

    expect(
      result.alerts.map((a) => ({ id: a.id, source: a.source, severity: a.severity })),
    ).toEqual([
      { id: "01-20261115-generic", source: "nina_mowas", severity: "moderate" },
      { id: "mow.NAME-BY-NOGEOM", source: "nina_mowas", severity: "moderate" },
    ]);

    const stateOnlyResult = await getOfficialAlerts(
      createA3AlertsRoute({ waypoints: [], geometry: [], statesCrossed: ["HE"] }),
    );
    expect(stateOnlyResult.alerts.map((a) => ({ id: a.id, state: a.state }))).toEqual([
      { id: "01-20261115-generic", state: "HE" },
    ]);
  });
});
