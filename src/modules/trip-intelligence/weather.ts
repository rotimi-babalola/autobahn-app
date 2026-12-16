import "server-only";
import { z } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { formatRoundedCoord, isValidGeoPoint } from "@/lib/geo";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import {
  normalizeNonEmptyString,
  sampleWaypointsForIntelligence,
  type SampledWaypoint,
} from "./shared";
import type {
  RouteWeatherResult,
  WeatherHazard,
  WeatherHazardInput,
  WeatherSegment,
} from "./types";

const BRIGHTSKY_WEATHER_URL = "https://api.brightsky.dev/weather";
const BRIGHTSKY_WEATHER_TTL_SECONDS = 600;
const MAX_CONCURRENT_WEATHER_REQUESTS = 6;
const HOUR_MS = 3_600_000;
const MAX_WEATHER_DELTA_MS = 3 * HOUR_MS;

interface ParsedWeatherRecord extends WeatherHazardInput {
  readonly timestampMs: number;
  readonly icon: string;
}

const BrightSkyWeatherEnvelopeSchema = z.object({
  weather: z.array(z.unknown()),
});

const RawBrightSkyWeatherRecordSchema = z.object({
  timestamp: z.string(),
  temperature: z.number().nullable().optional(),
  precipitation: z.number().nullable().optional(),
  wind_speed: z.number().nullable().optional(),
  visibility: z.number().nullable().optional(),
  condition: z.string().nullable().optional(),
  icon: z.string().nullable().optional(),
});

const ICON_TO_CONDITION: Readonly<Record<string, string>> = {
  "clear-day": "clear",
  "clear-night": "clear",
  "partly-cloudy-day": "cloudy",
  "partly-cloudy-night": "cloudy",
  cloudy: "cloudy",
  fog: "fog",
  rain: "rain",
  snow: "snow",
  sleet: "sleet",
  hail: "thunderstorm",
  thunderstorm: "thunderstorm",
  wind: "dry",
};

function toFiniteNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const CONDITION_ALIASES: Readonly<Record<string, string>> = {
  hail: "thunderstorm",
};

function resolveConditionAndIcon(
  rawCondition: string | null | undefined,
  rawIcon: string | null | undefined,
): { readonly condition: string; readonly icon: string } {
  const icon = normalizeNonEmptyString(rawIcon)?.toLowerCase();
  const rawDirectCondition = normalizeNonEmptyString(rawCondition)?.toLowerCase();
  const directCondition =
    rawDirectCondition !== undefined && Object.hasOwn(CONDITION_ALIASES, rawDirectCondition)
      ? CONDITION_ALIASES[rawDirectCondition]
      : rawDirectCondition;
  const condition =
    directCondition ??
    (icon !== undefined && Object.hasOwn(ICON_TO_CONDITION, icon)
      ? ICON_TO_CONDITION[icon]
      : "dry");

  return {
    condition,
    icon: icon ?? condition,
  };
}

export function evaluateWeatherHazards(input: WeatherHazardInput): WeatherHazard[] {
  const temperatureC = toFiniteNumber(input.temperatureC);
  const precipitationMm = toFiniteNumber(input.precipitationMm);
  const windSpeedKmh = toFiniteNumber(input.windSpeedKmh);
  const visibilityM = toFiniteNumber(input.visibilityM);
  const condition = input.condition.trim().toLowerCase();

  const hazards: WeatherHazard[] = [];

  if (
    temperatureC !== null &&
    temperatureC <= 1 &&
    ((precipitationMm !== null && precipitationMm > 0) ||
      condition === "snow" ||
      condition === "sleet")
  ) {
    hazards.push("ice_risk");
  }

  if (precipitationMm !== null && precipitationMm >= 4) {
    hazards.push("heavy_rain");
  }

  if (windSpeedKmh !== null && windSpeedKmh >= 60) {
    hazards.push("strong_wind");
  }

  if (visibilityM !== null && visibilityM < 500) {
    hazards.push("low_visibility");
  }

  return hazards;
}

function parseBrightSkyWeatherResponse(raw: unknown): ParsedWeatherRecord[] {
  const envelope = BrightSkyWeatherEnvelopeSchema.parse(raw);
  const records: ParsedWeatherRecord[] = [];

  for (const entry of envelope.weather) {
    const parsed = RawBrightSkyWeatherRecordSchema.safeParse(entry);
    if (!parsed.success) {
      continue;
    }

    const timestampMs = Date.parse(parsed.data.timestamp);
    if (!Number.isFinite(timestampMs)) {
      continue;
    }

    const { condition, icon } = resolveConditionAndIcon(parsed.data.condition, parsed.data.icon);

    records.push({
      timestampMs,
      temperatureC: toFiniteNumber(parsed.data.temperature),
      precipitationMm: toFiniteNumber(parsed.data.precipitation),
      windSpeedKmh: toFiniteNumber(parsed.data.wind_speed),
      visibilityM: toFiniteNumber(parsed.data.visibility),
      condition,
      icon,
    });
  }

  if (records.length === 0) {
    throw new Error("Bright Sky weather response contained no usable hourly records");
  }

  return records;
}

function buildBracketedUtcWindow(etaMs: number): {
  readonly startIso: string;
  readonly endIso: string;
} {
  const floorHourMs = Math.floor(etaMs / HOUR_MS) * HOUR_MS;
  const ceilHourMs = Math.ceil(etaMs / HOUR_MS) * HOUR_MS;

  return {
    startIso: new Date(floorHourMs - HOUR_MS).toISOString(),
    endIso: new Date(ceilHourMs + HOUR_MS).toISOString(),
  };
}

function selectClosestRecord(
  records: readonly ParsedWeatherRecord[],
  etaMs: number,
): ParsedWeatherRecord | undefined {
  let best: ParsedWeatherRecord | undefined;
  let bestDiffMs = Number.POSITIVE_INFINITY;

  for (const record of records) {
    const diffMs = Math.abs(record.timestampMs - etaMs);
    if (
      diffMs < bestDiffMs ||
      (diffMs === bestDiffMs && best !== undefined && record.timestampMs < best.timestampMs)
    ) {
      best = record;
      bestDiffMs = diffMs;
    }
  }

  if (best === undefined || bestDiffMs > MAX_WEATHER_DELTA_MS) {
    return undefined;
  }

  return best;
}

type SettledWaypointWeather =
  | { readonly status: "fulfilled"; readonly segment: WeatherSegment }
  | { readonly status: "skipped" }
  | { readonly status: "degraded" };

async function fetchWaypointWeather(sampled: SampledWaypoint): Promise<SettledWaypointWeather> {
  const { waypointIndex, waypoint } = sampled;
  if (!isValidGeoPoint(waypoint.point)) {
    return { status: "skipped" };
  }

  const etaMs = Date.parse(waypoint.etaIso);
  if (!Number.isFinite(etaMs)) {
    return { status: "skipped" };
  }

  const { startIso, endIso } = buildBracketedUtcWindow(etaMs);
  const params = new URLSearchParams({
    lat: String(waypoint.point.lat),
    lon: String(waypoint.point.lon),
    date: startIso,
    last_date: endIso,
    units: "dwd",
  });
  const url = `${BRIGHTSKY_WEATHER_URL}?${params.toString()}`;
  const cacheKey = `brightsky:weather:${formatRoundedCoord(waypoint.point.lat)},${formatRoundedCoord(waypoint.point.lon)}:${startIso}:${endIso}`;

  try {
    const records = await fetchJsonWithCache(url, {
      ttlSeconds: BRIGHTSKY_WEATHER_TTL_SECONDS,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      cacheKey,
      parse: parseBrightSkyWeatherResponse,
    });

    const closest = selectClosestRecord(records, etaMs);
    if (closest === undefined) {
      return { status: "degraded" };
    }

    const { temperatureC, precipitationMm, windSpeedKmh, visibilityM, condition, icon } = closest;

    return {
      status: "fulfilled",
      segment: {
        waypointIndex,
        point: waypoint.point,
        etaIso: waypoint.etaIso,
        temperatureC,
        precipitationMm,
        windSpeedKmh,
        visibilityM,
        condition,
        icon,
        hazards: evaluateWeatherHazards(closest),
      },
    };
  } catch {
    return { status: "degraded" };
  }
}

export async function getRouteWeather(route: RouteContext): Promise<RouteWeatherResult> {
  const sampledWaypoints = sampleWaypointsForIntelligence(route.waypoints);
  if (sampledWaypoints.length === 0) {
    return {
      weatherAlongRoute: [],
      degradedSources: [],
    };
  }

  const outcomes = await mapWithConcurrency(
    sampledWaypoints,
    MAX_CONCURRENT_WEATHER_REQUESTS,
    fetchWaypointWeather,
  );

  const weatherAlongRoute: WeatherSegment[] = [];
  let hasDegraded = false;

  for (const outcome of outcomes) {
    if (outcome.status === "fulfilled") {
      weatherAlongRoute.push(outcome.segment);
    } else if (outcome.status === "degraded") {
      hasDegraded = true;
    }
  }

  return {
    weatherAlongRoute,
    degradedSources: hasDegraded ? ["brightsky"] : [],
  };
}
