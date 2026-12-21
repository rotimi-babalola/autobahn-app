# Autobahn Co-Pilot

> Package: `autobahn-app`

A bilingual (`EN` / `DE`), mobile-first Progressive Web App (PWA) for planning smarter drives across Germany's Autobahn network. **Autobahn Co-Pilot** brings live motorway disruptions, arrival-time-aligned weather and civil protection alerts, regional holiday travel-wave (_Reisewelle_) risk, and cheaper off-exit fuel or motorway EV charging stops into one unified trip briefing and interactive map.

The shipped V1 application works **out of the box with zero mandatory API keys**: every external data feed and map tile source is keyless except live petrol/diesel pricing, which automatically falls back to Tankerkönig's official demo key—and displays a clear **`Demo prices`** (`Demopreise` in DE) transparency badge in the UI when `isDemoPrices: true`—until you optionally add a free server-only key in `.env.local`.

## Shipped V1 Capabilities

- **A → B Trip Planner & Corridor Explorer:** Plan full origin-to-destination drives across Germany—extracting traversed Autobahnen, ETA-aligned route waypoints, and crossed _Bundesländer_—or inspect a single motorway (`A1`, `A3`, `A7`, `A9`, …) directly, with quick German route presets and major Autobahn shortcuts.
- **Live Autobahn Conditions:** Roadworks (_Baustellen_), closures (_Sperrungen_), traffic warnings, lorry parking, and motorway EV chargers sourced from _Die Autobahn GmbH_ and spatially filtered to the active route corridor.
- **ETA-Aligned Trip Intelligence:** Hourly DWD weather matched to waypoint arrival times (flagging ice/snow risk, heavy rain, strong wind, and fog/low visibility), official DWD and NINA civil protection/flood/police alerts, and _Bundesland_ public/school holiday (_Reisewelle_ / _Brückentag_) congestion scoring—distilled into a clear **Go / Caution / Expect Delays** (_Freie Fahrt / Vorsicht / Verzögerungen erwarten_) risk banner.
- **Off-Exit Fuel Savings & EV Charging:** Surfaces open petrol stations (`E10`, `E5`, `Diesel`) near Autobahn exits via Tankerkönig—highlighting savings versus the route average so drivers can avoid overpriced motorway service areas (_Autobahnraststätten_)—or motorway fast-charging stops for EVs, complete with one-tap Google Maps and Apple Maps navigation links.
- **Interactive MapLibre Map & Layered Controls:** Renders Germany overview, active routes, and clustered markers over keyless OpenFreeMap Positron vector tiles, with toggleable layers (Closures, Warnings, Roadworks, Fuel / EV, Weather), bidirectional list-to-map focus, an accessible selection detail popup, and a graceful fallback when WebGL or map styles are unavailable.
- **Bilingual, Accessible Mobile-First PWA:** Instant `EN` ↔ `DE` language switching persisted to `localStorage`, locally saved favorite trips and corridors (`localStorage`), desktop split-screen and mobile bottom-sheet Map/List views, WCAG AA contrast and keyboard focus support, and an installable standalone PWA manifest.

## Architecture & Five-Module Design

**Autobahn Co-Pilot V1** ships all five cleanly bounded domain and web modules in strict dependency order (`route-engine` → `autobahn-feed` & `trip-intelligence` → `fuel-ev-stops` → `web-app`), with Next.js Route Handlers acting as a server-side BFF boundary so third-party upstream requests and optional server secrets never run in the browser.

| Module              | Responsibility                                                                                                                                                                    | Depends on                      | Specification                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------- |
| `route-engine`      | Germany-bounded geocoding (with fallback providers), OSRM routing, Autobahn ID extraction, ETA waypoint sampling, _Bundesland_ mapping, and direct corridor mode                  | —                               | [SPEC-route-engine.md](./SPEC-route-engine.md)           |
| `autobahn-feed`     | Cached `verkehr.autobahn.de` client and spatial corridor filtering for roadworks, closures, warnings, lorry parking, and motorway EV charging stations                            | `route-engine`                  | [SPEC-autobahn-feed.md](./SPEC-autobahn-feed.md)         |
| `trip-intelligence` | ETA-aligned Bright Sky (DWD) weather hazards, merged DWD & NINA alerts, holiday _Reisewelle_ / _Brückentag_ congestion scoring, and overall trip risk summary                     | `route-engine`                  | [SPEC-trip-intelligence.md](./SPEC-trip-intelligence.md) |
| `fuel-ev-stops`     | Tankerkönig off-exit fuel price sampling (with automatic demo-key fallback), route-average savings calculation, and Autobahn EV fast-charger ranking                              | `route-engine`, `autobahn-feed` | [SPEC-fuel-ev-stops.md](./SPEC-fuel-ev-stops.md)         |
| `web-app`           | Next.js BFF API routes (`/api/geocode`, `/api/roads`, `/api/trip`, `/api/corridor/[roadId]`), responsive MapLibre split-screen / bottom-sheet UI, `EN`/`DE` i18n, and saved trips | All domain modules              | [SPEC-web-app.md](./SPEC-web-app.md)                     |

See [CAPABILITY-MAP.md](./CAPABILITY-MAP.md) for module boundaries and build order, and [DESIGN.md](./DESIGN.md) for the Uber-inspired monochrome design system and semantic color tokens.

### Repository Layout

```text
.
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── _lib/                 # Shared BFF response/error helpers & trip-plan orchestrator
│   │   │   ├── geocode/route.ts      # GET /api/geocode (Germany-bounded place search)
│   │   │   ├── roads/route.ts        # GET /api/roads (Autobahn catalog)
│   │   │   ├── trip/route.ts         # POST /api/trip (full A → B trip briefing)
│   │   │   └── corridor/[roadId]/route.ts  # GET /api/corridor/[roadId] (direct corridor mode)
│   │   ├── globals.css               # Monochrome design tokens, semantic risk colors & layout styles
│   │   ├── layout.tsx                # Root layout, metadata, and i18n provider shell
│   │   ├── manifest.ts               # Standalone PWA web app manifest
│   │   └── page.tsx                  # Main Autobahn Co-Pilot entry page
│   ├── modules/
│   │   ├── route-engine/             # Geocoding, OSRM routing, ETA waypoints, Bundesland & corridor geometry data
│   │   ├── autobahn-feed/            # Die Autobahn GmbH client, Zod schemas & spatial corridor filtering
│   │   ├── trip-intelligence/        # Bright Sky weather, DWD/NINA alert merge, holiday scoring & risk engine
│   │   └── fuel-ev-stops/            # Tankerkönig client + demo fallback, stop anchors & EV/fuel ranking
│   ├── components/                   # AppShell, forms, MapLibre map engine/layers/popup, timeline, stop cards & DemoPriceBadge
│   ├── i18n/                         # Typed EN / DE dictionaries, locale formatters, provider & language toggle
│   ├── lib/                          # Zod API schemas, HTTP cache/timeout helper, geo math, server env, navigation & saved trips
│   └── types/                        # Shared TripPlan domain and BFF API TypeScript contracts (trip-plan.ts)
├── public/                           # PWA icons (SVG, 192px, 512px, maskable, Apple touch icon)
├── tests/
│   ├── fixtures/                     # Recorded JSON fixtures (Autobahn, holidays, OpenPLZ, OSRM, Photon, Tankerkönig, weather/NINA)
│   ├── unit/                         # Vitest unit, BFF contract, component, i18n & WCAG accessibility audit suites
│   └── e2e/                          # Deterministic offline Playwright E2E harness & cross-viewport suites
├── CAPABILITY-MAP.md                 # Module dependency map, conventions, and engineering boundaries
├── DESIGN.md                         # Visual design tokens, typography, and component rules
├── SPEC-*.md                         # Module-level technical specifications
├── vitest.config.ts                  # Vitest configuration with enforced >= 85% V8 line coverage gate
├── playwright.config.ts              # Playwright desktop (1440×900) & mobile (390×844) Chromium config
└── .env.example                      # Optional server-only environment variable template
```

## External Data Sources & Map Tiles

| Provider                                                                                                                                          | Data Provided                                                                       | API Key                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------- |
| _Die Autobahn GmbH_ (`verkehr.autobahn.de`)                                                                                                       | Roadworks, closures, traffic warnings, lorry parking, motorway EV charging stations | None                                            |
| Photon (`photon.komoot.io`), Open-Meteo (`geocoding-api.open-meteo.com`), Nominatim (`nominatim.openstreetmap.org`), & OpenPLZ (`openplzapi.org`) | Germany-bounded place search (with fallbacks), reverse geocoding, postcode / state  | None                                            |
| OSRM (`router.project-osrm.org`)                                                                                                                  | Driving route geometry, distance, duration, and road references                     | None (configurable via `OSRM_BASE_URL`)         |
| Bright Sky (`api.brightsky.dev`)                                                                                                                  | DWD hourly weather forecasts and official weather alerts                            | None                                            |
| NINA / Bund (`warnung.bund.de`)                                                                                                                   | Official MoWaS civil protection, flood (LHP), and police alerts                     | None                                            |
| `feiertage-api.de` & `mehr-schulferien.de`                                                                                                        | German public holidays and _Bundesland_ school vacation periods                     | None                                            |
| Tankerkönig (`creativecommons.tankerkoenig.de`)                                                                                                   | Live `E5`, `E10`, and `Diesel` station prices (MTS-K)                               | Optional free key (automatic demo-key fallback) |
| OpenFreeMap (`tiles.openfreemap.org/styles/positron`) / OpenStreetMap                                                                             | Positron vector map style and tiles for MapLibre GL JS                              | None                                            |

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript 5.8 (`strict: true`)
- **Styling & Design System:** Tailwind CSS v4 + custom monochrome and semantic CSS tokens ([DESIGN.md](./DESIGN.md))
- **Maps:** MapLibre GL JS (`maplibre-gl`) with keyless OpenFreeMap / OpenStreetMap vector tiles
- **Validation:** Zod (external upstream payloads, server environment variables, and `/api/*` request contracts)
- **Testing & Quality:** Vitest + V8 coverage (`>= 85%` line gate), Playwright E2E (desktop & mobile Chromium), ESLint 9 (`eslint-config-next`), Prettier

## Getting Started

### Prerequisites

- **Node.js 20.11+** (Node 22 LTS recommended)
- **pnpm**

### Local Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Install Playwright's Chromium browser (required once before running `pnpm run test:e2e`):

   ```bash
   pnpm exec playwright install chromium
   ```

3. Optionally create `.env.local` from the template if you want live Tankerkönig MTS-K fuel prices or a custom OSRM router:

   ```bash
   cp .env.example .env.local
   ```

4. Start the local development server:

   ```bash
   pnpm run dev
   ```

5. Open `http://localhost:3000` in your browser.

## Environment Variables

All environment variables are **optional**, **server-only** (enforced at runtime via `server-only` in `src/lib/env.ts`), and configured locally in `.env.local` (see [.env.example](./.env.example)):

| Variable               | Required               | Default                                                       | Description                                                                                                                                                                                                                                                                               |
| ---------------------- | ---------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TANKERKOENIG_API_KEY` | Optional (server-only) | Tankerkönig demo key (`00000000-0000-0000-0000-000000000002`) | Free API key from https://creativecommons.tankerkoenig.de/. When omitted (or set to the demo key), the server automatically falls back to Tankerkönig's official demo key and sets `isDemoPrices: true`, showing the **`Demo prices`** (`Demopreise` in DE) transparency badge in the UI. |
| `OSRM_BASE_URL`        | Optional (server-only) | `https://router.project-osrm.org`                             | Optional HTTP/HTTPS base URL override for a custom or self-hosted OSRM routing backend (without query parameters or hash fragments).                                                                                                                                                      |

> **Security:** Never expose server secrets via `NEXT_PUBLIC_*` environment variables, and never commit `.env.local` to version control (`.env.local` is gitignored).

## Scripts & Quality Gates

| Script                   | Description                                                                                                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm run dev`           | Start the local Next.js development server at `http://localhost:3000`                                                                                                                                              |
| `pnpm run build`         | Build the production Next.js bundle                                                                                                                                                                                |
| `pnpm run start`         | Start the built production Next.js server                                                                                                                                                                          |
| `pnpm run typecheck`     | Generate Next.js route types and run strict TypeScript checks (`next typegen && tsc --noEmit`)                                                                                                                     |
| `pnpm run lint`          | Run ESLint across the repository                                                                                                                                                                                   |
| `pnpm run format`        | Format repository files with Prettier                                                                                                                                                                              |
| `pnpm run format:check`  | Verify Prettier formatting across the repository                                                                                                                                                                   |
| `pnpm test`              | Run Vitest unit, contract, component, and accessibility audit tests once (`vitest run`)                                                                                                                            |
| `pnpm run test:watch`    | Run Vitest in interactive watch mode                                                                                                                                                                               |
| `pnpm run test:coverage` | Run unit tests with V8 coverage and enforce the **`>= 85%` line coverage gate** across domain modules (`src/modules/**`) and shared utilities (`src/lib/**`)                                                       |
| `pnpm run test:e2e`      | Run the deterministic offline Playwright E2E suite (mocked `/api/*` responses + local MapLibre style stub) across **desktop (`1440px`, `desktop-chromium`)** and **mobile (`390px`, `mobile-chromium`)** viewports |

### Full V1 Release Verification Gate

Run the complete local verification suite before shipping or cutting a release:

```bash
pnpm run format:check
pnpm run typecheck
pnpm run lint
pnpm run test:coverage
pnpm run test:e2e
pnpm run build
```

## Engineering Conventions

- **Graceful partial degradation:** Slow or unavailable upstream APIs are isolated per source and surfaced via `degradedSources[]` rather than failing an entire trip request.
- **Strict boundary validation:** Every external API payload, server environment variable, and `/api/*` request is validated at runtime with `zod`.
- **Server-side BFF boundary:** Client components talk exclusively to Next.js `/api/*` routes rather than calling third-party data APIs directly.
- **Deterministic zero-network testing:** Unit tests mock upstream feeds with recorded fixtures in `tests/fixtures/` (`>= 85%` line coverage gate), and Playwright E2E tests intercept `/api/*` and OpenFreeMap style requests offline so both desktop (`1440px`) and mobile (`390px`) suites run reliably without external network calls.
