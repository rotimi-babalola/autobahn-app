import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DepartureIsoSchema,
  mapApiError,
  parseJsonBody,
  parseWithSchema,
  VehicleFuelTypeSchema,
} from "@/app/api/_lib/bff";
import { assembleTripPlan } from "@/app/api/_lib/trip-plan";
import { buildTripRoute } from "@/modules/route-engine";
import type { TripPlanRequest } from "@/types/trip-plan";

export const dynamic = "force-dynamic";

const GeoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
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

export async function POST(request: Request) {
  const jsonBody = await parseJsonBody(request);
  if (!jsonBody.ok) {
    return jsonBody.response;
  }

  const parsed = parseWithSchema(TripPlanRequestSchema, jsonBody.data);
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
