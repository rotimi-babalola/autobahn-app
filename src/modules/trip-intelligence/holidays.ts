import "server-only";
import { z } from "zod";
import { mapWithConcurrency } from "@/lib/async";
import { getBundeslandSlug, isBundeslandCode } from "@/lib/bundesland";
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
export const HOLIDAY_FETCH_BUDGET_MS = 12_000;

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
  is_public_holiday: z.boolean().nullable().optional(),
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
  let validRecordCount = 0;

  for (const rawPeriod of envelope.data) {
    const parsed = RawSchulferienPeriodSchema.safeParse(rawPeriod);
    if (!parsed.success) {
      continue;
    }

    const name = parsed.data.name.trim();
    const startDay = parseCivilDateDayNumber(parsed.data.starts_on);
    const endDay = parseCivilDateDayNumber(parsed.data.ends_on);
    if (name.length === 0 || startDay === undefined || endDay === undefined || startDay > endDay) {
      continue;
    }

    validRecordCount += 1;

    const normalizedType = parsed.data.type?.trim().toLowerCase();
    const isNonVacationType =
      normalizedType !== undefined &&
      normalizedType !== "school_vacation" &&
      normalizedType !== "vacation";
    if (
      parsed.data.is_school_vacation === false ||
      parsed.data.is_public_holiday === true ||
      isNonVacationType
    ) {
      continue;
    }

    vacations.push({
      name,
      startDate: formatCivilDateFromDayNumber(startDay),
      endDate: formatCivilDateFromDayNumber(endDay),
    });
  }

  if (envelope.data.length > 0 && validRecordCount === 0) {
    throw new Error("mehr-schulferien.de response contained no usable period entries");
  }

  return vacations;
}

interface MutableStateHolidayData {
  readonly state: BundeslandCode;
  readonly publicHolidays: PublicHolidayEntry[];
  readonly schoolVacations: SchoolVacationEntry[];
}

interface HolidayFetchJob {
  readonly run: (timeoutMs: number) => Promise<void>;
}

function createFetchJob<T>(
  url: string,
  cacheKey: string,
  parse: (raw: unknown) => T,
  onSuccess: (entries: T) => void,
): HolidayFetchJob {
  return {
    run: async (timeoutMs) => {
      const entries = await fetchJsonWithCache(url, {
        ttlSeconds: HOLIDAY_CACHE_TTL_SECONDS,
        timeoutMs,
        cacheKey,
        parse,
      });
      onSuccess(entries);
    },
  };
}

export async function getHolidayAdvisories(route: RouteContext): Promise<HolidayAdvisoriesResult> {
  const uniqueStates = Array.from(new Set(route.statesCrossed.filter(isBundeslandCode)));
  if (uniqueStates.length === 0) {
    return {
      holidayAdvisories: [],
      degradedSources: [],
    };
  }

  const { date: departureDate, dayNumber: departureDay } = resolveGermanCalendarDate(
    route.departureIso,
  );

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

  const stateDataList: MutableStateHolidayData[] = [];
  const jobs: HolidayFetchJob[] = [];

  for (const state of uniqueStates) {
    const bucket: MutableStateHolidayData = {
      state,
      publicHolidays: [],
      schoolVacations: [],
    };
    stateDataList.push(bucket);

    for (const year of publicHolidayYears) {
      const params = new URLSearchParams({ jahr: String(year), nur_land: state });
      jobs.push(
        createFetchJob(
          `${FEIERTAGE_API_URL}?${params.toString()}`,
          `holidays:feiertage:${year}:${state}`,
          parseFeiertageResponse,
          (entries) => {
            bucket.publicHolidays.push(...entries);
          },
        ),
      );
    }

    const slug = getBundeslandSlug(state);
    const vacationParams = new URLSearchParams({
      start_date: vacationStartDate,
      end_date: vacationEndDate,
      type: "vacation",
    });
    jobs.push(
      createFetchJob(
        `${MEHR_SCHULFERIEN_BASE_URL}/${slug}/periods?${vacationParams.toString()}`,
        `holidays:schulferien:${slug}:${vacationStartDate}:${vacationEndDate}`,
        parseSchulferienResponse,
        (entries) => {
          bucket.schoolVacations.push(...entries);
        },
      ),
    );
  }

  const deadlineMs = Date.now() + HOLIDAY_FETCH_BUDGET_MS;
  const degradedFlags = await mapWithConcurrency(
    jobs,
    MAX_CONCURRENT_HOLIDAY_REQUESTS,
    async (job): Promise<boolean> => {
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        return true;
      }

      try {
        await job.run(Math.min(DEFAULT_HTTP_TIMEOUT_MS, remainingMs));
        return false;
      } catch {
        return true;
      }
    },
  );

  const hasDegraded = degradedFlags.some(Boolean);
  const states: readonly StateHolidayData[] = stateDataList;

  return {
    holidayAdvisories: evaluateHolidayAdvisories({ departureDate, states }),
    degradedSources: hasDegraded ? ["holidays"] : [],
  };
}
