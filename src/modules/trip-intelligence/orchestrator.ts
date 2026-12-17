import "server-only";
import type { RouteContext } from "@/modules/route-engine";
import { getOfficialAlerts } from "./alerts";
import { getHolidayAdvisories } from "./holidays";
import { computeTripRiskSummary } from "./risk";
import type {
  AutobahnTripStats,
  HolidayAdvisoriesResult,
  OfficialAlertsResult,
  RouteWeatherResult,
  TripIntelligenceDegradedSource,
  TripIntelligenceResult,
} from "./types";
import { getRouteWeather } from "./weather";

const DEGRADED_SOURCE_RANK: Readonly<Record<TripIntelligenceDegradedSource, number>> = {
  brightsky: 0,
  nina: 1,
  holidays: 2,
};

function consolidateDegradedSources(
  ...lists: ReadonlyArray<readonly TripIntelligenceDegradedSource[]>
): TripIntelligenceDegradedSource[] {
  const present = new Set<TripIntelligenceDegradedSource>();
  for (const list of lists) {
    for (const source of list) {
      present.add(source);
    }
  }

  return Array.from(present).sort((a, b) => {
    const rankDiff =
      (DEGRADED_SOURCE_RANK[a] ?? Number.MAX_SAFE_INTEGER) -
      (DEGRADED_SOURCE_RANK[b] ?? Number.MAX_SAFE_INTEGER);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export async function getTripIntelligence(
  route: RouteContext,
  autobahnStats?: AutobahnTripStats,
): Promise<TripIntelligenceResult> {
  const [weatherResult, alertsResult, holidaysResult] = await Promise.all([
    getRouteWeather(route).catch((): RouteWeatherResult => ({
      weatherAlongRoute: [],
      degradedSources: ["brightsky"],
    })),
    getOfficialAlerts(route).catch((): OfficialAlertsResult => ({
      alerts: [],
      degradedSources: ["brightsky", "nina"],
    })),
    getHolidayAdvisories(route).catch((): HolidayAdvisoriesResult => ({
      holidayAdvisories: [],
      degradedSources: ["holidays"],
    })),
  ]);

  const summary = computeTripRiskSummary({
    weatherAlongRoute: weatherResult.weatherAlongRoute,
    alerts: alertsResult.alerts,
    holidayAdvisories: holidaysResult.holidayAdvisories,
    autobahnStats,
  });

  return {
    weatherAlongRoute: weatherResult.weatherAlongRoute,
    alerts: alertsResult.alerts,
    holidayAdvisories: holidaysResult.holidayAdvisories,
    summary,
    degradedSources: consolidateDegradedSources(
      weatherResult.degradedSources,
      alertsResult.degradedSources,
      holidaysResult.degradedSources,
    ),
  };
}
