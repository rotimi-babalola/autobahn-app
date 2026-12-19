import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ApiErrorCode,
  ApiErrorResponse,
  ApiValidationIssue,
  TripPlanRequest,
  TripPlanResponse,
} from "@/types/trip-plan";

const TRIP_PLAN_TYPES_PATH = path.resolve(import.meta.dirname, "../../../src/types/trip-plan.ts");

describe("client-safe BFF API contracts (src/types/trip-plan.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("imports cleanly in a browser runtime without triggering server-only or reading TANKERKOENIG_API_KEY", async () => {
    const envGetter = vi.fn(() => "canary-secret-do-not-read");
    const originalEnv = process.env;
    const guardedEnv = new Proxy(originalEnv, {
      get(target, prop, receiver) {
        if (prop === "TANKERKOENIG_API_KEY") {
          return envGetter();
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    vi.resetModules();
    vi.stubGlobal("window", {});
    vi.stubGlobal("process", { ...process, env: guardedEnv });

    const mod = await import("@/types/trip-plan");
    expect(Object.keys(mod)).toEqual([]);
    expect(envGetter).not.toHaveBeenCalled();

    const source = readFileSync(TRIP_PLAN_TYPES_PATH, "utf8");
    expect(source).not.toContain("server-only");
    expect(source).not.toContain("TANKERKOENIG_API_KEY");
    expect(source).not.toContain("process.env");
    expect(source).not.toMatch(/^\s*import\s+(?!type\b)/m);
    expect(source).not.toMatch(/^\s*export\s+(?!type\b|interface\b)/m);
  });

  it("exposes structurally valid TripPlanRequest, TripPlanResponse, and ApiErrorResponse shapes", () => {
    const request: TripPlanRequest = {
      origin: { lat: 48.1371, lon: 11.5754 },
      destination: { lat: 53.5511, lon: 9.9937 },
      departureIso: "2026-04-15T10:00:00.000Z",
      vehicleType: "e10",
    };

    const response: TripPlanResponse = {
      route: {
        mode: "trip",
        departureIso: "2026-04-15T10:00:00.000Z",
        distanceKm: 750,
        durationMinutes: 420,
        geometry: [request.origin, request.destination],
        autobahnIds: ["A9", "A7"],
        waypoints: [],
        statesCrossed: ["BY", "HH"],
      },
      autobahn: {
        roadsQueried: ["A9", "A7"],
        roadworks: [],
        closures: [],
        warnings: [],
        webcams: [],
        parking: [],
        evStations: [],
        degradedSources: [],
      },
      intelligence: {
        weatherAlongRoute: [],
        alerts: [],
        holidayAdvisories: [],
        summary: { overallRisk: "low", reasons: ["clear_conditions"] },
        degradedSources: [],
      },
      stops: {
        vehicleType: "e10",
        isDemoPrices: true,
        fuelStops: [],
        evStops: [],
        degradedSources: [],
      },
      degradedSources: [],
    };

    const codes: ApiErrorCode[] = [
      "VALIDATION_ERROR",
      "GEOCODE_EMPTY",
      "ROUTE_NOT_FOUND",
      "UPSTREAM_UNAVAILABLE",
      "INTERNAL_ERROR",
    ];
    const issue: ApiValidationIssue = { path: "q", message: "Required" };
    const errorPayload: ApiErrorResponse = {
      error: {
        code: codes[0],
        message: "Invalid request parameters.",
        issues: [issue],
      },
    };

    expect(response.route.mode).toBe("trip");
    expect(response.degradedSources).toEqual([]);
    expect(errorPayload.error.code).toBe("VALIDATION_ERROR");
    expect(errorPayload.error.issues).toEqual([issue]);
  });
});
