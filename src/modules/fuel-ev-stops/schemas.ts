import { z } from "zod";
import { isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { CombustionFuelType } from "./types";

export interface NormalizedTankerkoenigStation {
  readonly id: string;
  readonly name: string;
  readonly brand: string;
  readonly street: string;
  readonly place: string;
  readonly postCode: string;
  readonly point: GeoPoint;
  readonly priceEur: number;
  readonly fuelType: CombustionFuelType;
  readonly isOpen: true;
}

const TankerkoenigListEnvelopeSchema = z.object({
  ok: z.literal(true),
  stations: z.array(z.unknown()),
});

const RawTankerkoenigStationSchema = z.object({
  id: z.string(),
  name: z.unknown().optional(),
  brand: z.unknown().optional(),
  street: z.unknown().optional(),
  houseNumber: z.unknown().optional(),
  place: z.unknown().optional(),
  postCode: z.unknown().optional(),
  lat: z.number(),
  lng: z.number(),
  price: z.unknown().optional(),
  isOpen: z.unknown().optional(),
});

function normalizeTrimmedString(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function normalizeHouseNumber(raw: unknown): string {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? String(raw) : "";
  }
  return normalizeTrimmedString(raw);
}

function formatStreetWithHouseNumber(rawStreet: unknown, rawHouseNumber: unknown): string {
  const street = normalizeTrimmedString(rawStreet);
  const houseNumber = normalizeHouseNumber(rawHouseNumber);

  if (street.length === 0) {
    return houseNumber;
  }
  if (houseNumber.length === 0) {
    return street;
  }

  const lowerStreet = street.toLowerCase();
  const lowerHouse = houseNumber.toLowerCase();
  if (lowerStreet === lowerHouse || lowerStreet.endsWith(` ${lowerHouse}`)) {
    return street;
  }

  return `${street} ${houseNumber}`;
}

function normalizePostCode(raw: unknown): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return /^\d{4}$/.test(trimmed) ? trimmed.padStart(5, "0") : trimmed;
  }
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0 && raw <= 99999) {
    return raw >= 1000 ? String(raw).padStart(5, "0") : String(raw);
  }
  return "";
}

function normalizeStation(
  rawEntry: unknown,
  fuelType: CombustionFuelType,
): NormalizedTankerkoenigStation | undefined {
  const parsed = RawTankerkoenigStationSchema.safeParse(rawEntry);
  if (!parsed.success) {
    return undefined;
  }

  const data = parsed.data;
  const id = data.id.trim();
  if (id.length === 0) {
    return undefined;
  }

  const point: GeoPoint = { lat: data.lat, lon: data.lng };
  if (!isValidGeoPoint(point)) {
    return undefined;
  }

  if (data.isOpen !== true) {
    return undefined;
  }

  if (typeof data.price !== "number" || !Number.isFinite(data.price) || data.price <= 0) {
    return undefined;
  }

  const brand = normalizeTrimmedString(data.brand);
  const rawName = normalizeTrimmedString(data.name);
  const name = rawName.length > 0 ? rawName : brand;
  if (name.length === 0) {
    return undefined;
  }

  return {
    id,
    name,
    brand,
    street: formatStreetWithHouseNumber(data.street, data.houseNumber),
    place: normalizeTrimmedString(data.place),
    postCode: normalizePostCode(data.postCode),
    point,
    priceEur: data.price,
    fuelType,
    isOpen: true,
  };
}

export function parseTankerkoenigListResponse(
  raw: unknown,
  fuelType: CombustionFuelType,
): NormalizedTankerkoenigStation[] {
  const { stations } = TankerkoenigListEnvelopeSchema.parse(raw);
  const normalized: NormalizedTankerkoenigStation[] = [];

  for (const entry of stations) {
    const station = normalizeStation(entry, fuelType);
    if (station !== undefined) {
      normalized.push(station);
    }
  }

  return normalized;
}
