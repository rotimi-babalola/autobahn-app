import "server-only";
import { normalizeAutobahnId, toAutobahnSlug } from "@/lib/domain";

/**
 * Lightweight, edge- and server-safe static catalog of all 119 German
 * Bundesautobahnen bundled in `corridor-geometries.json` (numeric order).
 *
 * Parity with `listStaticCorridorRoadIds()` is enforced by unit tests so
 * Edge Middleware can check membership without bundling 100 KB of route
 * geometry coordinates and without leaking this list into client bundles.
 *
 * This catalog is also the offline allowlist for dynamic corridor Open Graph
 * cards (`/[locale]/autobahn/[roadId]/opengraph-image`), which intentionally
 * perform zero external network fetches. Keep this list synchronized with
 * `corridor-geometries.json` whenever new Bundesautobahnen are added so
 * live-only corridors also receive dynamic OG images.
 */
export const STATIC_AUTOBAHN_ROADS: readonly string[] = Object.freeze([
  "A1",
  "A2",
  "A3",
  "A4",
  "A5",
  "A6",
  "A7",
  "A8",
  "A9",
  "A10",
  "A11",
  "A12",
  "A13",
  "A14",
  "A15",
  "A17",
  "A19",
  "A20",
  "A21",
  "A23",
  "A24",
  "A25",
  "A26",
  "A27",
  "A28",
  "A29",
  "A30",
  "A31",
  "A33",
  "A36",
  "A37",
  "A38",
  "A39",
  "A40",
  "A42",
  "A43",
  "A44",
  "A45",
  "A46",
  "A48",
  "A49",
  "A52",
  "A57",
  "A59",
  "A60",
  "A61",
  "A62",
  "A63",
  "A64",
  "A65",
  "A66",
  "A67",
  "A70",
  "A71",
  "A72",
  "A73",
  "A81",
  "A92",
  "A93",
  "A94",
  "A95",
  "A96",
  "A98",
  "A99",
  "A100",
  "A103",
  "A111",
  "A113",
  "A114",
  "A115",
  "A117",
  "A143",
  "A210",
  "A215",
  "A226",
  "A255",
  "A261",
  "A270",
  "A280",
  "A281",
  "A293",
  "A352",
  "A369",
  "A391",
  "A392",
  "A445",
  "A448",
  "A480",
  "A485",
  "A516",
  "A524",
  "A535",
  "A542",
  "A544",
  "A553",
  "A555",
  "A559",
  "A560",
  "A562",
  "A565",
  "A571",
  "A573",
  "A602",
  "A620",
  "A623",
  "A643",
  "A648",
  "A650",
  "A656",
  "A659",
  "A661",
  "A671",
  "A672",
  "A831",
  "A861",
  "A864",
  "A952",
  "A980",
  "A995",
]);

const STATIC_AUTOBAHN_ROAD_SET: ReadonlySet<string> = new Set(STATIC_AUTOBAHN_ROADS);
const CANONICAL_AUTOBAHN_SLUG_REGEX = /^a\d{1,3}$/;

export function isKnownStaticAutobahnId(roadId: string): boolean {
  return STATIC_AUTOBAHN_ROAD_SET.has(roadId);
}

/**
 * Strictly resolves a canonical lowercase corridor slug (e.g. `"a3"`, `"a995"`)
 * against the bundled static Autobahn catalog with zero decoding, trimming, or
 * casing tolerance. Returns the normalized uppercase road ID (e.g. `"A3"`) or
 * `undefined` for any non-canonical or unknown slug.
 */
export function resolveCanonicalStaticAutobahnId(rawSlug: string): string | undefined {
  if (!CANONICAL_AUTOBAHN_SLUG_REGEX.test(rawSlug)) {
    return undefined;
  }

  const normalizedRoadId = rawSlug.toUpperCase();
  return isKnownStaticAutobahnId(normalizedRoadId) ? normalizedRoadId : undefined;
}

/**
 * Decodes and normalizes a raw corridor URL segment (e.g. `"A3"`, `"a%20100"`)
 * into its canonical lowercase slug (e.g. `"a3"`, `"a100"`) if it belongs to
 * the bundled static Autobahn catalog.
 */
export function resolveNormalizedStaticCorridorSlug(rawRoadSegment: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawRoadSegment);
  } catch {
    return undefined;
  }

  const normalizedRoadId = normalizeAutobahnId(decoded);
  if (normalizedRoadId === undefined || !isKnownStaticAutobahnId(normalizedRoadId)) {
    return undefined;
  }

  return toAutobahnSlug(normalizedRoadId);
}
