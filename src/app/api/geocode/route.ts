import { NextResponse } from "next/server";
import { z } from "zod";
import { mapApiError, parseWithSchema } from "@/app/api/_lib/bff";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "@/i18n/types";
import { isRouteEngineError, MAX_GEOCODE_QUERY_LENGTH, searchPlaces } from "@/modules/route-engine";

export const dynamic = "force-dynamic";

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
