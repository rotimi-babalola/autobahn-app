import { haversineDistanceKm, isValidGeoPoint, type GeoPoint } from "@/lib/geo";
import type { Locale } from "./types";

const BCP47_BY_LOCALE: Readonly<Record<Locale, string>> = {
  en: "en-US",
  de: "de-DE",
};

const DURATION_UNITS_BY_LOCALE: Readonly<
  Record<Locale, { readonly hour: string; readonly minute: string }>
> = {
  en: { hour: "h", minute: "min" },
  de: { hour: "Std.", minute: "Min." },
};

const EXTENT_LABELS_BY_LOCALE: Readonly<
  Record<Locale, { readonly approxPrefix: string; readonly pointLocation: string }>
> = {
  en: { approxPrefix: "~", pointLocation: "Point location" },
  de: { approxPrefix: "ca. ", pointLocation: "Punktuell" },
};

const STRICT_NUMBER_STRING_REGEX = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

// Coarse geographic bounds covering Germany (and nearby border motorways)
const GERMANY_LAT_MIN = 46;
const GERMANY_LAT_MAX = 56;
const GERMANY_LON_MIN = 5;
const GERMANY_LON_MAX = 16;

const DEFAULT_TIME_ZONE = "Europe/Berlin";

const ISO_DATE_TIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:[Zz]|([+-]\d{2}):?(\d{2}))$/;
const COMPACT_OFFSET_REGEX = /([+-]\d{2})(\d{2})$/;
const CIVIL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

interface CachedNumberFormatters {
  readonly default: Intl.NumberFormat;
  readonly integer: Intl.NumberFormat;
  readonly decimal1: Intl.NumberFormat;
  readonly fixed3: Intl.NumberFormat;
}

function buildNumberFormatters(locale: Locale): CachedNumberFormatters {
  const tag = BCP47_BY_LOCALE[locale];
  return {
    default: new Intl.NumberFormat(tag),
    integer: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }),
    decimal1: new Intl.NumberFormat(tag, { minimumFractionDigits: 0, maximumFractionDigits: 1 }),
    fixed3: new Intl.NumberFormat(tag, { minimumFractionDigits: 3, maximumFractionDigits: 3 }),
  };
}

const NUMBER_FORMATTERS: Readonly<Record<Locale, CachedNumberFormatters>> = {
  en: buildNumberFormatters("en"),
  de: buildNumberFormatters("de"),
};

const fixedNumberFormatterCache = new Map<string, Intl.NumberFormat>();

function getFixedNumberFormatter(locale: Locale, fractionDigits: number): Intl.NumberFormat {
  const cacheKey = `${locale}:${fractionDigits}`;
  let formatter = fixedNumberFormatterCache.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.NumberFormat(BCP47_BY_LOCALE[locale], {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    fixedNumberFormatterCache.set(cacheKey, formatter);
  }
  return formatter;
}

function buildEtaFormatter(locale: Locale, timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(BCP47_BY_LOCALE[locale], {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
}

const DEFAULT_ETA_FORMATTERS: Readonly<Record<Locale, Intl.DateTimeFormat>> = {
  en: buildEtaFormatter("en", DEFAULT_TIME_ZONE),
  de: buildEtaFormatter("de", DEFAULT_TIME_ZONE),
};

const etaFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getEtaFormatter(locale: Locale, timeZone?: string): Intl.DateTimeFormat {
  if (!timeZone || timeZone === DEFAULT_TIME_ZONE) {
    return DEFAULT_ETA_FORMATTERS[locale];
  }
  const cacheKey = `${locale}:${timeZone}`;
  let formatter = etaFormatterCache.get(cacheKey);
  if (!formatter) {
    formatter = buildEtaFormatter(locale, timeZone);
    etaFormatterCache.set(cacheKey, formatter);
  }
  return formatter;
}

function buildDateTimeFormatter(locale: Locale, timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(BCP47_BY_LOCALE[locale], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
}

const DEFAULT_DATE_TIME_FORMATTERS: Readonly<Record<Locale, Intl.DateTimeFormat>> = {
  en: buildDateTimeFormatter("en", DEFAULT_TIME_ZONE),
  de: buildDateTimeFormatter("de", DEFAULT_TIME_ZONE),
};

const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateTimeFormatter(locale: Locale, timeZone?: string): Intl.DateTimeFormat {
  if (!timeZone || timeZone === DEFAULT_TIME_ZONE) {
    return DEFAULT_DATE_TIME_FORMATTERS[locale];
  }
  const cacheKey = `${locale}:${timeZone}`;
  let formatter = dateTimeFormatterCache.get(cacheKey);
  if (!formatter) {
    formatter = buildDateTimeFormatter(locale, timeZone);
    dateTimeFormatterCache.set(cacheKey, formatter);
  }
  return formatter;
}

const CIVIL_DATE_FORMATTERS: Readonly<Record<Locale, Intl.DateTimeFormat>> = {
  en: new Intl.DateTimeFormat(BCP47_BY_LOCALE.en, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }),
  de: new Intl.DateTimeFormat(BCP47_BY_LOCALE.de, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }),
};

function isValidCivilDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function parseStrictIsoDateTime(value: string): Date | null {
  const match = ISO_DATE_TIME_REGEX.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;

  if (!isValidCivilDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  if (match[7] !== undefined && match[8] !== undefined) {
    const offsetHours = Math.abs(Number(match[7]));
    const offsetMinutes = Number(match[8]);
    if (offsetHours > 23 || offsetMinutes > 59) {
      return null;
    }
  }

  const normalized = value.replace(COMPACT_OFFSET_REGEX, "$1:$2");
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeFinite(value: number): number | null {
  if (!Number.isFinite(value)) {
    return null;
  }
  return value === 0 ? 0 : value;
}

function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

export interface FormatDistanceOptions {
  readonly fractionDigits?: number;
}

export interface FormatEtaTimeOptions {
  readonly timeZone?: string;
}

export type FormatDateTimeOptions = FormatEtaTimeOptions;

export interface LocaleFormatters {
  readonly number: (value: number, options?: Intl.NumberFormatOptions) => string;
  readonly fuelPrice: (priceEur: number) => string;
  readonly savingsCents: (savingsCents: number) => string;
  readonly distanceKm: (km: number, options?: FormatDistanceOptions) => string;
  readonly durationMinutes: (minutes: number) => string;
  readonly powerKw: (kw: number) => string;
  readonly temperatureC: (tempC: number) => string;
  readonly precipitationMm: (mm: number) => string;
  readonly windSpeedKmh: (kmh: number) => string;
  readonly visibility: (meters: number) => string;
  readonly etaTime: (isoTimestamp: string, options?: FormatEtaTimeOptions) => string;
  readonly dateTime: (
    rawTimestamp: string | undefined,
    options?: FormatDateTimeOptions,
  ) => string | null;
  readonly civilDateRange: (startDate: string, endDate: string) => string;
  readonly extent: (rawExtent: string | undefined, referencePoint?: GeoPoint) => string | null;
}

export function formatNumber(
  locale: Locale,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  const finite = normalizeFinite(value);
  if (finite === null) {
    return "--";
  }
  const formatter = options
    ? new Intl.NumberFormat(BCP47_BY_LOCALE[locale], options)
    : NUMBER_FORMATTERS[locale].default;
  return formatter.format(finite);
}

export function formatFuelPrice(locale: Locale, priceEur: number): string {
  const finite = normalizeFinite(priceEur);
  if (finite === null) {
    return "-- €/L";
  }
  const rounded = roundToDecimals(finite, 3);
  return `${NUMBER_FORMATTERS[locale].fixed3.format(rounded)} €/L`;
}

export function formatSavingsCents(locale: Locale, savingsCents: number): string {
  const finite = normalizeFinite(savingsCents);
  if (finite === null) {
    return "0 ct/L";
  }

  const rounded = roundToDecimals(finite, 1);
  if (rounded === 0) {
    return "0 ct/L";
  }

  const sign = rounded > 0 ? "-" : "+";
  const formattedMagnitude = NUMBER_FORMATTERS[locale].decimal1.format(Math.abs(rounded));
  return `${sign}${formattedMagnitude} ct/L`;
}

export function formatDistanceKm(
  locale: Locale,
  km: number,
  options?: FormatDistanceOptions,
): string {
  const finite = normalizeFinite(km);
  if (finite === null) {
    return "-- km";
  }

  if (options?.fractionDigits !== undefined) {
    const rounded = roundToDecimals(finite, options.fractionDigits);
    return `${getFixedNumberFormatter(locale, options.fractionDigits).format(rounded)} km`;
  }

  if (Math.abs(finite) < 10) {
    const rounded = roundToDecimals(finite, 1);
    return `${NUMBER_FORMATTERS[locale].decimal1.format(rounded)} km`;
  }

  const rounded = roundToDecimals(finite, 0);
  return `${NUMBER_FORMATTERS[locale].integer.format(rounded)} km`;
}

function formatIntegerWithUnit(locale: Locale, value: number, unit: string): string {
  const finite = normalizeFinite(value);
  if (finite === null) {
    return `-- ${unit}`;
  }
  const rounded = roundToDecimals(finite, 0);
  return `${NUMBER_FORMATTERS[locale].integer.format(rounded)} ${unit}`;
}

function formatDecimalWithUnit(locale: Locale, value: number, unit: string): string {
  const finite = normalizeFinite(value);
  if (finite === null) {
    return `-- ${unit}`;
  }
  const rounded = roundToDecimals(finite, 1);
  return `${NUMBER_FORMATTERS[locale].decimal1.format(rounded)} ${unit}`;
}

export function formatDurationMinutes(locale: Locale, minutes: number): string {
  const { hour: hourUnit, minute: minuteUnit } = DURATION_UNITS_BY_LOCALE[locale];
  const finite = normalizeFinite(minutes);

  if (finite === null || finite <= 0) {
    return `0 ${minuteUnit}`;
  }

  const totalMinutes = Math.round(finite);
  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  const intFmt = NUMBER_FORMATTERS[locale].integer;

  if (hours === 0) {
    return `${intFmt.format(remainingMinutes)} ${minuteUnit}`;
  }

  if (remainingMinutes === 0) {
    return `${intFmt.format(hours)} ${hourUnit}`;
  }

  return `${intFmt.format(hours)} ${hourUnit} ${intFmt.format(remainingMinutes)} ${minuteUnit}`;
}

export function formatPowerKw(locale: Locale, kw: number): string {
  return formatIntegerWithUnit(locale, kw, "kW");
}

export function formatTemperatureC(locale: Locale, tempC: number): string {
  return formatDecimalWithUnit(locale, tempC, "°C");
}

export function formatPrecipitationMm(locale: Locale, mm: number): string {
  return formatDecimalWithUnit(locale, mm, "mm");
}

export function formatWindSpeedKmh(locale: Locale, kmh: number): string {
  return formatIntegerWithUnit(locale, kmh, "km/h");
}

export function formatVisibility(locale: Locale, meters: number): string {
  const finite = normalizeFinite(meters);
  if (finite === null) {
    return "-- m";
  }

  const roundedMeters = roundToDecimals(finite, 0);
  if (Math.abs(roundedMeters) < 1000) {
    return `${NUMBER_FORMATTERS[locale].integer.format(roundedMeters)} m`;
  }

  return formatDecimalWithUnit(locale, finite / 1000, "km");
}

export function formatEtaTime(
  locale: Locale,
  isoTimestamp: string,
  options?: FormatEtaTimeOptions,
): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "--:--";
  }

  return getEtaFormatter(locale, options?.timeZone).format(date);
}

export function formatDateTime(
  locale: Locale,
  rawTimestamp: string | undefined,
  options?: FormatDateTimeOptions,
): string | null {
  if (typeof rawTimestamp !== "string") {
    return null;
  }
  const trimmed = rawTimestamp.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = parseStrictIsoDateTime(trimmed);
  if (parsed === null) {
    return trimmed;
  }
  return getDateTimeFormatter(locale, options?.timeZone).format(parsed);
}

function formatCivilDate(locale: Locale, rawDate: string): string {
  const trimmed = rawDate.trim();
  const match = CIVIL_DATE_REGEX.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isValidCivilDate(year, month, day)) {
    return trimmed;
  }
  return CIVIL_DATE_FORMATTERS[locale].format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatCivilDateRange(locale: Locale, startDate: string, endDate: string): string {
  const startTrimmed = startDate.trim();
  const endTrimmed = endDate.trim();
  if (startTrimmed.length === 0) {
    return endTrimmed.length > 0 ? formatCivilDate(locale, endTrimmed) : "";
  }
  const formattedStart = formatCivilDate(locale, startTrimmed);
  if (endTrimmed.length === 0 || endTrimmed === startTrimmed) {
    return formattedStart;
  }
  const formattedEnd = formatCivilDate(locale, endTrimmed);
  return `${formattedStart} – ${formattedEnd}`;
}

type ParsedExtentCoordinates =
  | { readonly kind: "not_coordinates" }
  | { readonly kind: "invalid_coordinates" }
  | { readonly kind: "pair"; readonly start: GeoPoint; readonly end: GeoPoint };

function isWithinGermanyBounds(point: GeoPoint): boolean {
  return (
    point.lat >= GERMANY_LAT_MIN &&
    point.lat <= GERMANY_LAT_MAX &&
    point.lon >= GERMANY_LON_MIN &&
    point.lon <= GERMANY_LON_MAX
  );
}

function getMidpoint(a: GeoPoint, b: GeoPoint): GeoPoint {
  return {
    lat: (a.lat + b.lat) / 2,
    lon: (a.lon + b.lon) / 2,
  };
}

function parseExtentCoordinates(
  trimmed: string,
  referencePoint?: GeoPoint,
): ParsedExtentCoordinates {
  const parts = trimmed.split(",");
  if (parts.length !== 4) {
    return { kind: "not_coordinates" };
  }

  const numbers: number[] = [];
  for (const part of parts) {
    const token = part.trim();
    if (!STRICT_NUMBER_STRING_REGEX.test(token)) {
      return { kind: "not_coordinates" };
    }
    const parsed = Number(token);
    if (!Number.isFinite(parsed)) {
      return { kind: "not_coordinates" };
    }
    numbers.push(parsed);
  }

  const [n1, n2, n3, n4] = numbers;
  const latLonStart: GeoPoint = { lat: n1, lon: n2 };
  const latLonEnd: GeoPoint = { lat: n3, lon: n4 };
  const lonLatStart: GeoPoint = { lat: n2, lon: n1 };
  const lonLatEnd: GeoPoint = { lat: n4, lon: n3 };

  const latLonValid = isValidGeoPoint(latLonStart) && isValidGeoPoint(latLonEnd);
  const lonLatValid = isValidGeoPoint(lonLatStart) && isValidGeoPoint(lonLatEnd);

  if (!latLonValid && !lonLatValid) {
    return { kind: "invalid_coordinates" };
  }
  if (latLonValid && !lonLatValid) {
    return { kind: "pair", start: latLonStart, end: latLonEnd };
  }
  if (lonLatValid && !latLonValid) {
    return { kind: "pair", start: lonLatStart, end: lonLatEnd };
  }

  if (referencePoint && isValidGeoPoint(referencePoint)) {
    const latLonDistance = haversineDistanceKm(getMidpoint(latLonStart, latLonEnd), referencePoint);
    const lonLatDistance = haversineDistanceKm(getMidpoint(lonLatStart, lonLatEnd), referencePoint);
    return latLonDistance < lonLatDistance
      ? { kind: "pair", start: latLonStart, end: latLonEnd }
      : { kind: "pair", start: lonLatStart, end: lonLatEnd };
  }

  const latLonInGermany = isWithinGermanyBounds(latLonStart) && isWithinGermanyBounds(latLonEnd);
  const lonLatInGermany = isWithinGermanyBounds(lonLatStart) && isWithinGermanyBounds(lonLatEnd);
  if (latLonInGermany && !lonLatInGermany) {
    return { kind: "pair", start: latLonStart, end: latLonEnd };
  }
  return { kind: "pair", start: lonLatStart, end: lonLatEnd };
}

export function formatExtent(
  locale: Locale,
  rawExtent: string | undefined,
  referencePoint?: GeoPoint,
): string | null {
  if (typeof rawExtent !== "string") {
    return null;
  }
  const trimmed = rawExtent.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const parsed = parseExtentCoordinates(trimmed, referencePoint);
  if (parsed.kind === "not_coordinates") {
    return trimmed;
  }
  if (parsed.kind === "invalid_coordinates") {
    return null;
  }

  const spanKm = haversineDistanceKm(parsed.start, parsed.end);
  const spanMeters = spanKm * 1000;
  const { approxPrefix, pointLocation } = EXTENT_LABELS_BY_LOCALE[locale];

  if (spanMeters < 10) {
    return pointLocation;
  }
  if (spanMeters < 100) {
    return "< 100 m";
  }
  if (spanMeters < 1000) {
    const roundedMeters = Math.round(spanMeters / 50) * 50;
    if (roundedMeters >= 1000) {
      return `${approxPrefix}${formatDistanceKm(locale, 1)}`;
    }
    return `${approxPrefix}${NUMBER_FORMATTERS[locale].integer.format(roundedMeters)} m`;
  }

  return `${approxPrefix}${formatDistanceKm(locale, spanKm)}`;
}

function buildLocaleFormatters(locale: Locale): LocaleFormatters {
  return {
    number: (value, options) => formatNumber(locale, value, options),
    fuelPrice: (priceEur) => formatFuelPrice(locale, priceEur),
    savingsCents: (savingsCents) => formatSavingsCents(locale, savingsCents),
    distanceKm: (km, options) => formatDistanceKm(locale, km, options),
    durationMinutes: (minutes) => formatDurationMinutes(locale, minutes),
    powerKw: (kw) => formatPowerKw(locale, kw),
    temperatureC: (tempC) => formatTemperatureC(locale, tempC),
    precipitationMm: (mm) => formatPrecipitationMm(locale, mm),
    windSpeedKmh: (kmh) => formatWindSpeedKmh(locale, kmh),
    visibility: (meters) => formatVisibility(locale, meters),
    etaTime: (isoTimestamp, options) => formatEtaTime(locale, isoTimestamp, options),
    dateTime: (rawTimestamp, options) => formatDateTime(locale, rawTimestamp, options),
    civilDateRange: (startDate, endDate) => formatCivilDateRange(locale, startDate, endDate),
    extent: (rawExtent, referencePoint) => formatExtent(locale, rawExtent, referencePoint),
  };
}

const FORMATTERS_BY_LOCALE: Readonly<Record<Locale, LocaleFormatters>> = {
  en: buildLocaleFormatters("en"),
  de: buildLocaleFormatters("de"),
};

export function createFormatters(locale: Locale): LocaleFormatters {
  return FORMATTERS_BY_LOCALE[locale];
}
