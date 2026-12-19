import { NextResponse } from "next/server";
import { mapApiError } from "@/app/api/_lib/bff";
import { listAutobahnRoads } from "@/modules/autobahn-feed";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const roads = await listAutobahnRoads();
    return NextResponse.json(roads);
  } catch (error: unknown) {
    return mapApiError(error);
  }
}
