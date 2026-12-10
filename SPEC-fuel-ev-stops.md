# Spec: `fuel-ev-stops`

**Module ID:** `fuel-ev-stops` (depends on: `route-engine`, `autobahn-feed`)
**Map:** [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)

## Objective
Recommend the best fuel or EV charging stops along a route—specifically helping drivers avoid overpriced motorway service stations (*Autobahnraststätten*) by surfacing cheaper open petrol stations just off Autobahn exits, or motorway fast-charging hubs for EVs.

## External Data Sources
1. **Live Fuel Prices (`tankerkoenig.de`):**
   - `GET https://creativecommons.tankerkoenig.de/json/list.php?lat={lat}&lng={lon}&rad={radKm}&type={e5|e10|diesel}&sort=price&apikey={key}`
   - Reads `process.env.TANKERKOENIG_API_KEY` (server-side only).
   - **Demo Fallback:** If `TANKERKOENIG_API_KEY` is unset, falls back to Tankerkönig's official demo key `00000000-0000-0000-0000-000000000002` and sets `isDemoPrices: true` so the UI clearly displays a **"Demo prices"** badge.
2. **Motorway EV Chargers:** Consumes `AutobahnFeedResult.evStations` from `autobahn-feed` (no additional API key required).

## Boundary Contract (Exported Interface)
```ts
export type VehicleFuelType = "e10" | "e5" | "diesel" | "ev";

export interface FuelStop {
  id: string;
  name: string;
  brand: string;
  street: string;
  place: string;
  postCode: string;
  point: { lat: number; lon: number };
  priceEur: number;
  fuelType: "e10" | "e5" | "diesel";
  isOpen: boolean;
  distanceFromRouteKm: number;
  routeProgressKm: number;
  savingsVsRouteAvgCents?: number; // Positive = cheaper than route average
}

export interface EvStop {
  id: string;
  roadId: string;
  title: string;
  subtitle?: string;
  description: string[];
  point: { lat: number; lon: number };
  maxPowerKw?: number;
  distanceFromRouteKm: number;
  routeProgressKm: number;
}

export interface FuelEvStopsResult {
  vehicleType: VehicleFuelType;
  isDemoPrices: boolean;
  routeAveragePriceEur?: number;
  fuelStops: FuelStop[];
  evStops: EvStop[];
  degradedSources: string[];
}
```

### Public Functions
- `findRouteStops(route: RouteContext, autobahnFeed: AutobahnFeedResult, vehicleType: VehicleFuelType): Promise<FuelEvStopsResult>`

## Key Logic & Edge Cases
- **Stop sampling (fuel):** Select up to 4 evenly spaced search anchors along `route.waypoints` (e.g., at ~25%, 50%, 75%, 90% of trip, or midpoint for short trips < 120 km), query `list.php` with `rad=8` km (within Tankerkönig's 25 km max), filter to `isOpen === true` and `price > 0`, deduplicate by station `id`, compute `distanceFromRouteKm`, and rank best picks per route segment by price (preferring stations ≤ 5 km off-route).
- **Price savings delta:** Calculate `routeAveragePriceEur` across all open stations returned along the route and attach `savingsVsRouteAvgCents` to each station so users immediately see how much they save by exiting.
- **Rate-limit hygiene:** Cache Tankerkönig responses in-memory for 300s keyed by rounded coordinates (`lat.toFixed(2), lon.toFixed(2), fuelType`) per Tankerkönig's fair-use guidelines (prices update every ~5 min).
- **EV mode:** When `vehicleType === "ev"`, skip Tankerkönig requests entirely and return sorted `EvStop[]` derived from `autobahnFeed.evStations` with `isDemoPrices: false`.

## Testing & Success Criteria
- Unit tests verify:
  - Demo-key fallback activates cleanly when `TANKERKOENIG_API_KEY` is missing and sets `isDemoPrices: true`.
  - Closed stations (`isOpen: false`) and `null`/zero prices are filtered out.
  - Duplicate stations from overlapping search radii are deduplicated, keeping closest route progress.
  - `savingsVsRouteAvgCents` calculation is accurate to nearest 0.1 cent.
  - `vehicleType === "ev"` makes zero calls to Tankerkönig.
- `TANKERKOENIG_API_KEY` is never referenced in client-side code.
