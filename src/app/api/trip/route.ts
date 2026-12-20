import { NextResponse } from "next/server";
import { mapApiError, parseJsonWithSchema } from "@/app/api/_lib/bff";
import { assembleTripPlan } from "@/app/api/_lib/trip-plan";
import { TripPlanRequestSchema } from "@/lib/api-schemas";
import { buildTripRoute } from "@/modules/route-engine";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  const parsed = await parseJsonWithSchema(request, TripPlanRequestSchema);
  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const { origin, destination, departureIso, vehicleType } = parsed.data;
    const route = await buildTripRoute(origin, destination, departureIso);
    const tripPlan = await assembleTripPlan(route, vehicleType);
    return NextResponse.json(tripPlan);
  } catch (error: unknown) {
    return mapApiError(error);
  }
}
