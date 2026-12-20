import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DepartureIsoSchema,
  mapApiError,
  parseWithSchema,
  VehicleFuelTypeSchema,
} from "@/app/api/_lib/bff";
import { assembleTripPlan } from "@/app/api/_lib/trip-plan";
import { normalizeAutobahnId } from "@/lib/domain";
import { buildCorridorRoute } from "@/modules/route-engine";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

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

interface CorridorRouteContext {
  params: Promise<{ roadId: string }>;
}

export async function GET(request: Request, context: CorridorRouteContext) {
  const { roadId } = await context.params;
  const { searchParams } = new URL(request.url);
  const parsed = parseWithSchema(CorridorRequestSchema, {
    roadId,
    departureIso: searchParams.get("departureIso") ?? undefined,
    vehicleType: searchParams.get("vehicleType") ?? undefined,
  });

  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const resolvedDepartureIso = parsed.data.departureIso ?? new Date().toISOString();
    const route = await buildCorridorRoute(parsed.data.roadId, resolvedDepartureIso);
    const tripPlan = await assembleTripPlan(route, parsed.data.vehicleType);
    return NextResponse.json(tripPlan);
  } catch (error: unknown) {
    return mapApiError(error);
  }
}
