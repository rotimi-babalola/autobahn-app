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

const DEFAULT_TIME_ZONE = "Europe/Berlin";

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
  };
}

const FORMATTERS_BY_LOCALE: Readonly<Record<Locale, LocaleFormatters>> = {
  en: buildLocaleFormatters("en"),
  de: buildLocaleFormatters("de"),
};

export function createFormatters(locale: Locale): LocaleFormatters {
  return FORMATTERS_BY_LOCALE[locale];
}
