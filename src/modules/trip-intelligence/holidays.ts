import "server-only";
import { z } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { getBundeslandSlug } from "@/lib/bundesland";
import { DEFAULT_HTTP_TIMEOUT_MS, fetchJsonWithCache } from "@/lib/http";
import type { RouteContext } from "@/modules/route-engine";
import {
  evaluateHolidayAdvisories,
  formatCivilDateFromDayNumber,
  getCivilYear,
  parseCivilDateDayNumber,
  resolveGermanCalendarDate,
} from "./holiday-scoring";
import type {
  BundeslandCode,
  HolidayAdvisoriesResult,
  PublicHolidayEntry,
  SchoolVacationEntry,
  StateHolidayData,
} from "./types";

const FEIERTAGE_API_URL = "https://feiertage-api.de/api/";
const MEHR_SCHULFERIEN_BASE_URL = "https://www.mehr-schulferien.de/api/v2.1/federal-states";
const HOLIDAY_CACHE_TTL_SECONDS = 86_400;
const MAX_CONCURRENT_HOLIDAY_REQUESTS = 6;

const FeiertageEnvelopeSchema = z
  .unknown()
  .refine(
    (value): value is Record<string, unknown> =>
      value !== null && typeof value === "object" && !Array.isArray(value),
    { message: "Expected a JSON object for feiertage-api.de payload" },
  );

const RawFeiertagEntrySchema = z.object({
  datum: z.string(),
  hinweis: z.string().nullable().optional(),
});

const SchulferienEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
});

const RawSchulferienPeriodSchema = z.object({
  name: z.string(),
  starts_on: z.string(),
  ends_on: z.string(),
  type: z.string().nullable().optional(),
  is_school_vacation: z.boolean().nullable().optional(),
});

function parseFeiertageResponse(raw: unknown): PublicHolidayEntry[] {
  const envelope = FeiertageEnvelopeSchema.parse(raw);
  const entries = Object.entries(envelope);
  const holidays: PublicHolidayEntry[] = [];

  for (const [rawName, rawEntry] of entries) {
    const name = rawName.trim();
    if (name.length === 0) {
      continue;
    }

    const parsed = RawFeiertagEntrySchema.safeParse(rawEntry);
    if (!parsed.success) {
      continue;
    }

    const dayNumber = parseCivilDateDayNumber(parsed.data.datum);
    if (dayNumber === undefined) {
      continue;
    }

    holidays.push({
      name,
      date: formatCivilDateFromDayNumber(dayNumber),
    });
  }

  if (entries.length > 0 && holidays.length === 0) {
    throw new Error("feiertage-api.de response contained no usable holiday entries");
  }

  return holidays;
}

function parseSchulferienResponse(raw: unknown): SchoolVacationEntry[] {
  const envelope = SchulferienEnvelopeSchema.parse(raw);
  const vacations: SchoolVacationEntry[] = [];

  for (const rawPeriod of envelope.data) {
    const parsed = RawSchulferienPeriodSchema.safeParse(rawPeriod);
    if (!parsed.success) {
      continue;
    }

    const normalizedType = parsed.data.type?.trim().toLowerCase();
    if (parsed.data.is_school_vacation === false || normalizedType === "public_holiday") {
      continue;
    }

    const name = parsed.data.name.trim();
    const startDay = parseCivilDateDayNumber(parsed.data.starts_on);
    const endDay = parseCivilDateDayNumber(parsed.data.ends_on);
    if (name.length === 0 || startDay === undefined || endDay === undefined || startDay > endDay) {
      continue;
    }

    vacations.push({
      name,
      startDate: formatCivilDateFromDayNumber(startDay),
      endDate: formatCivilDateFromDayNumber(endDay),
    });
  }

  return vacations;
}

type HolidayFetchTask =
  | {
      readonly kind: "public_holidays";
      readonly state: BundeslandCode;
      readonly year: number;
    }
  | {
      readonly kind: "school_vacations";
      readonly state: BundeslandCode;
      readonly startDate: string;
      readonly endDate: string;
    };

type HolidayFetchOutcome =
  | {
      readonly kind: "public_holidays";
      readonly state: BundeslandCode;
      readonly status: "fulfilled";
      readonly entries: PublicHolidayEntry[];
    }
  | {
      readonly kind: "school_vacations";
      readonly state: BundeslandCode;
      readonly status: "fulfilled";
      readonly entries: SchoolVacationEntry[];
    }
  | {
      readonly status: "degraded";
    };

async function executeHolidayFetchTask(task: HolidayFetchTask): Promise<HolidayFetchOutcome> {
  if (task.kind === "public_holidays") {
    const params = new URLSearchParams({
      jahr: String(task.year),
      nur_land: task.state,
    });
    const url = `${FEIERTAGE_API_URL}?${params.toString()}`;
    const cacheKey = `holidays:feiertage:${task.year}:${task.state}`;

    try {
      const entries = await fetchJsonWithCache(url, {
        ttlSeconds: HOLIDAY_CACHE_TTL_SECONDS,
        timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
        cacheKey,
        parse: parseFeiertageResponse,
      });
      return {
        kind: "public_holidays",
        state: task.state,
        status: "fulfilled",
        entries,
      };
    } catch {
      return { status: "degraded" };
    }
  }

  const slug = getBundeslandSlug(task.state);
  const params = new URLSearchParams({
    start_date: task.startDate,
    end_date: task.endDate,
    type: "vacation",
  });
  const url = `${MEHR_SCHULFERIEN_BASE_URL}/${slug}/periods?${params.toString()}`;
  const cacheKey = `holidays:schulferien:${slug}:${task.startDate}:${task.endDate}`;

  try {
    const entries = await fetchJsonWithCache(url, {
      ttlSeconds: HOLIDAY_CACHE_TTL_SECONDS,
      timeoutMs: DEFAULT_HTTP_TIMEOUT_MS,
      cacheKey,
      parse: parseSchulferienResponse,
    });
    return {
      kind: "school_vacations",
      state: task.state,
      status: "fulfilled",
      entries,
    };
  } catch {
    return { status: "degraded" };
  }
}

export async function getHolidayAdvisories(route: RouteContext): Promise<HolidayAdvisoriesResult> {
  const uniqueStates = Array.from(new Set(route.statesCrossed));
  if (uniqueStates.length === 0) {
    return {
      holidayAdvisories: [],
      degradedSources: [],
    };
  }

  const departureDate = resolveGermanCalendarDate(route.departureIso);
  const departureDay = parseCivilDateDayNumber(departureDate);
  if (departureDay === undefined) {
    return {
      holidayAdvisories: [],
      degradedSources: [],
    };
  }

  const publicHolidayYears = Array.from(
    new Set([
      getCivilYear(departureDay - 1),
      getCivilYear(departureDay),
      getCivilYear(departureDay + 1),
    ]),
  ).sort((a, b) => a - b);

  const minVacationYear = getCivilYear(departureDay - 2);
  const maxVacationYear = getCivilYear(departureDay + 2);
  const vacationStartDate = `${String(minVacationYear).padStart(4, "0")}-01-01`;
  const vacationEndDate = `${String(maxVacationYear).padStart(4, "0")}-12-31`;

  const tasks: HolidayFetchTask[] = [];
  for (const state of uniqueStates) {
    for (const year of publicHolidayYears) {
      tasks.push({ kind: "public_holidays", state, year });
    }
    tasks.push({
      kind: "school_vacations",
      state,
      startDate: vacationStartDate,
      endDate: vacationEndDate,
    });
  }

  const outcomes = await mapWithConcurrency(
    tasks,
    MAX_CONCURRENT_HOLIDAY_REQUESTS,
    executeHolidayFetchTask,
  );

  const publicHolidaysByState = new Map<BundeslandCode, PublicHolidayEntry[]>();
  const schoolVacationsByState = new Map<BundeslandCode, SchoolVacationEntry[]>();
  for (const state of uniqueStates) {
    publicHolidaysByState.set(state, []);
    schoolVacationsByState.set(state, []);
  }

  let hasDegraded = false;
  for (const outcome of outcomes) {
    if (outcome.status === "degraded") {
      hasDegraded = true;
      continue;
    }

    if (outcome.kind === "public_holidays") {
      publicHolidaysByState.get(outcome.state)?.push(...outcome.entries);
    } else {
      schoolVacationsByState.get(outcome.state)?.push(...outcome.entries);
    }
  }

  const states: StateHolidayData[] = uniqueStates.map((state) => ({
    state,
    publicHolidays: publicHolidaysByState.get(state) ?? [],
    schoolVacations: schoolVacationsByState.get(state) ?? [],
  }));

  return {
    holidayAdvisories: evaluateHolidayAdvisories({ departureDate, states }),
    degradedSources: hasDegraded ? ["holidays"] : [],
  };
}
