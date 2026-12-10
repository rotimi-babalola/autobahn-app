# Spec: `route-engine`

**Module ID:** `route-engine` (depends on: none)
**Map:** [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)

## Objective
Turn user input—either an **A → B trip** (origin + destination + departure time) or a **Direct Corridor** (e.g., `A3`)—into a normalized `RouteContext` containing geometry, ordered Autobahn IDs, ETA-stamped sample waypoints, and the German federal states (*Bundesländer*) crossed.

## External Data Sources (No API Keys)
1. **Geocoding:** `https://photon.komoot.io/api/?q={query}&limit=6&lang={de|en}&bbox=5.86,47.27,15.04,55.06` (bounded to Germany; reverse geocoding via `/reverse?lat=...&lon=...`).
2. **Driving Route:** OSRM public routing (`https://router.project-osrm.org/route/v1/driving/{lon1},{lat1};{lon2},{lat2}?overview=full&geometries=geojson&steps=true`) with configurable `OSRM_BASE_URL` env override.
3. **Postcode / State lookup (optional fallback):** `https://openplzapi.org/de/Localities` for mapping postcodes/municipalities to Bundesland codes (`BW`, `BY`, `BE`, `BB`, `HB`, `HH`, `HE`, `MV`, `NI`, `NW`, `RP`, `SL`, `SN`, `ST`, `SH`, `TH`).

## Boundary Contract (Exported Interface)
```ts
export type BundeslandCode =
  | "BW" | "BY" | "BE" | "BB" | "HB" | "HH" | "HE" | "MV"
  | "NI" | "NW" | "RP" | "SL" | "SN" | "ST" | "SH" | "TH";

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface PlaceSuggestion {
  label: string;
  city?: string;
  postcode?: string;
  state?: BundeslandCode;
  point: GeoPoint;
}

export interface RouteWaypoint {
  point: GeoPoint;
  distanceFromStartKm: number;
  etaIso: string; // ISO-8601 UTC timestamp based on departure + cumulative duration
  state?: BundeslandCode;
}

export interface RouteContext {
  mode: "trip" | "corridor";
  origin?: PlaceSuggestion;
  destination?: PlaceSuggestion;
  departureIso: string;
  distanceKm: number;
  durationMinutes: number;
  geometry: GeoPoint[];          // Simplified polyline for map & corridor filtering
  autobahnIds: string[];         // Unique ordered Autobahn refs, e.g. ["A3", "A9"]
  waypoints: RouteWaypoint[];    // Sampled every ~50 km (min 2, max 12) + start/end
  statesCrossed: BundeslandCode[];
}
```

### Public Functions
- `searchPlaces(query: string, lang: "en" | "de"): Promise<PlaceSuggestion[]>`
- `buildTripRoute(origin: GeoPoint, destination: GeoPoint, departureIso: string): Promise<RouteContext>`
- `buildCorridorRoute(roadId: string, departureIso: string): Promise<RouteContext>`
- `distancePointToPolylineKm(point: GeoPoint, polyline: GeoPoint[]): number`

## Key Logic & Edge Cases
- **Autobahn extraction:** Parse `step.ref` from OSRM steps (e.g., `"A 3;E 35"`, `"A9"`) into normalized Autobahn IDs (`/^A\s?(\d{1,3})$/i` → `"A3"`, `"A9"`), preserving order of appearance and deduplicating.
- **Bundesland resolution:** Reverse-geocode sampled waypoints (or map via Photon `state` property / bundled lightweight German state lookup) into canonical `BundeslandCode` values; tolerate unknown states without failing the route.
- **Corridor mode:** When the user selects e.g. `A7` directly without A→B endpoints, `autobahnIds` is `["A7"]`, `geometry` is derived lazily or left empty so `autobahn-feed` returns all items on `A7` without spatial clipping.
- **Timeouts & errors:** Abort upstream fetches after 8s; return structured error codes (`GEOCODE_EMPTY`, `ROUTE_NOT_FOUND`, `UPSTREAM_UNAVAILABLE`).

## Testing & Success Criteria
- Unit tests cover Autobahn `ref` parsing (`"A 3; E 35"`, `"A100"`, `"B 2"` ignored), waypoint sampling intervals (short 20 km trip vs. 750 km Munich–Hamburg trip), and `distancePointToPolylineKm` accuracy within ±50m.
- `searchPlaces("München", "de")` returns valid `PlaceSuggestion[]` with Germany bounding box applied.
- `buildTripRoute` produces valid `RouteContext` with monotonic `etaIso` timestamps and deduplicated `autobahnIds`.
- Zero external network calls in unit tests (all responses fixture-mocked).
