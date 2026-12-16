import type {
  AlertSeverity,
  AlertSource,
  BundeslandCode,
  HolidayAdvisoryKind,
  RiskLevel,
  WeatherHazard,
} from "@/lib/domain";
import type { GeoPoint } from "@/lib/geo";

export type {
  AlertSeverity,
  AlertSource,
  BundeslandCode,
  HolidayAdvisoryKind,
  RiskLevel,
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

export interface TripIntelligenceSummary {
  overallRisk: RiskLevel;
  reasons: string[];
}

export interface TripIntelligenceResult {
  weatherAlongRoute: WeatherSegment[];
  alerts: OfficialAlert[];
  holidayAdvisories: HolidayAdvisory[];
  summary: TripIntelligenceSummary;
  degradedSources: string[];
}

export interface RouteWeatherResult {
  weatherAlongRoute: WeatherSegment[];
  degradedSources: string[];
}

export interface OfficialAlertsResult {
  alerts: OfficialAlert[];
  degradedSources: string[];
}
