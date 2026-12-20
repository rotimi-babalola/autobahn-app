import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type {
  HolidayAdvisory,
  OfficialAlert,
  WeatherSegment,
} from "@/modules/trip-intelligence/types";

export function createRoadEvent(
  kind: "closure" | "warning" | "roadwork",
  overrides: Partial<AutobahnItem> = {},
): AutobahnItem {
  return {
    id: `${kind}-1`,
    roadId: "A3",
    kind,
    title: `Sample ${kind}`,
    subtitle: "Between Frankfurt and Würzburg",
    description: ["Lane restricted", "Expect slow traffic"],
    point: { lat: 49.972, lon: 9.152 },
    isBlocked: kind === "closure",
    startTimestamp: "2026-04-15T20:00:00.000+0200",
    extent: "4.5 km",
    distanceToRouteKm: 0.6,
    ...overrides,
  };
}

export function createWebcamItem(overrides: Partial<AutobahnItem> = {}): AutobahnItem {
  return {
    id: "cam-a3-1",
    roadId: "A3",
    kind: "webcam",
    title: "A3 Aschaffenburg West",
    subtitle: "Richtung Würzburg",
    description: [],
    point: { lat: 49.973, lon: 9.104 },
    isBlocked: false,
    distanceToRouteKm: 0.2,
    imageUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg",
    streamUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.m3u8",
    ...overrides,
  };
}

export function createOfficialAlert(overrides: Partial<OfficialAlert> = {}): OfficialAlert {
  return {
    id: "alert-1",
    source: "dwd",
    severity: "severe",
    headline: "Severe wind gusts expected",
    description: "Gusts up to 85 km/h along exposed stretches.",
    effectiveIso: "2026-11-15T14:00:00Z",
    expiresIso: "2026-11-15T22:00:00Z",
    state: "BY",
    ...overrides,
  };
}

export function createHolidayAdvisory(overrides: Partial<HolidayAdvisory> = {}): HolidayAdvisory {
  return {
    state: "BY",
    kind: "school_vacation",
    name: "Herbstferien",
    startDate: "2026-11-02",
    endDate: "2026-11-06",
    congestionRisk: "high",
    ...overrides,
  };
}

export function createWeatherSegment(overrides: Partial<WeatherSegment> = {}): WeatherSegment {
  return {
    waypointIndex: 0,
    point: { lat: 49.8, lon: 9.9 },
    etaIso: "2026-11-15T15:30:00Z",
    temperatureC: 1.0,
    precipitationMm: 4.5,
    windSpeedKmh: 65,
    visibilityM: 420,
    condition: "rain",
    icon: "rain",
    hazards: ["ice_risk", "heavy_rain", "strong_wind", "low_visibility"],
    ...overrides,
  };
}

export function getTimelineTablist(container: HTMLElement, label = "Route events & conditions") {
  return container.querySelector<HTMLElement>(`[role="tablist"][aria-label="${label}"]`);
}

export function getTimelineTabs(container: HTMLElement, label = "Route events & conditions") {
  const tablist = getTimelineTablist(container, label);
  return Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
}
