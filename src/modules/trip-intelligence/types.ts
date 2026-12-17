import type {
  AlertSeverity,
  AlertSource,
  BundeslandCode,
  HolidayAdvisoryKind,
  KnownDegradedSource,
  RiskLevel,
  TripReasonKey,
  WeatherHazard,
} from "@/lib/domain";
import type { GeoPoint } from "@/lib/geo";

export type {
  AlertSeverity,
  AlertSource,
  BundeslandCode,
  HolidayAdvisoryKind,
  RiskLevel,
  TripReasonKey,
  WeatherHazard,
};

export interface WeatherHazardInput {
  temperatureC: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  visibilityM: number | null;
  condition: string;
}

export interface WeatherSegment {
  waypointIndex: number;
  point: GeoPoint;
  etaIso: string;
  temperatureC: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  visibilityM: number | null;
  condition: string;
  icon: string;
  hazards: WeatherHazard[];
}

export interface OfficialAlert {
  id: string;
  source: AlertSource;
  severity: AlertSeverity;
  headline: string;
  description?: string;
  effectiveIso?: string;
  expiresIso?: string;
  state?: BundeslandCode;
}

export interface HolidayAdvisory {
  state: BundeslandCode;
  kind: HolidayAdvisoryKind;
  name: string;
  startDate: string;
  endDate: string;
  congestionRisk: RiskLevel;
}

export type TripIntelligenceDegradedSource = Extract<
  KnownDegradedSource,
  "brightsky" | "nina" | "holidays"
>;

export interface TripIntelligenceSummary {
  overallRisk: RiskLevel;
  reasons: TripReasonKey[];
}

export interface TripIntelligenceResult {
  weatherAlongRoute: WeatherSegment[];
  alerts: OfficialAlert[];
  holidayAdvisories: HolidayAdvisory[];
  summary: TripIntelligenceSummary;
  degradedSources: TripIntelligenceDegradedSource[];
}

/**
 * Route weather segments. Upstream failures report the provider key `"brightsky"`,
 * which aggregators should deduplicate with `OfficialAlertsResult.degradedSources`.
 */
export interface RouteWeatherResult {
  weatherAlongRoute: WeatherSegment[];
  degradedSources: TripIntelligenceDegradedSource[];
}

/**
 * Official DWD and NINA alerts. Upstream failures report provider keys `"brightsky"` and/or `"nina"`.
 */
export interface OfficialAlertsResult {
  alerts: OfficialAlert[];
  degradedSources: TripIntelligenceDegradedSource[];
}

export interface PublicHolidayEntry {
  name: string;
  date: string;
}

export interface SchoolVacationEntry {
  name: string;
  startDate: string;
  endDate: string;
}

export interface StateHolidayData {
  state: BundeslandCode;
  publicHolidays: readonly PublicHolidayEntry[];
  schoolVacations: readonly SchoolVacationEntry[];
}

export interface HolidayEvaluationInput {
  departureDate: string;
  states: readonly StateHolidayData[];
}

/**
 * Bundesland public and school holiday advisories. Upstream failures report provider key `"holidays"`.
 */
export interface HolidayAdvisoriesResult {
  holidayAdvisories: HolidayAdvisory[];
  degradedSources: TripIntelligenceDegradedSource[];
}

export interface AutobahnTripStats {
  closuresCount: number;
  roadworksCount: number;
  warningsCount: number;
}

export interface TripRiskSummaryInput {
  weatherAlongRoute: readonly WeatherSegment[];
  alerts: readonly OfficialAlert[];
  holidayAdvisories: readonly HolidayAdvisory[];
  autobahnStats?: AutobahnTripStats;
}
