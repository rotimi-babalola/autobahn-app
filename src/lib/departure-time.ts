const LOCAL_DATE_TIME_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function pad4(value: number): string {
  return String(value).padStart(4, "0");
}

/**
 * Formats a local Date into a `datetime-local` input value (`YYYY-MM-DDTHH:mm`).
 * Returns an empty string for invalid Date instances.
 */
export function formatLocalDateTimeInput(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return `${pad4(date.getFullYear())}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/**
 * Converts a local `datetime-local` form value (`YYYY-MM-DDTHH:mm` or `YYYY-MM-DDTHH:mm:ss`)
 * into an ISO-8601 timestamp with explicit timezone offset (`Z` or `±HH:MM`) compatible with
 * the BFF `DepartureIsoSchema`. Returns `null` for empty, malformed, or calendar-invalid values.
 */
export function localDateTimeToIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  const match = LOCAL_DATE_TIME_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const localDate = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    Number.isNaN(localDate.getTime()) ||
    localDate.getFullYear() !== year ||
    localDate.getMonth() !== month - 1 ||
    localDate.getDate() !== day ||
    localDate.getHours() !== hour ||
    localDate.getMinutes() !== minute ||
    localDate.getSeconds() !== second
  ) {
    return null;
  }

  const offsetMinutes = localDate.getTimezoneOffset();
  let offsetSuffix = "Z";
  if (offsetMinutes !== 0) {
    const sign = offsetMinutes < 0 ? "+" : "-";
    const absMinutes = Math.abs(offsetMinutes);
    const offsetHours = Math.floor(absMinutes / 60);
    const offsetRemMinutes = absMinutes % 60;
    offsetSuffix = `${sign}${pad2(offsetHours)}:${pad2(offsetRemMinutes)}`;
  }

  return `${pad4(year)}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}${offsetSuffix}`;
}

export interface ResolvedDeparture {
  readonly localValue: string;
  readonly iso: string;
  readonly updated: boolean;
}

/**
 * Returns a valid ISO-8601 departure timestamp from `currentValue` if parseable,
 * or falls back to `now` (returning both the updated local input string and its ISO form).
 */
export function ensureValidDeparture(
  currentValue: string,
  now: Date = new Date(),
): ResolvedDeparture {
  const existingIso = localDateTimeToIso(currentValue);
  if (existingIso !== null) {
    return {
      localValue: currentValue,
      iso: existingIso,
      updated: false,
    };
  }

  const fallbackLocal = formatLocalDateTimeInput(now);
  return {
    localValue: fallbackLocal,
    iso: localDateTimeToIso(fallbackLocal) ?? now.toISOString(),
    updated: true,
  };
}
