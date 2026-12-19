import { z } from "zod";
import { isBundeslandCode } from "@/lib/bundesland";
import {
  normalizeAutobahnId,
  VEHICLE_FUEL_TYPES,
  type BundeslandCode,
  type VehicleFuelType,
} from "@/lib/domain";
import { formatRoundedCoord, isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { PlaceSuggestion } from "@/modules/route-engine/types";

export const SAVED_TRIPS_STORAGE_KEY = "autobahn-copilot.saved-trips";

const COORD_KEY_DECIMALS = 4;

export interface SavedTripEntry {
  readonly id: string;
  readonly kind: "trip";
  readonly origin: PlaceSuggestion;
  readonly destination: PlaceSuggestion;
  readonly vehicleType: VehicleFuelType;
  readonly savedAtIso: string;
}

export interface SavedCorridorEntry {
  readonly id: string;
  readonly kind: "corridor";
  readonly roadId: string;
  readonly vehicleType: VehicleFuelType;
  readonly savedAtIso: string;
}

export type SavedEntry = SavedTripEntry | SavedCorridorEntry;

const GeoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

const BundeslandCodeSchema = z
  .string()
  .refine((value): value is BundeslandCode => isBundeslandCode(value));

const PlaceSuggestionSchema = z.object({
  label: z.string().trim().min(1),
  city: z.string().optional(),
  postcode: z.string().optional(),
  state: BundeslandCodeSchema.optional(),
  point: GeoPointSchema,
});

const VehicleFuelTypeSchema = z.enum(VEHICLE_FUEL_TYPES);

const SavedAtIsoSchema = z
  .string()
  .datetime({ offset: true })
  .refine((value) => !Number.isNaN(Date.parse(value)));

const SavedTripInputSchema = z.object({
  kind: z.literal("trip"),
  origin: PlaceSuggestionSchema,
  destination: PlaceSuggestionSchema,
  vehicleType: VehicleFuelTypeSchema,
  savedAtIso: SavedAtIsoSchema,
});

const SavedCorridorInputSchema = z.object({
  kind: z.literal("corridor"),
  roadId: z.string().transform((raw, ctx) => {
    const normalized = normalizeAutobahnId(raw);
    if (normalized === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invalid Autobahn identifier.",
      });
      return z.NEVER;
    }
    return normalized;
  }),
  vehicleType: VehicleFuelTypeSchema,
  savedAtIso: SavedAtIsoSchema,
});

export const SavedEntryInputSchema = z.discriminatedUnion("kind", [
  SavedTripInputSchema,
  SavedCorridorInputSchema,
]);

function formatPointKey(point: GeoPoint): string {
  return `${formatRoundedCoord(point.lat, COORD_KEY_DECIMALS)},${formatRoundedCoord(point.lon, COORD_KEY_DECIMALS)}`;
}

function sanitizePlaceSuggestion(suggestion: PlaceSuggestion): PlaceSuggestion {
  return {
    label: suggestion.label.trim(),
    ...(suggestion.city !== undefined ? { city: suggestion.city } : {}),
    ...(suggestion.postcode !== undefined ? { postcode: suggestion.postcode } : {}),
    ...(suggestion.state !== undefined ? { state: suggestion.state } : {}),
    point: { lat: suggestion.point.lat, lon: suggestion.point.lon },
  };
}

export function isDistinctTripEndpoints(
  origin: Pick<PlaceSuggestion, "point">,
  destination: Pick<PlaceSuggestion, "point">,
): boolean {
  return origin.point.lat !== destination.point.lat || origin.point.lon !== destination.point.lon;
}

export function getTripIdentityKey(
  origin: Pick<PlaceSuggestion, "point">,
  destination: Pick<PlaceSuggestion, "point">,
  vehicleType: VehicleFuelType,
): string {
  return `trip:${formatPointKey(origin.point)}->${formatPointKey(destination.point)}:${vehicleType}`;
}

export function getCorridorIdentityKey(
  roadId: string,
  vehicleType: VehicleFuelType,
): string | undefined {
  const normalizedRoadId = normalizeAutobahnId(roadId);
  if (normalizedRoadId === undefined) {
    return undefined;
  }
  return `corridor:${normalizedRoadId}:${vehicleType}`;
}

export function createSavedTripEntry(
  origin: PlaceSuggestion,
  destination: PlaceSuggestion,
  vehicleType: VehicleFuelType,
  savedAtIso: string = new Date().toISOString(),
): SavedTripEntry | null {
  const trimmedOriginLabel = origin.label.trim();
  const trimmedDestinationLabel = destination.label.trim();
  if (
    trimmedOriginLabel.length === 0 ||
    trimmedDestinationLabel.length === 0 ||
    !isValidGeoPoint(origin.point) ||
    !isValidGeoPoint(destination.point) ||
    !isDistinctTripEndpoints(origin, destination)
  ) {
    return null;
  }

  const cleanOrigin = sanitizePlaceSuggestion(origin);
  const cleanDestination = sanitizePlaceSuggestion(destination);

  return {
    id: getTripIdentityKey(cleanOrigin, cleanDestination, vehicleType),
    kind: "trip",
    origin: cleanOrigin,
    destination: cleanDestination,
    vehicleType,
    savedAtIso,
  };
}

export function createSavedCorridorEntry(
  roadId: string,
  vehicleType: VehicleFuelType,
  savedAtIso: string = new Date().toISOString(),
): SavedCorridorEntry | null {
  const normalizedRoadId = normalizeAutobahnId(roadId);
  if (normalizedRoadId === undefined) {
    return null;
  }

  return {
    id: `corridor:${normalizedRoadId}:${vehicleType}`,
    kind: "corridor",
    roadId: normalizedRoadId,
    vehicleType,
    savedAtIso,
  };
}

export function parseSavedTripsJson(raw: string): SavedEntry[] {
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(decoded)) {
    return [];
  }

  const indexed: Array<{
    readonly entry: SavedEntry;
    readonly timestampMs: number;
    readonly index: number;
  }> = [];

  for (let index = 0; index < decoded.length; index += 1) {
    const parsed = SavedEntryInputSchema.safeParse(decoded[index]);
    if (!parsed.success) {
      continue;
    }

    const record = parsed.data;
    if (record.kind === "trip") {
      if (!isDistinctTripEndpoints(record.origin, record.destination)) {
        continue;
      }
      const cleanOrigin = sanitizePlaceSuggestion(record.origin);
      const cleanDestination = sanitizePlaceSuggestion(record.destination);
      indexed.push({
        entry: {
          id: getTripIdentityKey(cleanOrigin, cleanDestination, record.vehicleType),
          kind: "trip",
          origin: cleanOrigin,
          destination: cleanDestination,
          vehicleType: record.vehicleType,
          savedAtIso: record.savedAtIso,
        },
        timestampMs: Date.parse(record.savedAtIso),
        index,
      });
    } else {
      indexed.push({
        entry: {
          id: `corridor:${record.roadId}:${record.vehicleType}`,
          kind: "corridor",
          roadId: record.roadId,
          vehicleType: record.vehicleType,
          savedAtIso: record.savedAtIso,
        },
        timestampMs: Date.parse(record.savedAtIso),
        index,
      });
    }
  }

  indexed.sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) {
      return b.timestampMs - a.timestampMs;
    }
    return a.index - b.index;
  });

  const deduplicated: SavedEntry[] = [];
  const seenIds = new Set<string>();
  for (const item of indexed) {
    if (seenIds.has(item.entry.id)) {
      continue;
    }
    seenIds.add(item.entry.id);
    deduplicated.push(item.entry);
  }

  return deduplicated;
}

export function serializeSavedTrips(entries: readonly SavedEntry[]): string {
  const payload = entries.map((entry) =>
    entry.kind === "trip"
      ? {
          kind: entry.kind,
          origin: entry.origin,
          destination: entry.destination,
          vehicleType: entry.vehicleType,
          savedAtIso: entry.savedAtIso,
        }
      : {
          kind: entry.kind,
          roadId: entry.roadId,
          vehicleType: entry.vehicleType,
          savedAtIso: entry.savedAtIso,
        },
  );
  return JSON.stringify(payload);
}

export function addSavedEntry(
  entries: readonly SavedEntry[],
  nextEntry: SavedEntry,
): readonly SavedEntry[] {
  if (entries.some((entry) => entry.id === nextEntry.id)) {
    return entries;
  }
  return [nextEntry, ...entries];
}

export function removeSavedEntry(
  entries: readonly SavedEntry[],
  id: string,
): readonly SavedEntry[] {
  const filtered = entries.filter((entry) => entry.id !== id);
  return filtered.length === entries.length ? entries : filtered;
}
