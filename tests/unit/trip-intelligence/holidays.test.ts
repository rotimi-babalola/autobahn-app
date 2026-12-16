import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache, DEFAULT_HTTP_TIMEOUT_MS } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import { evaluateHolidayAdvisories, getHolidayAdvisories } from "@/modules/trip-intelligence";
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

describe("evaluateHolidayAdvisories (pure Reisewelle scoring)", () => {
  it("scores public holidays on the departure date as high on long-weekend/clustered days and moderate on isolated mid-week days", () => {
    // 2026-05-01 is Friday (long-weekend wave -> high)
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-01",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Tag der Arbeit", date: "2026-05-01" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "public_holiday",
        name: "Tag der Arbeit",
        startDate: "2026-05-01",
        endDate: "2026-05-01",
        congestionRisk: "high",
      },
    ]);

    // 2026-11-18 is Wednesday (isolated mid-week holiday -> moderate)
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-18",
        states: [
          {
            state: "SN",
            publicHolidays: [{ name: "Buß- und Bettag", date: "2026-11-18" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "SN",
        kind: "public_holiday",
        name: "Buß- und Bettag",
        startDate: "2026-11-18",
        endDate: "2026-11-18",
        congestionRisk: "moderate",
      },
    ]);

    // Adjacent mid-week holiday cluster (Wed + Thu -> high)
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-18",
        states: [
          {
            state: "BY",
            publicHolidays: [
              { name: "Feiertag A", date: "2026-11-18" },
              { name: "Feiertag B", date: "2026-11-19" },
            ],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "public_holiday",
        name: "Feiertag A",
        startDate: "2026-11-18",
        endDate: "2026-11-18",
        congestionRisk: "high",
      },
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Feiertag B",
        startDate: "2026-11-18",
        endDate: "2026-11-19",
        congestionRisk: "moderate",
      },
    ]);
  });

  it("detects classic Brückentag and long-weekend ±1 day windows as high, mid-week ±1 day as moderate, and excludes ±2 days", () => {
    // Thu Christi Himmelfahrt (2026-05-14) + Fri departure (2026-05-15) -> classic Brückentag high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-15",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Christi Himmelfahrt", date: "2026-05-14" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Christi Himmelfahrt",
        startDate: "2026-05-14",
        endDate: "2026-05-15",
        congestionRisk: "high",
      },
    ]);

    // Tue Heilige Drei Könige (2026-01-06) + Mon departure (2026-01-05) -> classic Brückentag high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-01-05",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Heilige Drei Könige", date: "2026-01-06" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Heilige Drei Könige",
        startDate: "2026-01-05",
        endDate: "2026-01-06",
        congestionRisk: "high",
      },
    ]);

    // Fri Karfreitag (2026-04-03) + Thu departure (2026-04-02) -> outbound long-weekend rush high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-04-02",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Karfreitag", date: "2026-04-03" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "HE",
        kind: "bridge_day_window",
        name: "Karfreitag",
        startDate: "2026-04-02",
        endDate: "2026-04-03",
        congestionRisk: "high",
      },
    ]);

    // Mon Pfingstmontag (2026-05-25) + Sun departure (2026-05-24) -> high; Tue departure (2026-05-26) -> moderate
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-24",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Pfingstmontag", date: "2026-05-25" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("high");

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-26",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Pfingstmontag", date: "2026-05-25" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("moderate");

    // Wed holiday (2026-11-18) + Tue departure (2026-11-17) -> moderate; Mon departure (2026-11-16, -2d) -> excluded
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-17",
        states: [
          {
            state: "SN",
            publicHolidays: [{ name: "Buß- und Bettag", date: "2026-11-18" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "SN",
        kind: "bridge_day_window",
        name: "Buß- und Bettag",
        startDate: "2026-11-17",
        endDate: "2026-11-18",
        congestionRisk: "moderate",
      },
    ]);

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-16",
        states: [
          {
            state: "SN",
            publicHolidays: [{ name: "Buß- und Bettag", date: "2026-11-18" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("scores school vacation ±2 day start/end changeover windows as high, mid-vacation as moderate, and excludes ±3 days outside", () => {
    const sommerferien = [{ name: "Sommerferien", startDate: "2026-08-03", endDate: "2026-09-14" }];
    const score = (departureDate: string) =>
      evaluateHolidayAdvisories({
        departureDate,
        states: [{ state: "BY", publicHolidays: [], schoolVacations: sommerferien }],
      });

    // Outside start (-3d) and outside end (+3d) -> empty
    expect(score("2026-07-31")).toEqual([]);
    expect(score("2026-09-17")).toEqual([]);

    // Start transition window: -2d, 0d, +2d -> high
    expect(score("2026-08-01")[0]?.congestionRisk).toBe("high");
    expect(score("2026-08-03")[0]?.congestionRisk).toBe("high");
    expect(score("2026-08-05")[0]?.congestionRisk).toBe("high");

    // Mid-vacation: start + 3d through end - 3d -> moderate
    expect(score("2026-08-06")).toEqual([
      {
        state: "BY",
        kind: "school_vacation",
        name: "Sommerferien",
        startDate: "2026-08-03",
        endDate: "2026-09-14",
        congestionRisk: "moderate",
      },
    ]);
    expect(score("2026-09-11")[0]?.congestionRisk).toBe("moderate");

    // End transition window: -2d, 0d, +2d -> high
    expect(score("2026-09-12")[0]?.congestionRisk).toBe("high");
    expect(score("2026-09-14")[0]?.congestionRisk).toBe("high");
    expect(score("2026-09-16")[0]?.congestionRisk).toBe("high");
  });

  it("deduplicates matching advisories and sorts deterministically by congestionRisk, kind, state, startDate, and name", () => {
    const result = evaluateHolidayAdvisories({
      departureDate: "2026-10-03",
      states: [
        {
          state: "HE",
          publicHolidays: [{ name: "Tag der Deutschen Einheit", date: "2026-10-03" }],
          schoolVacations: [
            { name: "Herbstferien", startDate: "2026-10-05", endDate: "2026-10-17" },
            { name: "Herbstferien", startDate: "2026-10-05", endDate: "2026-10-17" },
          ],
        },
        {
          state: "BY",
          publicHolidays: [{ name: "Tag der Deutschen Einheit", date: "2026-10-03" }],
          schoolVacations: [
            { name: "Mid Vacation", startDate: "2026-09-20", endDate: "2026-10-20" },
          ],
        },
      ],
    });

    expect(result).toEqual([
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
      {
        state: "BY",
        kind: "school_vacation",
        name: "Mid Vacation",
        startDate: "2026-09-20",
        endDate: "2026-10-20",
        congestionRisk: "moderate",
      },
    ]);
  });

  it("ignores invalid departure dates and malformed holiday/vacation entries safely", () => {
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-02-30",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Neujahrstag", date: "2026-01-01" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([]);

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-01",
        states: [
          {
            state: "BY",
            publicHolidays: [
              { name: "   ", date: "2026-05-01" },
              { name: "Bad Date", date: "2026-02-30" },
            ],
            schoolVacations: [
              { name: "Inverted", startDate: "2026-05-10", endDate: "2026-05-01" },
              { name: "", startDate: "2026-05-01", endDate: "2026-05-05" },
            ],
          },
        ],
      }),
    ).toEqual([]);
  });
});

describe("getHolidayAdvisories (feiertage-api.de + mehr-schulferien.de)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("short-circuits with zero fetch calls when route.statesCrossed is empty", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const result = await getHolidayAdvisories(
      createHolidayRoute({ mode: "corridor", statesCrossed: [] }),
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ holidayAdvisories: [], degradedSources: [] });
  });

  it("fetches public holidays and school vacations for unique crossed states with canonical URLs and scores Brückentag and school waves", async () => {
    const fetchMock = createHolidayFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    // 2026-08-05: BY Sommerferien start (2026-08-03) +2d -> high; HE Sommerferien end (2026-08-07) -2d -> high
    const result = await getHolidayAdvisories(
      createHolidayRoute({
        departureIso: "2026-08-05T09:00:00.000Z",
        statesCrossed: ["BY", "HE", "BY"],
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
    // Window [2026-12-31..2027-01-02] queries both 2026 and 2027 for feiertage-api.de
    // and 2026-01-01..2027-12-31 for mehr-schulferien.de (Weihnachtsferien mid-vacation -> moderate)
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

  it("degrades gracefully with 'holidays' on HTTP 500, 8s timeout, invalid schema, and ignores non-vacation records without caching failures", async () => {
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
              },
              {
                id: 2,
                starts_on: "2026-05-14",
                ends_on: "2026-05-24",
                name: "Pfingstferien",
                type: "school_vacation",
                is_school_vacation: true,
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
    // Healthy Bayern school vacation still returned; non-vacation public_holiday & invalid Feb 30 filtered out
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

  it("reports 'holidays' degraded on malformed JSON, non-empty error objects from feiertage-api.de, or invalid schulferien envelopes without caching failures", async () => {
    const baseMock = createHolidayFetchMock();
    let returnFeiertageErrorObject = true;

    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = getRequestUrl(input);
      if (url.includes("mehr-schulferien.de")) {
        return Promise.resolve(jsonResponse({ unexpected: [] }));
      }
      if (returnFeiertageErrorObject && url.includes("feiertage-api.de")) {
        return Promise.resolve(jsonResponse({ error: "service temporarily unavailable" }));
      }
      return baseMock(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);

    const route = createHolidayRoute({
      departureIso: "2026-05-15T08:00:00.000Z",
      statesCrossed: ["BY"],
    });

    const bothMalformed = await getHolidayAdvisories(route);
    expect(bothMalformed.degradedSources).toEqual(["holidays"]);
    expect(bothMalformed.holidayAdvisories).toEqual([]);

    // Error object from feiertage-api.de was NOT cached -> recovers on retry while schulferien stays degraded
    returnFeiertageErrorObject = false;
    const recoveredFeiertage = await getHolidayAdvisories(route);
    expect(recoveredFeiertage.degradedSources).toEqual(["holidays"]);
    expect(recoveredFeiertage.holidayAdvisories).toEqual([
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
