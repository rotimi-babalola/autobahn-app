import "server-only";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import type { VehicleFuelType } from "@/lib/domain";
import { UpstreamError } from "@/lib/http";
import { isRouteEngineError } from "@/modules/route-engine";
import type { ApiErrorCode, ApiErrorResponse, ApiValidationIssue } from "@/types/trip-plan";

export const VEHICLE_FUEL_TYPES = [
  "e10",
  "e5",
  "diesel",
  "ev",
] as const satisfies readonly VehicleFuelType[];

export const VehicleFuelTypeSchema = z.enum(VEHICLE_FUEL_TYPES, {
  message: "Vehicle type must be 'e10', 'e5', 'diesel', or 'ev'.",
});

const IsoDateTimeWithOffsetSchema = z.string().datetime({ offset: true });

export const DepartureIsoSchema = z
  .string({ required_error: "Departure timestamp is required." })
  .trim()
  .refine(
    (value) => {
      const normalized = value.toUpperCase();
      return (
        IsoDateTimeWithOffsetSchema.safeParse(normalized).success &&
        Number.isFinite(Date.parse(normalized))
      );
    },
    {
      message:
        "Departure timestamp must be a valid ISO-8601 datetime with timezone offset (Z or ±HH:MM).",
    },
  );

type HttpApiErrorCode = Exclude<ApiErrorCode, "GEOCODE_EMPTY">;

const STATIC_ERROR_MESSAGES: Readonly<Record<HttpApiErrorCode, string>> = {
  VALIDATION_ERROR: "Invalid request parameters.",
  ROUTE_NOT_FOUND: "No driving route could be calculated between these points.",
  UPSTREAM_UNAVAILABLE: "Upstream service is temporarily unavailable.",
  INTERNAL_ERROR: "An unexpected internal error occurred.",
};

export type SchemaParseResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly response: NextResponse<ApiErrorResponse> };

function jsonError(
  status: number,
  code: HttpApiErrorCode,
  message: string = STATIC_ERROR_MESSAGES[code],
  issues?: readonly ApiValidationIssue[],
): NextResponse<ApiErrorResponse> {
  const errorPayload: ApiErrorResponse["error"] =
    issues && issues.length > 0 ? { code, message, issues: [...issues] } : { code, message };

  return NextResponse.json({ error: errorPayload }, { status });
}

function formatZodIssues(error: ZodError): ApiValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));
}

export function validationErrorResponse(
  errorOrIssues: ZodError | readonly ApiValidationIssue[],
  message: string = STATIC_ERROR_MESSAGES.VALIDATION_ERROR,
): NextResponse<ApiErrorResponse> {
  const issues = errorOrIssues instanceof ZodError ? formatZodIssues(errorOrIssues) : errorOrIssues;

  return jsonError(400, "VALIDATION_ERROR", message, issues);
}

export function parseWithSchema<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  input: unknown,
): SchemaParseResult<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      response: validationErrorResponse(parsed.error),
    };
  }
  return {
    ok: true,
    data: parsed.data,
  };
}

export async function parseJsonBody(
  request: Request,
): Promise<SchemaParseResult<Record<string, unknown>>> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return {
      ok: false,
      response: validationErrorResponse([
        { path: "body", message: "Request body must be valid JSON." },
      ]),
    };
  }

  if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
    return {
      ok: false,
      response: validationErrorResponse([
        { path: "body", message: "Request body must be a JSON object." },
      ]),
    };
  }

  return {
    ok: true,
    data: rawBody as Record<string, unknown>,
  };
}

export function mapApiError(error: unknown): NextResponse<ApiErrorResponse> {
  if (isRouteEngineError(error)) {
    switch (error.code) {
      case "ROUTE_NOT_FOUND":
        return jsonError(404, "ROUTE_NOT_FOUND");
      case "UPSTREAM_UNAVAILABLE":
        return jsonError(503, "UPSTREAM_UNAVAILABLE");
      case "GEOCODE_EMPTY":
        return jsonError(500, "INTERNAL_ERROR");
    }
  }

  if (error instanceof UpstreamError) {
    return jsonError(503, "UPSTREAM_UNAVAILABLE");
  }

  return jsonError(500, "INTERNAL_ERROR");
}
