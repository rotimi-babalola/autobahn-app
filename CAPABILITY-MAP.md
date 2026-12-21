# Capability Map: `autobahn-app`

Bilingual (`EN`/`DE`) Autobahn Trip & Fuel/EV Co-Pilot built with Next.js (App Router), TypeScript, Tailwind CSS, and MapLibre GL JS.

## Module Table

| Module ID | Responsibility | Depends on | Spec |
|---|---|---|---|
| `route-engine` | Geocode places (`photon.komoot.io`), compute A→B route & extract Autobahn IDs/waypoints (OSRM), map waypoints to German states (*Bundesländer*), support direct corridor mode | — | [SPEC-route-engine.md](./SPEC-route-engine.md) |
| `autobahn-feed` | Query & cache `verkehr.autobahn.de` (roadworks, closures, warnings, parking, EV stations) and filter items within corridor distance of the route | `route-engine` | [SPEC-autobahn-feed.md](./SPEC-autobahn-feed.md) |
| `trip-intelligence` | Sample ETA-aligned DWD weather (`brightsky.dev`), fetch active NINA/DWD alerts (`warnung.bund.de`), evaluate Bundesland public/school holiday congestion risk (`feiertage-api.de`, `mehr-schulferien.de`), and compute trip risk summary | `route-engine` | [SPEC-trip-intelligence.md](./SPEC-trip-intelligence.md) |
| `fuel-ev-stops` | Query `tankerkoenig.de` around route stop intervals (with official demo-key fallback), combine with Autobahn EV chargers, rank cheapest/best stops by vehicle type | `route-engine`, `autobahn-feed` | [SPEC-fuel-ev-stops.md](./SPEC-fuel-ev-stops.md) |
| `web-app` | Next.js App Router BFF endpoints, bilingual (`EN`/`DE`) mobile-first PWA UI, MapLibre interactive map with layered toggles, route events timeline, stop cards, and `localStorage` saved trips | `route-engine`, `autobahn-feed`, `trip-intelligence`, `fuel-ev-stops` | [SPEC-web-app.md](./SPEC-web-app.md) |

**Build order:** `route-engine` → `autobahn-feed`, `trip-intelligence` (parallel) → `fuel-ev-stops` → `web-app`

---

## Shared Project Architecture & Conventions

### Tech Stack
- **Framework:** Next.js 15+ (App Router), React 19, TypeScript (strict mode)
- **Styling:** Tailwind CSS v4 — Uber monochrome design system ([DESIGN.md](./DESIGN.md))
- **Map:** MapLibre GL JS (`maplibre-gl`) with free OpenFreeMap / OSM vector tiles (no API token)
- **Validation:** `zod` for all external API responses and route handler query/body inputs
- **i18n:** Lightweight typed `EN` / `DE` dictionary (`src/i18n/`) with client toggle persisted to `localStorage`
- **Testing:** Vitest (unit + integration with mocked upstream fixtures), Playwright (E2E)
- **Linting / Formatting:** ESLint (`next/core-web-vitals`, `next/typescript`) + Prettier

### Commands
```bash
Dev:        pnpm run dev
Build:      pnpm run build
Typecheck:  pnpm run typecheck          # tsc --noEmit
Lint:       pnpm run lint               # eslint .
Test:       pnpm test                   # vitest run
Test Watch: pnpm run test:watch         # vitest
Coverage:   pnpm run test:coverage      # vitest run --coverage
E2E:        pnpm run test:e2e           # playwright test
```

### Project Structure
```text
src/
├── app/                     # Next.js App Router pages, layout, PWA manifest, API Route Handlers
│   ├── api/                 # Server-side BFF endpoints (/api/geocode, /api/route, /api/trip, /api/corridor/[roadId])
│   ├── layout.tsx
│   └── page.tsx
├── modules/
│   ├── route-engine/        # Geocoding, OSRM routing, corridor sampling, Bundesland detection
│   ├── autobahn-feed/       # verkehr.autobahn.de client, spatial corridor filter, types
│   ├── trip-intelligence/   # Bright Sky weather, NINA alerts, holiday/Reisewelle risk scoring
│   └── fuel-ev-stops/       # Tankerkönig client + demo fallback, EV stop aggregation & ranking
├── components/              # MapLibre map, trip form, severity drawer, route timeline, stop cards
├── i18n/                    # Typed EN / DE dictionaries and hook
└── lib/                     # Shared fetch-with-timeout/cache, haversine/corridor geo math, env config
tests/
├── fixtures/                # Recorded JSON fixtures for upstream APIs
├── unit/                    # Per-module unit & contract tests
└── e2e/                     # Playwright flows
```

### Code Style
- Strict TypeScript (`strict: true`, no `any`, no unvalidated upstream payloads).
- Validate external API responses with `zod` at module boundaries; return typed result objects with graceful partial degradation (e.g., if NINA alerts fail, trip still renders with a non-blocking source warning).
- Prefer pure functions for geo math, filtering, and risk scoring so unit tests need no network calls.

```ts
// Example upstream adapter pattern
import { z } from "zod";
import { fetchJsonWithCache } from "@/lib/http";

const AutobahnRoadsSchema = z.object({
  roads: z.array(z.string()),
});

export async function listAutobahnen(): Promise<string[]> {
  const raw = await fetchJsonWithCache(
    "https://verkehr.autobahn.de/o/autobahn/",
    { ttlSeconds: 3600, timeoutMs: 8000 }
  );
  return AutobahnRoadsSchema.parse(raw).roads;
}
```

### Testing Strategy
- **Unit tests (`tests/unit/`):** Pure logic (corridor distance math, Autobahn ID extraction from OSRM steps, ETA waypoint sampling, holiday overlap scoring, fuel price delta ranking) and upstream adapters mocked via `vi.stubGlobal("fetch", ...)` against real fixtures in `tests/fixtures/`.
- **Coverage target:** >= 85% line coverage across `src/modules/**` and `src/lib/**`.
- **E2E tests (`tests/e2e/`):** Critical user flows (A→B trip planning, Corridor Mode, language switch EN↔DE, demo-price badge when Tankerkönig key is absent) with mocked `/api/*` responses for deterministic CI runs.

### Boundaries
- **Always do:**
  - Follow [DESIGN.md](./DESIGN.md) for all UI chrome, typography, pill controls, and isolated semantic alert/map tokens.
  - Validate every incoming API request parameter and external API payload with `zod`.
  - Keep `TANKERKOENIG_API_KEY` server-only (never expose in client bundles or `NEXT_PUBLIC_*` vars).
  - Degrade gracefully per data source (one slow/failing upstream must never crash the whole trip response).
  - Run `pnpm run typecheck`, `pnpm run lint`, and `pnpm test` before finishing any task.
- **Ask first:**
  - Adding a database, authentication, or paid/token-gated external APIs (e.g., Mapbox, Google Maps).
  - Adding major new dependencies outside the declared tech stack.
  - Changing module boundaries or dependency direction in this Capability Map.
- **Never do:**
  - Commit `.env.local` or real API keys.
  - Call third-party APIs directly from client components when a server BFF route exists.
  - Delete or skip failing tests to reach green.
