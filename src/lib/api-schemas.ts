import { z, type ZodError } from "zod";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/i18n/types";
import { normalizeAutobahnId, VEHICLE_FUEL_TYPES } from "@/lib/domain";
import {
  LatitudeSchema,
  LongitudeSchema,
  tryParseDepartureIso,
} from "@/modules/route-engine/shared";
import { MAX_GEOCODE_QUERY_LENGTH } from "@/modules/route-engine/types";
import type { ApiValidationIssue, TripPlanRequest } from "@/types/trip-plan";

export const VehicleFuelTypeSchema = z.enum(VEHICLE_FUEL_TYPES, {
  message: "Vehicle type must be 'e10', 'e5', 'diesel', or 'ev'.",
});

export const DepartureIsoSchema = z
  .string({ required_error: "Departure timestamp is required." })
  .trim()
  .refine((value) => tryParseDepartureIso(value) !== undefined, {
    message:
      "Departure timestamp must be a valid ISO-8601 datetime with timezone offset (Z or ±HH:MM).",
  });

export const GeoPointSchema = z.object({
  lat: LatitudeSchema,
  lon: LongitudeSchema,
});

export const TripPlanRequestSchema = z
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

export const AutobahnRoadIdSchema = z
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

export const CorridorRequestSchema = z.object({
  roadId: AutobahnRoadIdSchema,
  departureIso: DepartureIsoSchema.optional(),
  vehicleType: VehicleFuelTypeSchema.default("ev"),
});

export const GeocodeQuerySchema = z.object({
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

export function formatZodIssues(error: ZodError): ApiValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));
}
