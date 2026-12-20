import { test as base, expect, type Page, type Route } from "@playwright/test";
import { z, ZodError } from "zod";
import { OPENFREEMAP_POSITRON_STYLE_URL } from "@/components/map-geometry";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/i18n/types";
import { normalizeAutobahnId, VEHICLE_FUEL_TYPES, type VehicleFuelType } from "@/lib/domain";
import { isValidGeoPoint } from "@/lib/geo";
import { MAX_GEOCODE_QUERY_LENGTH } from "@/lib/trip-api";
import { tryParseDepartureIso } from "@/modules/route-engine/shared";
import type { ApiErrorResponse, ApiValidationIssue, TripPlanRequest } from "@/types/trip-plan";
import {
  buildCorridorPlanFixture,
  buildTripPlanFixture,
  E2E_ROADS_CATALOG,
  filterPlacesForQuery,
  LOCAL_MAPLIBRE_STYLE,
} from "./fixture-data";

const OPENFREEMAP_STYLE_URL = new URL(OPENFREEMAP_POSITRON_STYLE_URL);
const OPENFREEMAP_ORIGIN = OPENFREEMAP_STYLE_URL.origin;
const OPENFREEMAP_STYLE_PATHNAME = OPENFREEMAP_STYLE_URL.pathname;
const CORRIDOR_PATH_PREFIX = "/api/corridor/";

const DEFAULT_ALLOWED_LOCAL_ORIGINS: ReadonlySet<string> = new Set([
  "http://127.0.0.1:3000",
  "http://localhost:3000",
]);

const HYDRATION_MISMATCH_PATTERN =
  /hydration|did not match|didn't match|server rendered|client rendered|text content does not match|hydrating/i;

const VehicleFuelTypeSchema = z.enum(VEHICLE_FUEL_TYPES, {
  message: "Vehicle type must be 'e10', 'e5', 'diesel', or 'ev'.",
});

const DepartureIsoSchema = z
  .string({ required_error: "Departure timestamp is required." })
  .trim()
  .refine((value) => tryParseDepartureIso(value) !== undefined, {
    message:
      "Departure timestamp must be a valid ISO-8601 datetime with timezone offset (Z or ±HH:MM).",
  });

const GeoPointSchema = z
  .object({
    lat: z.number(),
    lon: z.number(),
  })
  .refine(isValidGeoPoint, {
    message: "Coordinates must be finite latitude [-90, 90] and longitude [-180, 180].",
  });

const TripPlanRequestSchema = z
  .object({
    origin: GeoPointSchema,
    destination: GeoPointSchema,
    departureIso: DepartureIsoSchema,
    vehicleType: VehicleFuelTypeSchema,
  })
  .refine(
    (data) => data.origin.lat !== data.destination.lat || data.origin.lon !== data.destination.lon,
    {
      path: ["destination"],
      message: "Destination coordinates must differ from origin coordinates.",
    },
  ) satisfies z.ZodType<TripPlanRequest, z.ZodTypeDef, unknown>;

const AutobahnRoadIdSchema = z
  .string({ required_error: "Road identifier is required." })
  .transform((value, ctx) => {
    const normalized = normalizeAutobahnId(value);
    if (normalized === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Road identifier must be a valid German Autobahn ID (e.g. A1, A3, A100).",
      });
      return z.NEVER;
    }
    return normalized;
  });

const CorridorRequestSchema = z.object({
  roadId: AutobahnRoadIdSchema,
  departureIso: DepartureIsoSchema.optional(),
  vehicleType: VehicleFuelTypeSchema.default("ev"),
});

const GeocodeQuerySchema = z.object({
  q: z
    .string({ required_error: "Query parameter 'q' is required." })
    .trim()
    .min(1, "Query parameter 'q' must not be empty.")
    .max(
      MAX_GEOCODE_QUERY_LENGTH,
      `Query parameter 'q' must be at most ${MAX_GEOCODE_QUERY_LENGTH} characters.`,
    ),
  lang: z
    .enum(SUPPORTED_LOCALES, {
      message: "Query parameter 'lang' must be 'en' or 'de'.",
    })
    .default(DEFAULT_LOCALE),
});

export interface CapturedGeocodeRequest {
  readonly query: string;
  readonly lang: string;
}

export interface CapturedCorridorRequest {
  readonly roadId: string;
  readonly departureIso: string | null;
  readonly vehicleType: VehicleFuelType;
}

export interface E2EApiRecorder {
  readonly geocodeRequests: CapturedGeocodeRequest[];
  readonly roadsRequests: number;
  readonly tripRequests: TripPlanRequest[];
  readonly corridorRequests: CapturedCorridorRequest[];
  readonly mapStyleRequests: string[];
  readonly unexpectedRequests: string[];
}

export interface RuntimeHealthGuard {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly hydrationWarnings: string[];
  readonly unexpectedRequests: string[];
  assertClean: () => void;
}

export interface OfflineE2EHarness {
  readonly api: E2EApiRecorder;
  readonly health: RuntimeHealthGuard;
}

function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({
    status,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify(body),
  });
}

function formatZodIssues(error: ZodError): ApiValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));
}

function fulfillValidationError(
  route: Route,
  errorOrIssues: ZodError | readonly ApiValidationIssue[],
): Promise<void> {
  const issues =
    errorOrIssues instanceof ZodError ? formatZodIssues(errorOrIssues) : [...errorOrIssues];
  const payload: ApiErrorResponse = {
    error: {
      code: "VALIDATION_ERROR",
      message: "Invalid request parameters.",
      issues,
    },
  };
  return fulfillJson(route, payload, 400);
}

export async function installOfflineE2EHarness(
  page: Page,
  baseURL?: string,
): Promise<OfflineE2EHarness> {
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
  const unexpectedRequests: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const hydrationWarnings: string[] = [];
  let roadsRequests = 0;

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
      unexpectedRequests.push(`${request.method()} ${rawUrl}`);
      await route.abort("blockedbyclient");
      return;
    }

    if (!allowedLocalOrigins.has(parsedUrl.origin)) {
      unexpectedRequests.push(`${request.method()} ${rawUrl}`);
      await route.abort("blockedbyclient");
      return;
    }

    const { pathname } = parsedUrl;

    if (pathname === "/api/geocode" && request.method() === "GET") {
      const parsed = GeocodeQuerySchema.safeParse({
        q: parsedUrl.searchParams.get("q") ?? undefined,
        lang: parsedUrl.searchParams.get("lang") ?? undefined,
      });
      if (!parsed.success) {
        await fulfillValidationError(route, parsed.error);
        return;
      }
      geocodeRequests.push({ query: parsed.data.q, lang: parsed.data.lang });
      await fulfillJson(route, filterPlacesForQuery(parsed.data.q));
      return;
    }

    if (pathname === "/api/roads" && request.method() === "GET") {
      roadsRequests += 1;
      await fulfillJson(route, E2E_ROADS_CATALOG);
      return;
    }

    if (pathname === "/api/trip" && request.method() === "POST") {
      let rawBody: unknown;
      try {
        rawBody = request.postDataJSON();
      } catch {
        await fulfillValidationError(route, [
          { path: "body", message: "Request body must be valid JSON." },
        ]);
        return;
      }
      const parsed = TripPlanRequestSchema.safeParse(rawBody);
      if (!parsed.success) {
        await fulfillValidationError(route, parsed.error);
        return;
      }
      tripRequests.push(parsed.data);
      await fulfillJson(route, buildTripPlanFixture(parsed.data));
      return;
    }

    if (pathname.startsWith(CORRIDOR_PATH_PREFIX) && request.method() === "GET") {
      const rawRoadSegment = pathname.slice(CORRIDOR_PATH_PREFIX.length);
      if (rawRoadSegment.length > 0 && !rawRoadSegment.includes("/")) {
        let decodedRoadId: string;
        try {
          decodedRoadId = decodeURIComponent(rawRoadSegment);
        } catch {
          await fulfillValidationError(route, [
            { path: "roadId", message: "Road identifier contains malformed URL encoding." },
          ]);
          return;
        }
        const parsed = CorridorRequestSchema.safeParse({
          roadId: decodedRoadId,
          departureIso: parsedUrl.searchParams.get("departureIso") ?? undefined,
          vehicleType: parsedUrl.searchParams.get("vehicleType") ?? undefined,
        });
        if (!parsed.success) {
          await fulfillValidationError(route, parsed.error);
          return;
        }
        corridorRequests.push({
          roadId: parsed.data.roadId,
          departureIso: parsed.data.departureIso ?? null,
          vehicleType: parsed.data.vehicleType,
        });
        await fulfillJson(
          route,
          buildCorridorPlanFixture(parsed.data.roadId, {
            departureIso: parsed.data.departureIso,
            vehicleType: parsed.data.vehicleType,
          }),
        );
        return;
      }
    }

    if (pathname.startsWith("/api/")) {
      unexpectedRequests.push(`${request.method()} ${rawUrl}`);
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
    unexpectedRequests,
  };

  const health: RuntimeHealthGuard = {
    consoleErrors,
    pageErrors,
    hydrationWarnings,
    unexpectedRequests,
    assertClean() {
      expect(unexpectedRequests, "No unexpected HTTP requests").toEqual([]);
      expect(pageErrors, "No uncaught runtime page errors").toEqual([]);
      expect(consoleErrors, "No console errors").toEqual([]);
      expect(hydrationWarnings, "No React hydration mismatch warnings").toEqual([]);
    },
  };

  return { api, health };
}

interface E2EFixtures {
  readonly _offlineHarness: OfflineE2EHarness;
  readonly offlineApi: E2EApiRecorder;
  readonly runtimeHealth: RuntimeHealthGuard;
}

export const test = base.extend<E2EFixtures>({
  _offlineHarness: [
    async ({ page, baseURL }, provideFixture) => {
      const harness = await installOfflineE2EHarness(page, baseURL);
      await provideFixture(harness);
      harness.health.assertClean();
    },
    { auto: true },
  ],
  offlineApi: async ({ _offlineHarness }, provideFixture) => {
    await provideFixture(_offlineHarness.api);
  },
  runtimeHealth: async ({ _offlineHarness }, provideFixture) => {
    await provideFixture(_offlineHarness.health);
  },
});

export { expect };
