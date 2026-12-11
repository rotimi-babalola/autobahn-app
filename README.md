# Autobahn Co-Pilot

> Package: `autobahn-app`

A bilingual (`EN` / `DE`), mobile-first Progressive Web App (PWA) for planning smarter drives across Germany's Autobahn network. **Autobahn Co-Pilot** brings live motorway disruptions, arrival-time-aligned weather and civil protection alerts, regional holiday travel-wave (_Reisewelle_) risk, and cheaper off-exit fuel or motorway EV charging stops into one unified trip briefing and interactive map.

The project is designed to work **out of the box with zero mandatory API keys**: every public data feed is keyless except live petrol/diesel pricing, which automatically falls back to Tankerkönig's official demo key (and flags demo prices clearly in the UI) until you optionally add a free server-side key.

## Key Features

- **A → B Trip Planner & Corridor Explorer:** Plan full origin-to-destination drives across Germany—extracting traversed Autobahnen and crossed _Bundesländer_—or inspect a single motorway (`A1`, `A3`, `A7`, `A9`, …) directly.
- **Live Autobahn Conditions:** Roadworks (_Baustellen_), closures (_Sperrungen_), traffic warnings, live webcam snapshots, lorry parking, and EV chargers sourced from _Die Autobahn GmbH_ and spatially filtered to the active route corridor.
- **ETA-Aligned Trip Intelligence:** Hourly DWD weather matched to waypoint arrival times (flagging ice risk, heavy rain, strong wind, and fog/low visibility), official DWD and NINA civil/flood/police alerts, and _Bundesland_ public/school holiday (_Reisewelle_ / _Brückentag_) congestion scoring—distilled into a clear **Go / Caution / Expect Delays** (_Freie Fahrt / Vorsicht / Verzögerungen erwarten_) status.
- **Off-Exit Fuel Savings & EV Charging:** Surfaces open petrol stations (`E10`, `E5`, `Diesel`) near Autobahn exits via Tankerkönig—highlighting savings versus the route average so drivers can avoid overpriced motorway service areas (_Autobahnraststätten_)—or motorway fast-charging stops for EVs.
- **Bilingual Mobile-First PWA:** Instant `EN` ↔ `DE` language switch, locally saved favorite routes (`localStorage`), installable standalone PWA manifest, and an Uber-inspired monochrome interface where color is reserved strictly for semantic risk signals, fuel savings, and map markers.

## Project Status & Architecture

This repository follows a **spec-driven modular architecture**:

- **Scaffolded foundation:** Next.js 15 App Router shell, Uber monochrome design tokens (`src/app/globals.css`), PWA manifest and icons (`src/app/manifest.ts`, `public/`), and Vitest + Playwright tooling are set up and verified.
- **Specified domain & UI modules:** Five cleanly bounded modules are defined in dedicated specs and implemented incrementally in dependency order (`route-engine` → `autobahn-feed` & `trip-intelligence` → `fuel-ev-stops` → `web-app`).

| Module              | Responsibility                                                                                                                                                         | Depends on                      | Specification                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------- |
| `route-engine`      | Geocoding, OSRM routing, Autobahn ID extraction, ETA waypoint sampling, _Bundesland_ mapping, and direct corridor mode                                                 | —                               | [SPEC-route-engine.md](./SPEC-route-engine.md)           |
| `autobahn-feed`     | Caching and spatial corridor filtering for `verkehr.autobahn.de` roadworks, closures, warnings, webcams, parking, and EV stations                                      | `route-engine`                  | [SPEC-autobahn-feed.md](./SPEC-autobahn-feed.md)         |
| `trip-intelligence` | ETA-aligned Bright Sky (DWD) weather hazards, NINA alerts, holiday _Reisewelle_ congestion scoring, and overall trip risk summary                                      | `route-engine`                  | [SPEC-trip-intelligence.md](./SPEC-trip-intelligence.md) |
| `fuel-ev-stops`     | Tankerkönig off-exit fuel price sampling (with demo-key fallback), route-average savings calculation, and EV stop ranking                                              | `route-engine`, `autobahn-feed` | [SPEC-fuel-ev-stops.md](./SPEC-fuel-ev-stops.md)         |
| `web-app`           | Next.js BFF API routes (`/api/geocode`, `/api/roads`, `/api/trip`, `/api/corridor/[roadId]`), split-screen / bottom-sheet MapLibre UI, `EN`/`DE` i18n, and saved trips | All domain modules              | [SPEC-web-app.md](./SPEC-web-app.md)                     |

See [CAPABILITY-MAP.md](./CAPABILITY-MAP.md) for full architecture boundaries and build order, and [DESIGN.md](./DESIGN.md) for the Uber-inspired monochrome design system and semantic token rules.

### Project Structure

```text
.
├── src/
│   ├── app/                  # Next.js App Router layout, page, PWA manifest, global tokens (and planned /api/* BFF routes)
│   ├── modules/              # Planned domain modules (route-engine, autobahn-feed, trip-intelligence, fuel-ev-stops)
│   ├── components/           # Planned UI & MapLibre map components
│   ├── i18n/                 # Planned EN / DE dictionaries and language toggle
│   └── lib/                  # Planned HTTP cache/timeout helpers, geo math, and env config
├── public/                   # PWA icons (SVG, 192px, 512px, maskable, Apple touch icon)
├── tests/
│   ├── unit/                 # Vitest unit & contract tests (and planned fixtures/)
│   └── e2e/                  # Planned Playwright end-to-end flows
├── CAPABILITY-MAP.md         # Module dependency map, conventions, and engineering boundaries
├── DESIGN.md                 # Visual design tokens, typography, and component rules
├── SPEC-*.md                 # Module-level technical specifications
└── .env.example              # Optional server-side environment variable template
```

## External Data Sources

| Provider                                                 | Data Provided                                                                       | API Key                                         |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------- |
| _Die Autobahn GmbH_ (`verkehr.autobahn.de`)              | Roadworks, closures, traffic warnings, webcams, lorry parking, motorway EV stations | None                                            |
| Photon (`photon.komoot.io`) & OpenPLZ (`openplzapi.org`) | Germany-bounded place search, reverse geocoding, postcode / _Bundesland_ lookup     | None                                            |
| OSRM (`router.project-osrm.org`)                         | Driving route geometry, distance, duration, and road references                     | None (configurable base URL)                    |
| Bright Sky (`api.brightsky.dev`)                         | DWD hourly weather forecasts and official weather alerts                            | None                                            |
| NINA / Bund (`warnung.bund.de`)                          | Official MoWaS civil protection, flood (LHP), and police alerts                     | None                                            |
| `feiertage-api.de` & `mehr-schulferien.de`               | German public holidays and _Bundesland_ school vacation periods                     | None                                            |
| Tankerkönig (`creativecommons.tankerkoenig.de`)          | Live `E5`, `E10`, and `Diesel` station prices (MTS-K)                               | Optional free key (automatic demo-key fallback) |
| OpenFreeMap / OpenStreetMap                              | Vector map tiles for MapLibre GL JS                                                 | None                                            |

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript 5.8 (`strict: true`)
- **Styling & Design System:** Tailwind CSS v4 + custom monochrome and semantic CSS tokens ([DESIGN.md](./DESIGN.md))
- **Validation:** Zod (external API responses and BFF request schemas)
- **Maps (planned in `web-app`):** MapLibre GL JS with free OpenFreeMap / OSM vector tiles
- **Testing & Quality:** Vitest + V8 coverage, Playwright E2E, ESLint 9 (`eslint-config-next`), Prettier

## Getting Started

### Prerequisites

- **Node.js 20.11+** (Node 22 LTS recommended)
- **npm**

### Setup & Local Development

1. Install dependencies:

   ```bash
   npm install
   ```

2. Optionally copy the environment template if you want live Tankerkönig fuel prices or a custom OSRM server:

   ```bash
   cp .env.example .env.local
   ```

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open `http://localhost:3000` in your browser.

## Environment Variables

All environment variables are **optional** and **server-only** (see [.env.example](./.env.example)):

| Variable               | Required               | Default                                                       | Description                                                                                                                                                                  |
| ---------------------- | ---------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TANKERKOENIG_API_KEY` | Optional (server-only) | Tankerkönig demo key (`00000000-0000-0000-0000-000000000002`) | Free API key from https://creativecommons.tankerkoenig.de/. When omitted, the server falls back to Tankerkönig's official demo key and flags `isDemoPrices: true` in the UI. |
| `OSRM_BASE_URL`        | Optional (server-only) | `https://router.project-osrm.org`                             | Custom OSRM driving router base URL override.                                                                                                                                |

> **Security:** Never expose server keys using a `NEXT_PUBLIC_` prefix, and never commit `.env.local`.

## Scripts & Quality Gates

| Script                  | Description                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `npm run dev`           | Start the local Next.js development server                                              |
| `npm run build`         | Build the production Next.js bundle                                                     |
| `npm run start`         | Start the built production server                                                       |
| `npm run typecheck`     | Generate Next.js route types and run TypeScript checks (`next typegen && tsc --noEmit`) |
| `npm run lint`          | Run ESLint across the repository                                                        |
| `npm test`              | Run unit tests once (`vitest run`)                                                      |
| `npm run test:watch`    | Run Vitest in interactive watch mode                                                    |
| `npm run test:coverage` | Run unit tests with a V8 coverage report                                                |
| `npm run test:e2e`      | Run Playwright end-to-end tests                                                         |
| `npm run format`        | Format files with Prettier                                                              |
| `npm run format:check`  | Verify Prettier formatting across the project                                           |

## Engineering Conventions

- **Graceful partial degradation:** Slow or unavailable upstream APIs are isolated and surfaced via `degradedSources[]` rather than failing an entire trip request.
- **Strict boundary validation:** Every external API payload and route handler input is validated at runtime with `zod`.
- **Server-side BFF boundary:** Client components talk to Next.js `/api/*` routes rather than calling third-party APIs directly.
- **Zero-network unit tests:** Geo math, risk scoring, and upstream adapters are tested deterministically with mocked fixtures (`>= 85%` line coverage target on domain modules).
