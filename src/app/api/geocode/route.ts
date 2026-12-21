import { NextResponse } from "next/server";
import { mapApiError, parseWithSchema } from "@/app/api/_lib/bff";
import { GeocodeQuerySchema } from "@/lib/api-schemas";
import { isRouteEngineError, searchPlaces } from "@/modules/route-engine";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = parseWithSchema(GeocodeQuerySchema, {
    q: searchParams.get("q") ?? undefined,
    lang: searchParams.get("lang") ?? undefined,
  });

  if (!parsed.ok) {
    return parsed.response;
  }

  try {
    const suggestions = await searchPlaces(parsed.data.q, parsed.data.lang);
    return NextResponse.json(suggestions);
  } catch (error: unknown) {
    if (isRouteEngineError(error) && error.code === "GEOCODE_EMPTY") {
      return NextResponse.json([]);
    }
    return mapApiError(error);
  }
}
