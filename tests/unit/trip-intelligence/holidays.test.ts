import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import { getHolidayAdvisories, type BundeslandCode } from "@/modules/trip-intelligence";
import { HOLIDAY_FETCH_BUDGET_MS } from "@/modules/trip-intelligence/holidays";
import feiertageBy2026Fixture from "../../fixtures/holidays/feiertage-by-2026.json";
import feiertageBy2027Fixture from "../../fixtures/holidays/feiertage-by-2027.json";
import feiertageHe2026Fixture from "../../fixtures/holidays/feiertage-he-2026.json";
import schulferienBy2026Fixture from "../../fixtures/holidays/schulferien-by-2026.json";
import schulferienHe2026Fixture from "../../fixtures/holidays/schulferien-he-2026.json";
import { createHangingFetch, getRequestUrl, jsonResponse } from "../helpers/http";

function createHolidayRoute(overrides?: Partial<RouteContext>): RouteContext {
  return {
    mode: "trip",
    departureIso: "2026-05-15T08:00:00.000Z",
    distanceKm: 390,
    durationMinutes: 240,
    geometry: [
      { lat: 48.137, lon: 11.576 },
      { lat: 50.11, lon: 8.682 },
    ],
    autobahnIds: ["A9", "A3"],
    waypoints: [],
    statesCrossed: ["BY", "HE"],
    ...overrides,
  };
}

function createHolidayFetchMock() {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(getRequestUrl(input));

    if (url.origin === "https://feiertage-api.de" && url.pathname === "/api/") {
      const year = url.searchParams.get("jahr");
      const land = url.searchParams.get("nur_land");
      if (year === "2026" && land === "BY") {
        return jsonResponse(feiertageBy2026Fixture);
      }
      if (year === "2026" && land === "HE") {
        return jsonResponse(feiertageHe2026Fixture);
      }
      if (year === "2027" && land === "BY") {
        return jsonResponse(feiertageBy2027Fixture);
      }
    }

    if (url.origin === "https://www.mehr-schulferien.de") {
      if (url.pathname === "/api/v2.1/federal-states/bayern/periods") {
        return jsonResponse(schulferienBy2026Fixture);
      }
      if (url.pathname === "/api/v2.1/federal-states/hessen/periods") {
        return jsonResponse(schulferienHe2026Fixture);
      }
    }

    return new Response("Not Found", { status: 404, statusText: "Not Found" });
  });
}

describe("getHolidayAdvisories (feiertage-api.de + mehr-schulferien.de)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("short-circuits with zero fetch calls when route.statesCrossed is empty or contains only invalid runtime codes", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const emptyResult = await getHolidayAdvisories(
      createHolidayRoute({ mode: "corridor", statesCrossed: [] }),
    );
    expect(emptyResult).toEqual({ holidayAdvisories: [], degradedSources: [] });

    const invalidRuntimeStates = ["XX", ""] as unknown as BundeslandCode[];
    const invalidResult = await getHolidayAdvisories(
      createHolidayRoute({ statesCrossed: invalidRuntimeStates }),
    );
    expect(invalidResult).toEqual({ holidayAdvisories: [], degradedSources: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches public holidays and school vacations for unique valid crossed states with canonical URLs and scores school waves", async () => {
    const fetchMock = createHolidayFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    // 2026-08-05: BY Sommerferien start (2026-08-03) +2d -> high; HE Sommerferien end (2026-08-07) -2d -> high
    const statesWithInvalid = ["BY", "HE", "BY", "INVALID"] as unknown as BundeslandCode[];
    const result = await getHolidayAdvisories(
      createHolidayRoute({
        departureIso: "2026-08-05T09:00:00.000Z",
        statesCrossed: statesWithInvalid,
      }),
    );

    expect(result.degradedSources).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const calledUrls = fetchMock.mock.calls.map((c) => getRequestUrl(c[0])).sort();
    expect(calledUrls).toEqual([
      "https://feiertage-api.de/api/?jahr=2026&nur_land=BY",
      "https://feiertage-api.de/api/?jahr=2026&nur_land=HE",
      "https://www.mehr-schulferien.de/api/v2.1/federal-states/bayern/periods?start_date=2026-01-01&end_date=2026-12-31&type=vacation",
      "https://www.mehr-schulferien.de/api/v2.1/federal-states/hessen/periods?start_date=2026-01-01&end_date=2026-12-31&type=vacation",
    ]);

    expect(result.holidayAdvisories).toEqual([
      {
        state: "BY",
        kind: "school_vacation",
        name: "Sommerferien",
        startDate: "2026-08-03",
        endDate: "2026-09-14",
        congestionRisk: "high",
      },
      {
        state: "HE",
        kind: "school_vacation",
        name: "Sommerferien",
        startDate: "2026-06-29",
        endDate: "2026-08-07",
        congestionRisk: "high",
      },
    ]);
  });

  it("resolves Europe/Berlin local calendar dates and spans cross-year windows around New Year", async () => {
    const fetchMock = createHolidayFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    // 2026-10-02T22:30:00.000Z is 2026-10-03 00:30 CEST in Germany -> Tag der Deutschen Einheit (Sat -> high)
    // Also HE Herbstferien starts 2026-10-05 (-2d -> high)
    const cestMidnightResult = await getHolidayAdvisories(
      createHolidayRoute({
        departureIso: "2026-10-02T22:30:00.000Z",
        statesCrossed: ["BY", "HE"],
      }),
    );
    expect(cestMidnightResult.degradedSources).toEqual([]);
    expect(cestMidnightResult.holidayAdvisories).toEqual([
      {
        state: "HE",
        kind: "school_vacation",
        name: "Herbstferien",
        startDate: "2026-10-05",
        endDate: "2026-10-17",
        congestionRisk: "high",
      },
      {
        state: "BY",
        kind: "public_holiday",
        name: "Tag der Deutschen Einheit",
        startDate: "2026-10-03",
        endDate: "2026-10-03",
        congestionRisk: "high",
      },
      {
        state: "HE",
        kind: "public_holiday",
        name: "Tag der Deutschen Einheit",
        startDate: "2026-10-03",
        endDate: "2026-10-03",
        congestionRisk: "high",
      },
    ]);

    // 2026-12-31T23:30:00.000Z is 2027-01-01 00:30 CET -> Neujahrstag (Fri 2027-01-01 -> high)
    clearHttpCache();
    fetchMock.mockClear();
    const newYearResult = await getHolidayAdvisories(
      createHolidayRoute({
        departureIso: "2026-12-31T23:30:00.000Z",
        statesCrossed: ["BY"],
      }),
    );

    const newYearUrls = fetchMock.mock.calls.map((c) => getRequestUrl(c[0])).sort();
    expect(newYearUrls).toEqual([
      "https://feiertage-api.de/api/?jahr=2026&nur_land=BY",
      "https://feiertage-api.de/api/?jahr=2027&nur_land=BY",
      "https://www.mehr-schulferien.de/api/v2.1/federal-states/bayern/periods?start_date=2026-01-01&end_date=2027-12-31&type=vacation",
    ]);
    expect(newYearResult.degradedSources).toEqual([]);
    expect(newYearResult.holidayAdvisories).toEqual([
      {
        state: "BY",
        kind: "public_holiday",
        name: "Neujahrstag",
        startDate: "2027-01-01",
        endDate: "2027-01-01",
        congestionRisk: "high",
      },
      {
        state: "BY",
        kind: "school_vacation",
        name: "Weihnachtsferien",
        startDate: "2026-12-24",
        endDate: "2027-01-08",
        congestionRisk: "moderate",
      },
    ]);
  });

  it("caches feiertage-api.de and mehr-schulferien.de responses for 24 hours (86400s) and refetches after TTL expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-15T08:00:00.000Z"));

    const fetchMock = createHolidayFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const route = createHolidayRoute({
      departureIso: "2026-05-15T08:00:00.000Z",
      statesCrossed: ["BY"],
    });

    await getHolidayAdvisories(route);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(86_399_000);
    await getHolidayAdvisories(route);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1_000);
    await getHolidayAdvisories(route);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds total multi-state hang latency within HOLIDAY_FETCH_BUDGET_MS without leaking timers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-15T08:00:00.000Z"));

    const hangingFetch = vi.fn<typeof fetch>(createHangingFetch());
    vi.stubGlobal("fetch", hangingFetch);

    // 7 states -> 14 fetch jobs (> concurrency 6 -> 3 waves without a shared budget = 24s)
    const route = createHolidayRoute({
      departureIso: "2026-05-15T08:00:00.000Z",
      statesCrossed: ["BY", "BW", "HE", "TH", "NI", "HH", "SH"],
    });

    const startedAt = Date.now();
    const promise = getHolidayAdvisories(route);
    await vi.advanceTimersByTimeAsync(HOLIDAY_FETCH_BUDGET_MS);
    const result = await promise;
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThanOrEqual(HOLIDAY_FETCH_BUDGET_MS);
    expect(vi.getTimerCount()).toBe(0);
    expect(result).toEqual({
      holidayAdvisories: [],
      degradedSources: ["holidays"],
    });
  });

  it("degrades gracefully with 'holidays' on HTTP 500, 8s timeout, and filters out non-vacation records without caching failures", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-15T08:00:00.000Z"));

    const baseMock = createHolidayFetchMock();
    let failFeiertage = true;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (failFeiertage && url.includes("feiertage-api.de") && url.includes("nur_land=BY")) {
        return createHangingFetch()(input, init);
      }
      if (failFeiertage && url.includes("feiertage-api.de") && url.includes("nur_land=HE")) {
        return Promise.resolve(new Response("Upstream error", { status: 500 }));
      }
      if (url.includes("mehr-schulferien.de/api/v2.1/federal-states/bayern/periods")) {
        return Promise.resolve(
          jsonResponse({
            data: [
              {
                id: 1,
                starts_on: "2026-05-14",
                ends_on: "2026-05-14",
                name: "Christi Himmelfahrt",
                type: "public_holiday",
                is_school_vacation: false,
                is_public_holiday: true,
              },
              {
                id: 4,
                starts_on: "2026-05-15",
                ends_on: "2026-05-15",
                name: "Sonderfrei",
                type: "special",
              },
              {
                id: 5,
                starts_on: "2026-05-15",
                ends_on: "2026-05-15",
                name: "Flagged Public Holiday",
                is_public_holiday: true,
              },
              {
                id: 2,
                starts_on: "2026-05-14",
                ends_on: "2026-05-24",
                name: "Pfingstferien",
                type: "school_vacation",
                is_school_vacation: true,
                is_public_holiday: false,
              },
              {
                id: 3,
                starts_on: "2026-02-30",
                ends_on: "2026-03-05",
                name: "Ungültig",
                type: "school_vacation",
                is_school_vacation: true,
              },
            ],
          }),
        );
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createHolidayRoute({
      departureIso: "2026-05-15T08:00:00.000Z",
      statesCrossed: ["BY", "HE"],
    });

    const firstPromise = getHolidayAdvisories(route);
    await vi.advanceTimersByTimeAsync(DEFAULT_HTTP_TIMEOUT_MS);
    const firstResult = await firstPromise;

    expect(vi.getTimerCount()).toBe(0);
    expect(firstResult.degradedSources).toEqual(["holidays"]);
    // Healthy Bayern school vacation still returned; non-vacation & invalid Feb 30 filtered out
    expect(firstResult.holidayAdvisories).toEqual([
      {
        state: "BY",
        kind: "school_vacation",
        name: "Pfingstferien",
        startDate: "2026-05-14",
        endDate: "2026-05-24",
        congestionRisk: "high",
      },
    ]);

    // Failures were not cached -> immediate retry recovers fully
    failFeiertage = false;
    const retryResult = await getHolidayAdvisories(route);
    expect(retryResult.degradedSources).toEqual([]);
    expect(
      retryResult.holidayAdvisories.some((a) => a.kind === "bridge_day_window" && a.state === "BY"),
    ).toBe(true);
    expect(
      retryResult.holidayAdvisories.some((a) => a.kind === "bridge_day_window" && a.state === "HE"),
    ).toBe(true);
  });

  it("reports 'holidays' degraded on malformed feiertage/schulferien payloads including all-malformed non-empty data arrays without caching failures", async () => {
    const baseMock = createHolidayFetchMock();
    let returnFeiertageErrorObject = true;
    let returnMalformedSchulferienItems = true;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (returnMalformedSchulferienItems && url.includes("mehr-schulferien.de")) {
        return Promise.resolve(jsonResponse({ data: [{ unexpected: "schema-drift" }] }));
      }
      if (returnFeiertageErrorObject && url.includes("feiertage-api.de")) {
        return Promise.resolve(jsonResponse({ error: "service temporarily unavailable" }));
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createHolidayRoute({
      departureIso: "2026-08-05T09:00:00.000Z",
      statesCrossed: ["BY"],
    });

    const bothMalformed = await getHolidayAdvisories(route);
    expect(bothMalformed.degradedSources).toEqual(["holidays"]);
    expect(bothMalformed.holidayAdvisories).toEqual([]);

    // Neither malformed payload was cached -> immediate retry recovers both providers cleanly
    returnFeiertageErrorObject = false;
    returnMalformedSchulferienItems = false;
    const recovered = await getHolidayAdvisories(route);
    expect(recovered.degradedSources).toEqual([]);
    expect(recovered.holidayAdvisories).toEqual([
      {
        state: "BY",
        kind: "school_vacation",
        name: "Sommerferien",
        startDate: "2026-08-03",
        endDate: "2026-09-14",
        congestionRisk: "high",
      },
    ]);
  });

  it("falls back safely to the current Europe/Berlin date when route.departureIso is invalid or a non-existent calendar date", async () => {
    vi.useFakeTimers();
    // 2026-05-15T08:00:00Z -> Christi Himmelfahrt Brückentag in BY
    vi.setSystemTime(new Date("2026-05-15T08:00:00.000Z"));

    const fetchMock = createHolidayFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const invalidResult = await getHolidayAdvisories(
      createHolidayRoute({
        departureIso: "not-a-date",
        statesCrossed: ["BY"],
      }),
    );
    expect(invalidResult.degradedSources).toEqual([]);
    expect(invalidResult.holidayAdvisories).toEqual([
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Christi Himmelfahrt",
        startDate: "2026-05-14",
        endDate: "2026-05-15",
        congestionRisk: "high",
      },
    ]);

    // Non-existent calendar date (2026-02-30) must NOT silently roll over to 2026-03-02 in V8
    clearHttpCache();
    const rolledOverResult = await getHolidayAdvisories(
      createHolidayRoute({
        departureIso: "2026-02-30T10:00:00.000Z",
        statesCrossed: ["BY"],
      }),
    );
    expect(rolledOverResult.degradedSources).toEqual([]);
    expect(rolledOverResult.holidayAdvisories).toEqual([
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Christi Himmelfahrt",
        startDate: "2026-05-14",
        endDate: "2026-05-15",
        congestionRisk: "high",
      },
    ]);
  });
});
