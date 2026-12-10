# Spec: `autobahn-feed`

**Module ID:** `autobahn-feed` (depends on: `route-engine`)
**Map:** [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)

## Objective
Fetch, normalize, cache, and spatially filter live motorway data from *Die Autobahn GmbH* (`verkehr.autobahn.de`) for all Autobahnen traversed by a `RouteContext`.

## External Data Source (No API Key)
Base URL: `https://verkehr.autobahn.de/o/autobahn`
- `GET /` → list of valid Autobahn IDs (`["A1", "A2", ...]`)
- `GET /{roadId}/services/roadworks`
- `GET /{roadId}/services/closure`
- `GET /{roadId}/services/warning`
- `GET /{roadId}/services/webcam`
- `GET /{roadId}/services/parking_lorry`
- `GET /{roadId}/services/electric_charging_station`

## Boundary Contract (Exported Interface)
```ts
export type AutobahnEventKind =
  | "roadwork"
  | "closure"
  | "warning"
  | "webcam"
  | "parking"
  | "ev_charging";

export interface AutobahnItem {
  id: string;
  roadId: string;
  kind: AutobahnEventKind;
  title: string;
  subtitle?: string;
  description: string[];
  point: { lat: number; lon: number };
  isBlocked: boolean;
  startTimestamp?: string;
  extent?: string;
  imageUrl?: string;        // For webcams
  streamUrl?: string;       // For webcams if present
  maxPowerKw?: number;      // Parsed from EV station description when available
  distanceToRouteKm?: number;
}

export interface AutobahnFeedResult {
  roadsQueried: string[];
  roadworks: AutobahnItem[];
  closures: AutobahnItem[];
  warnings: AutobahnItem[];
  webcams: AutobahnItem[];
  parking: AutobahnItem[];
  evStations: AutobahnItem[];
  degradedSources: string[]; // Roads/endpoints that timed out or failed
}
```

### Public Functions
- `listAutobahnRoads(): Promise<string[]>` (cached 24h)
- `getAutobahnFeed(route: RouteContext, options?: { corridorKm?: number }): Promise<AutobahnFeedResult>`

## Key Logic & Edge Cases
- **Corridor filtering:** In `trip` mode, keep only items within `corridorKm` (default `3 km`) of `route.geometry` using `distancePointToPolylineKm`, sorted by progression along the route. In `corridor` mode, return all items for the selected Autobahn.
- **Caching:** Cache per `(roadId, service)` for 120s (`warning`, `closure`, `webcam`) and 300s (`roadworks`, `parking_lorry`, `electric_charging_station`) to keep latency low and be polite to `verkehr.autobahn.de`.
- **Concurrency & partial failure:** Query road services via `Promise.allSettled` with bounded concurrency (max 6 concurrent requests); record any failed endpoint in `degradedSources` instead of failing the entire trip.
- **Coordinate normalization:** `verkehr.autobahn.de` returns coordinates as strings (`{ lat: "50.123", long: "8.654" }`); parse strictly to numbers and drop malformed entries safely.

## Testing & Success Criteria
- Unit tests verify string-to-number coordinate parsing (`long` → `lon`), spatial corridor filtering (keeps items ≤ 3 km, drops items on opposite ends of the same Autobahn), and EV kW extraction where present.
- Partial failure test: if one service returns HTTP 500 or times out, remaining services still populate and `degradedSources` reports the failed key.
- Caching prevents duplicate upstream calls for identical `(roadId, service)` within TTL.
