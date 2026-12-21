import { NextResponse } from "next/server";
import { mapApiError, parseWithSchema } from "@/app/api/_lib/bff";
import { assembleTripPlan } from "@/app/api/_lib/trip-plan";
import { CorridorRequestSchema } from "@/lib/api-schemas";
import { buildCorridorRoute } from "@/modules/route-engine";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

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
