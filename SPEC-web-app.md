# Spec: `web-app`

**Module ID:** `web-app` (depends on: `route-engine`, `autobahn-feed`, `trip-intelligence`, `fuel-ev-stops`)
**Map:** [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
**Design:** [DESIGN.md](./DESIGN.md) (Uber design system from getdesign.md, adapted for MapLibre & semantic alerts)

## Objective
Deliver a fast, responsive, bilingual (`EN`/`DE`) Next.js App Router PWA that combines all backend modules into an intuitive Autobahn Co-Pilot experience with an interactive MapLibre map, clear severity summary, webcam previews, fuel/EV stop cards, and saved trips.

## BFF Route Handlers (`src/app/api/`)
1. `GET /api/geocode?q={query}&lang={en|de}` → `PlaceSuggestion[]`
2. `GET /api/roads` → `string[]` (all Autobahn IDs from `autobahn-feed`)
3. `POST /api/trip`
   - Body (`zod`-validated): `{ origin: GeoPoint, destination: GeoPoint, departureIso: string, vehicleType: "e10" | "e5" | "diesel" | "ev" }`
   - Orchestrates `buildTripRoute` → parallel `getAutobahnFeed` + `getTripIntelligence` → `findRouteStops`
   - Returns unified `TripPlanResponse` with `degradedSources[]`
4. `GET /api/corridor/[roadId]?departureIso={iso}&vehicleType={type}`
   - Runs Corridor Mode for a single Autobahn (e.g., `/api/corridor/A3`)

## UI & UX Requirements
- **Visual System:** Follow [DESIGN.md](./DESIGN.md) strictly—Uber monochrome UI chrome (`#000000` / `#FFFFFF` / neutral grays), `#F3F3F3` input wells with `2px solid #000000` focus outlines and Uber-style origin-dot → destination-square connectors, `999px` pill interactive controls, tabular numerals for live figures, and chromatic hues isolated exclusively to semantic risk banners, fuel savings, and MapLibre markers.
- **Layout:** Desktop split view (left scrollable control/results panel + full-height MapLibre GL map); mobile bottom-sheet / tabbed map & list toggle so it works cleanly on phones.
- **Mode Switcher:**
  - **Trip Planner (A → B):** Origin/Destination autocomplete (`photon.komoot.io`), departure date/time picker, vehicle selector (`E10` / `E5` / `Diesel` / `EV`), quick preset German routes (e.g., *München → Hamburg*, *Frankfurt → Köln*, *Berlin → München*) for one-click exploration.
  - **Corridor Explorer:** Pick any Autobahn (`A1`, `A3`, `A7`, `A9`, ...) to inspect live closures, roadworks, webcams, and EV stations immediately.
- **Trip Summary Banner:** Prominent **Go / Caution / Expect Delays** (*Freie Fahrt / Vorsicht / Verzögerungen erwarten*) status pill, total distance/duration, Autobahnen used, and bulleted top reasons (closures, storm alerts, holiday wave).
- **Interactive MapLibre Map:**
  - Route polyline + colored clustered/distinct markers for: Closures (red), Roadworks (amber), Traffic Warnings (orange), Webcams (blue), Fuel/EV stops (emerald), Weather pins along route.
  - Layer visibility toggle pills on map.
  - Clicking a webcam pin opens a clean live snapshot preview modal.
  - Clicking a fuel stop shows price/L, brand, distance off-route, savings badge, and an external Google Maps / Apple Maps "Navigate" link.
- **Demo Price Transparency:** Whenever `isDemoPrices === true`, render a clear non-intrusive badge explaining prices are Tankerkönig demo values and how to add a free `TANKERKOENIG_API_KEY` in `.env.local`.
- **Bilingual (`EN` / `DE`):** Instant header toggle persisted in `localStorage`; all UI chrome, risk explanations, and labels switch immediately.
- **Saved Trips (`localStorage`):** Save/remove favorite A→B trips or corridors for 1-click reload.
- **PWA Basics:** `manifest.webmanifest`, proper viewport/theme metadata, installable on mobile.

## Non-Functional Targets & Success Criteria
- Initial page shell loads in < 1.5s locally; `/api/trip` returns within 3s on warm cache (and degrades gracefully if any single upstream exceeds 8s timeout).
- Zero console errors and zero hydration mismatches on desktop (1440px) and mobile (390px) viewports.
- Accessible keyboard navigation and focus states on all forms, layer toggles, and modals; sufficient WCAG AA contrast.
- Playwright E2E suite passes for:
  1. Planning an A→B trip and verifying summary banner, map route, roadworks list, and fuel stop cards render.
  2. Switching to Corridor Mode (`A3`) and opening a webcam preview.
  3. Switching `EN` ↔ `DE` and verifying visible copy updates.
  4. Saving and reloading a favorite trip from `localStorage`.
