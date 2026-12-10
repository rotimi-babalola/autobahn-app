# Spec: `trip-intelligence`

**Module ID:** `trip-intelligence` (depends on: `route-engine`)
**Map:** [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)

## Objective
Enrich a `RouteContext` with ETA-aligned weather forecasts, active official civil/weather warnings, and Bundesland holiday/travel-wave (*Reisewelle*) congestion signals, distilling them into an actionable trip risk summary.

## External Data Sources (No API Keys)
1. **DWD Hourly Weather & Alerts (Bright Sky):**
   - `GET https://api.brightsky.dev/weather?lat={lat}&lon={lon}&date={isoDate}&last_date={isoEnd}`
   - `GET https://api.brightsky.dev/alerts?lat={lat}&lon={lon}`
2. **NINA Civil Protection / Flood / Police Alerts:**
   - `GET https://warnung.bund.de/api31/mowas/mapData.json`
   - `GET https://warnung.bund.de/api31/lhp/mapData.json`
   - `GET https://warnung.bund.de/api31/police/mapData.json`
   - `GET https://warnung.bund.de/api31/warnings/{id}.geojson` (fetched only for alerts matching route states/proximity)
3. **Public Holidays:** `GET https://feiertage-api.de/api/?jahr={year}&nur_land={state}`
4. **School Holidays:** `GET https://www.mehr-schulferien.de/api/v2.1/federal-states/{slug}/periods?start_date={start}&end_date={end}&type=vacation`

## Boundary Contract (Exported Interface)
```ts
export type RiskLevel = "low" | "moderate" | "high";

export interface WeatherSegment {
  waypointIndex: number;
  point: { lat: number; lon: number };
  etaIso: string;
  temperatureC: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  visibilityM: number | null;
  condition: string; // e.g. "dry", "rain", "snow", "fog", "thunderstorm"
  icon: string;
  hazards: ("heavy_rain" | "ice_risk" | "strong_wind" | "low_visibility")[];
}

export interface OfficialAlert {
  id: string;
  source: "dwd" | "nina_mowas" | "nina_lhp" | "nina_police";
  severity: "minor" | "moderate" | "severe" | "extreme";
  headline: string;
  description?: string;
  effectiveIso?: string;
  expiresIso?: string;
  state?: BundeslandCode;
}

export interface HolidayAdvisory {
  state: BundeslandCode;
  kind: "public_holiday" | "school_vacation" | "bridge_day_window";
  name: string;
  startDate: string;
  endDate: string;
  congestionRisk: RiskLevel;
}

export interface TripIntelligenceResult {
  weatherAlongRoute: WeatherSegment[];
  alerts: OfficialAlert[];
  holidayAdvisories: HolidayAdvisory[];
  summary: {
    overallRisk: RiskLevel; // "low" (Go) | "moderate" (Caution) | "high" (Expect Delays)
    reasons: string[];      // Short structured reason keys for EN/DE rendering
  };
  degradedSources: string[];
}
```

### Public Functions
- `getTripIntelligence(route: RouteContext, autobahnStats?: { closuresCount: number; roadworksCount: number; warningsCount: number }): Promise<TripIntelligenceResult>`

## Key Logic & Edge Cases
- **ETA-aligned weather:** Sample up to 6 evenly spaced waypoints from `route.waypoints` (always including start and end) and select the Bright Sky hourly entry closest to each waypoint's `etaIso`.
- **Weather hazard thresholds (pure, testable rules):**
  - `ice_risk`: `temperatureC <= 1` and `(precipitationMm > 0 || condition === "snow" || condition === "sleet")`
  - `heavy_rain`: `precipitationMm >= 4`
  - `strong_wind`: `windSpeedKmh >= 60`
  - `low_visibility`: `visibilityM !== null && visibilityM < 500`
- **Holiday *Reisewelle* rules:**
  - Public holiday on departure date or ±1 day (*Brückentag* / long weekend) → `moderate` or `high`.
  - School vacation start/end weekend (±2 days around start/end) in any crossed state → `high` congestion risk; mid-vacation → `moderate`.
- **Caching:** Bright Sky weather 10 min; alerts 3 min; holidays & school vacations 24h.

## Testing & Success Criteria
- Unit tests verify each weather hazard threshold, holiday transition-weekend detection, and deterministic `overallRisk` aggregation (`closuresCount > 0` or `extreme` alert → `high`).
- Partial upstream failure (e.g., `warnung.bund.de` timeout) still returns weather and holiday advisories with `degradedSources: ["nina"]`.
- Zero real HTTP calls in unit tests.
