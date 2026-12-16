import { z } from "zod";
import { normalizeAutobahnId, type AutobahnServiceKey } from "@/lib/domain";
import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { AutobahnEventKind, AutobahnItem } from "./types";

const STRICT_NUMBER_STRING_REGEX = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const EV_POWER_KW_REGEX = /(?<![\d.,])((?:(?<!\w)[+-])?\d+(?:[.,]\d+)?)\s*kW\b/gi;

const AutobahnRoadsResponseSchema = z.object({
  roads: z.array(z.string()),
});

const RawCoordinateSchema = z.object({
  lat: z.union([z.number(), z.string()]),
  long: z.union([z.number(), z.string()]),
});

const RawAutobahnItemSchema = z.object({
  identifier: z.string(),
  title: z.unknown().optional(),
  subtitle: z.unknown().optional(),
  description: z.unknown().optional(),
  coordinate: RawCoordinateSchema,
  isBlocked: z.unknown().optional(),
  startTimestamp: z.unknown().optional(),
  extent: z.unknown().optional(),
  imageurl: z.unknown().optional(),
  imageUrl: z.unknown().optional(),
  linkurl: z.unknown().optional(),
  streamUrl: z.unknown().optional(),
});

const SERVICE_ENVELOPE_SCHEMAS: Readonly<
  Record<AutobahnServiceKey, z.ZodType<readonly unknown[], z.ZodTypeDef, unknown>>
> = {
  roadworks: z.object({ roadworks: z.array(z.unknown()) }).transform((d) => d.roadworks),
  closure: z.object({ closure: z.array(z.unknown()) }).transform((d) => d.closure),
  warning: z.object({ warning: z.array(z.unknown()) }).transform((d) => d.warning),
  webcam: z.object({ webcam: z.array(z.unknown()) }).transform((d) => d.webcam),
  parking_lorry: z
    .object({ parking_lorry: z.array(z.unknown()) })
    .transform((d) => d.parking_lorry),
  electric_charging_station: z
    .object({ electric_charging_station: z.array(z.unknown()) })
    .transform((d) => d.electric_charging_station),
};

export function normalizeUniqueRoadIds(rawRoadIds: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const rawId of rawRoadIds) {
    const normalized = normalizeAutobahnId(rawId);
    if (normalized === undefined || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push(normalized);
  }

  return unique;
}

function parseStrictFiniteNumber(raw: number | string): number | undefined {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : undefined;
  }
  const trimmed = raw.trim();
  if (!STRICT_NUMBER_STRING_REGEX.test(trimmed)) {
    return undefined;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseCoordinate(raw: {
  lat: number | string;
  long: number | string;
}): GeoPoint | undefined {
  const lat = parseStrictFiniteNumber(raw.lat);
  const lon = parseStrictFiniteNumber(raw.long);
  if (lat === undefined || lon === undefined) {
    return undefined;
  }
  const point: GeoPoint = { lat, lon };
  return isValidGeoPoint(point) ? point : undefined;
}

function normalizeOptionalString(raw: unknown): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeHttpUrl(raw: unknown): string | undefined {
  const candidate = normalizeOptionalString(raw);
  if (candidate === undefined) {
    return undefined;
  }
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.username === "" &&
      parsed.password === ""
    ) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeIsBlocked(raw: unknown): boolean {
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "string") {
    return raw.trim().toLowerCase() === "true";
  }
  return false;
}

function normalizeDescription(raw: unknown): string[] {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? [trimmed] : [];
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const lines: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") {
      continue;
    }
    const trimmed = entry.trim();
    if (trimmed.length > 0) {
      lines.push(trimmed);
    }
  }
  return lines;
}

function extractMaxPowerKw(description: readonly string[]): number | undefined {
  let maxKw: number | undefined;

  for (const line of description) {
    for (const match of line.matchAll(EV_POWER_KW_REGEX)) {
      const value = Number(match[1].replace(",", "."));
      if (Number.isFinite(value) && value > 0 && (maxKw === undefined || value > maxKw)) {
        maxKw = value;
      }
    }
  }

  return maxKw;
}

function normalizeAutobahnItem(
  rawEntry: unknown,
  roadId: string,
  kind: AutobahnEventKind,
): AutobahnItem | undefined {
  const parsed = RawAutobahnItemSchema.safeParse(rawEntry);
  if (!parsed.success) {
    return undefined;
  }

  const data = parsed.data;
  const id = normalizeOptionalString(data.identifier);
  if (id === undefined) {
    return undefined;
  }

  const point = parseCoordinate(data.coordinate);
  if (point === undefined) {
    return undefined;
  }

  const rawTitle = normalizeOptionalString(data.title);
  const subtitle = normalizeOptionalString(data.subtitle);
  const title = rawTitle ?? subtitle;
  if (title === undefined) {
    return undefined;
  }

  const description = normalizeDescription(data.description);
  const item: AutobahnItem = {
    id,
    roadId,
    kind,
    title,
    description,
    point,
    isBlocked: normalizeIsBlocked(data.isBlocked),
  };

  if (rawTitle !== undefined && subtitle !== undefined && subtitle !== title) {
    item.subtitle = subtitle;
  }

  const startTimestamp = normalizeOptionalString(data.startTimestamp);
  if (startTimestamp !== undefined) {
    item.startTimestamp = startTimestamp;
  }

  const extent = normalizeOptionalString(data.extent);
  if (extent !== undefined) {
    item.extent = extent;
  }

  if (kind === "webcam") {
    const imageUrl = normalizeHttpUrl(data.imageurl) ?? normalizeHttpUrl(data.imageUrl);
    if (imageUrl !== undefined) {
      item.imageUrl = imageUrl;
    }
    const streamUrl = normalizeHttpUrl(data.linkurl) ?? normalizeHttpUrl(data.streamUrl);
    if (streamUrl !== undefined) {
      item.streamUrl = streamUrl;
    }
  }

  if (kind === "ev_charging") {
    const maxPowerKw = extractMaxPowerKw(description);
    if (maxPowerKw !== undefined) {
      item.maxPowerKw = maxPowerKw;
    }
  }

  return item;
}

export function parseAutobahnRoadsResponse(raw: unknown): string[] {
  const { roads } = AutobahnRoadsResponseSchema.parse(raw);
  return normalizeUniqueRoadIds(roads);
}

export function parseAutobahnServiceResponse(
  raw: unknown,
  service: AutobahnServiceKey,
  roadId: string,
  kind: AutobahnEventKind,
): AutobahnItem[] {
  const entries = SERVICE_ENVELOPE_SCHEMAS[service].parse(raw);
  const items: AutobahnItem[] = [];

  for (const entry of entries) {
    const item = normalizeAutobahnItem(entry, roadId, kind);
    if (item !== undefined) {
      items.push(item);
    }
  }

  return items;
}
