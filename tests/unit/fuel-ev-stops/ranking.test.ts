import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearHttpCache } from "@/lib/http";
import { findRouteStops } from "@/modules/fuel-ev-stops";
import frankfurtFixture from "../../fixtures/tankerkoenig/list-a3-frankfurt.json";
import { jsonResponse } from "../helpers/http";
import {
  createA3TripRoute,
  createAutobahnFeed,
  createLongTripRoute,
  createTankerkoenigStation,
} from "./helpers";

describe("fuel-ev-stops — deduplication, savings delta & segment ranking", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("deduplicates overlapping-radius station ids into their closest route segment without double-counting routeAveragePriceEur", async () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    let callIndex = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        callIndex += 1;
        if (callIndex === 1) {
          return jsonResponse({
            ok: true,
            stations: [
              createTankerkoenigStation({
                id: "tk-shared",
                name: "Shared Closer",
                lat: 49.55,
                lng: 9.58,
                price: 1.7,
              }),
              createTankerkoenigStation({
                id: "tk-seg0-only",
                name: "Segment 0 Station",
                brand: "ARAL",
                lat: 49.6,
                lng: 9.5,
                price: 1.8,
              }),
            ],
          });
        }
        if (callIndex === 2) {
          return jsonResponse({
            ok: true,
            stations: [
              createTankerkoenigStation({
                id: "tk-shared",
                name: "Shared Farther Duplicate",
                lat: 49.58,
                lng: 9.65,
                price: 1.7,
              }),
              createTankerkoenigStation({
                id: "tk-seg1-only",
                name: "Segment 1 Cheaper Station",
                brand: "Shell",
                lat: 49.2,
                lng: 10.1,
                price: 1.6,
              }),
            ],
          });
        }
        return jsonResponse({ ok: true, stations: [] });
      }),
    );

    const result = await findRouteStops(createLongTripRoute(), createAutobahnFeed(), "e10");

    // Segment 0 stops emit before Segment 1 even though Segment 1 has a cheaper station (1.60 < 1.70)
    expect(result.fuelStops.map((stop) => stop.id)).toEqual([
      "tk-shared",
      "tk-seg0-only",
      "tk-seg1-only",
    ]);
    expect(result.fuelStops[0].name).toBe("Shared Closer");
    // Exact mean across 3 unique stations (1.70, 1.80, 1.60) = 5.10 / 3 = 1.70
    expect(result.routeAveragePriceEur).toBe(1.7);
    expect(Object.is(result.fuelStops[0].savingsVsRouteAvgCents, 0)).toBe(true);
    expect(result.fuelStops[1].savingsVsRouteAvgCents).toBe(-10);
    expect(result.fuelStops[2].savingsVsRouteAvgCents).toBe(10);
  });

  it("computes routeAveragePriceEur and savingsVsRouteAvgCents accurately to 0.1 cent without IEEE-754 drift, omitting routeAveragePriceEur when empty", async () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          ok: true,
          stations: [
            createTankerkoenigStation({ id: "tk-low", name: "Low", price: 1.689 }),
            createTankerkoenigStation({ id: "tk-mid", name: "Mid", brand: "HEM", price: 1.749 }),
            createTankerkoenigStation({ id: "tk-high", name: "High", brand: "ARAL", price: 1.809 }),
          ],
        }),
      ),
    );

    const exactResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");
    expect(exactResult.routeAveragePriceEur).toBe(1.749);
    expect(exactResult.fuelStops.map((s) => s.savingsVsRouteAvgCents)).toEqual([6, 0, -6]);
    expect(Object.is(exactResult.fuelStops[1].savingsVsRouteAvgCents, 0)).toBe(true);

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          ok: true,
          stations: [
            createTankerkoenigStation({ id: "tk-1", name: "S1", price: 1.709 }),
            createTankerkoenigStation({ id: "tk-2", name: "S2", brand: "HEM", price: 1.719 }),
            createTankerkoenigStation({ id: "tk-3", name: "S3", brand: "ARAL", price: 1.809 }),
          ],
        }),
      ),
    );

    const nonTerminating = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");
    expect(nonTerminating.routeAveragePriceEur).toBe(1.746);
    expect(nonTerminating.fuelStops.map((s) => s.savingsVsRouteAvgCents)).toEqual([3.7, 2.7, -6.3]);

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => jsonResponse({ ok: true, stations: [] })),
    );
    const emptyResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");
    expect(emptyResult.routeAveragePriceEur).toBeUndefined();
    expect(emptyResult.fuelStops).toEqual([]);
  });

  it("ranks <= 5 km stations ahead of cheaper > 5 km detours, caps each segment at top 4 while averaging all open stations, and preserves 5-8 km rural fallbacks", async () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => jsonResponse(frankfurtFixture)),
    );
    const fixtureResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");

    expect(fixtureResult.fuelStops.map((s) => s.id)).toEqual([
      "tk-jet-offenbach",
      "tk-hem-dresden-plz",
      "tk-aral-weiskirchen",
      "tk-bft-rural-far",
    ]);
    expect(fixtureResult.routeAveragePriceEur).toBe(1.764);
    expect(fixtureResult.fuelStops.map((s) => s.savingsVsRouteAvgCents)).toEqual([
      7.5, 4.5, -22.5, 10.5,
    ]);

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          ok: true,
          stations: [
            createTankerkoenigStation({ id: "tk-top-1", name: "Top 1", price: 1.6 }),
            createTankerkoenigStation({
              id: "tk-top-2-far",
              name: "Top 2 Farther",
              brand: "HEM",
              lat: 50.01,
              price: 1.65,
            }),
            createTankerkoenigStation({
              id: "tk-top-2-near",
              name: "Top 2 Closer",
              brand: "HEM",
              lat: 49.991,
              price: 1.65,
            }),
            createTankerkoenigStation({ id: "tk-top-4", name: "Top 4", brand: "Esso", price: 1.7 }),
            createTankerkoenigStation({
              id: "tk-pruned-5",
              name: "Pruned 5",
              brand: "Shell",
              price: 1.8,
            }),
            createTankerkoenigStation({
              id: "tk-pruned-6-rast",
              name: "Pruned Expensive Raststätte",
              brand: "ARAL",
              price: 2.2,
            }),
          ],
        }),
      ),
    );
    const cappedResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");
    expect(cappedResult.fuelStops.map((s) => s.id)).toEqual([
      "tk-top-1",
      "tk-top-2-near",
      "tk-top-2-far",
      "tk-top-4",
    ]);
    // Mean across all 6 open stations: (1.6 + 1.65 + 1.65 + 1.7 + 1.8 + 2.2) / 6 = 10.6 / 6 = 1.766666...
    expect(cappedResult.routeAveragePriceEur).toBe(1.767);
    expect(cappedResult.fuelStops[0].savingsVsRouteAvgCents).toBe(16.7);

    clearHttpCache();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          ok: true,
          stations: [
            createTankerkoenigStation({
              id: "tk-only-rural-fallback",
              name: "Rural Fallback",
              brand: "bft",
              lat: 49.96,
              lng: 8.76,
              price: 1.699,
            }),
          ],
        }),
      ),
    );
    const ruralResult = await findRouteStops(createA3TripRoute(), createAutobahnFeed(), "e10");
    expect(ruralResult.fuelStops.map((s) => s.id)).toEqual(["tk-only-rural-fallback"]);
    expect(ruralResult.fuelStops[0].distanceFromRouteKm).toBeGreaterThan(5);
  });
});
