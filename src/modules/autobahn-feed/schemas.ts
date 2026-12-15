import { z } from "zod";
import type { AutobahnServiceKey } from "@/lib/domain";
import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { AutobahnEventKind, AutobahnItem } from "./types";

const STRICT_NUMBER_STRING_REGEX = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;
const EV_POWER_KW_REGEX = /(?<![\d.,])([+-]?\d+(?:[.,]\d+)?)\s*kW\b/gi;

const AutobahnRoadsResponseSchema = z.object({
  roads: z.array(z.string()),
});

const RawCoordinateSchema = z.object({
  lat: z.union([z.number(), z.string()]),
  long: z.union([z.number(), z.string()]),
});

const RawAutobahnItemSchema = z.object({
  identifier: z.string(),
  title: z.string().nullish(),
  subtitle: z.string().nullish(),
  description: z.array(z.unknown()).nullish(),
  coordinate: RawCoordinateSchema,
  isBlocked: z.union([z.boolean(), z.string()]).nullish(),
  startTimestamp: z.string().nullish(),
  extent: z.string().nullish(),
  imageurl: z.string().nullish(),
  imageUrl: z.string().nullish(),
  linkurl: z.string().nullish(),
  streamUrl: z.string().nullish(),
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
    const trimmed = rawId.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    unique.push(trimmed);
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

function normalizeOptionalString(raw: string | null | undefined): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeHttpUrl(raw: string | null | undefined): string | undefined {
  const candidate = normalizeOptionalString(raw);
  if (candidate === undefined) {
    return undefined;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return candidate;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeIsBlocked(raw: boolean | string | null | undefined): boolean {
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "string") {
    return raw.trim().toLowerCase() === "true";
  }
  return false;
}

function normalizeDescription(raw: readonly unknown[] | null | undefined): string[] {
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
    EV_POWER_KW_REGEX.lastIndex = 0;
    let match = EV_POWER_KW_REGEX.exec(line);
    while (match !== null) {
      const value = Number(match[1].replace(",", "."));
      if (Number.isFinite(value) && value > 0 && (maxKw === undefined || value > maxKw)) {
        maxKw = value;
      }
      match = EV_POWER_KW_REGEX.exec(line);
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

  const subtitle = normalizeOptionalString(data.subtitle);
  const title = normalizeOptionalString(data.title) ?? subtitle;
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

  if (subtitle !== undefined) {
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
