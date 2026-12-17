import { parseCivilDateDayNumber, resolveDepartureMs } from "./shared";
import type {
  HolidayAdvisory,
  HolidayAdvisoryKind,
  HolidayEvaluationInput,
  RiskLevel,
} from "./types";

export { parseCivilDateDayNumber };

const MS_PER_DAY = 86_400_000;
const GERMAN_TIMEZONE = "Europe/Berlin";

const SUNDAY = 0;
const MONDAY = 1;
const TUESDAY = 2;
const THURSDAY = 4;
const FRIDAY = 5;
const SATURDAY = 6;

const RISK_RANK: Readonly<Record<RiskLevel, number>> = {
  high: 3,
  moderate: 2,
  low: 1,
};

const KIND_RANK: Readonly<Record<HolidayAdvisoryKind, number>> = {
  school_vacation: 3,
  bridge_day_window: 2,
  public_holiday: 1,
};

const berlinDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: GERMAN_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export interface ResolvedCivilDate {
  readonly date: string;
  readonly dayNumber: number;
}

export function formatCivilDateFromDayNumber(dayNumber: number): string {
  const date = new Date(dayNumber * MS_PER_DAY);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getCivilDayOfWeek(dayNumber: number): number {
  return new Date(dayNumber * MS_PER_DAY).getUTCDay();
}

export function getCivilYear(dayNumber: number): number {
  return new Date(dayNumber * MS_PER_DAY).getUTCFullYear();
}

export function resolveGermanCalendarDate(departureIso: string): ResolvedCivilDate {
  const referenceDate = new Date(resolveDepartureMs(departureIso));
  const parts = berlinDateFormatter.formatToParts(referenceDate);

  let year = 0;
  let month = 0;
  let day = 0;
  for (const part of parts) {
    if (part.type === "year") {
      year = Number(part.value);
    } else if (part.type === "month") {
      month = Number(part.value);
    } else if (part.type === "day") {
      day = Number(part.value);
    }
  }

  const dayNumber = Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
  return {
    date: formatCivilDateFromDayNumber(dayNumber),
    dayNumber,
  };
}

function isHighRiskOnHolidayDate(
  holidayDay: number,
  allHolidayDaysInState: ReadonlySet<number>,
): boolean {
  const dow = getCivilDayOfWeek(holidayDay);
  if (dow === SUNDAY || dow === MONDAY || dow === FRIDAY || dow === SATURDAY) {
    return true;
  }
  return allHolidayDaysInState.has(holidayDay - 1) || allHolidayDaysInState.has(holidayDay + 1);
}

function isHighRiskBridgeWindow(holidayDay: number, departureDay: number): boolean {
  const holidayDow = getCivilDayOfWeek(holidayDay);
  const departureDow = getCivilDayOfWeek(departureDay);

  if (holidayDow === THURSDAY && departureDow === FRIDAY) {
    return true;
  }
  if (holidayDow === TUESDAY && departureDow === MONDAY) {
    return true;
  }
  if (holidayDow === FRIDAY && (departureDow === THURSDAY || departureDow === SATURDAY)) {
    return true;
  }
  if (holidayDow === MONDAY && departureDow === SUNDAY) {
    return true;
  }
  if (holidayDow === SATURDAY || holidayDow === SUNDAY) {
    return true;
  }
  return false;
}

function advisoryKey(advisory: HolidayAdvisory): string {
  return `${advisory.state}|${advisory.kind}|${advisory.name}|${advisory.startDate}|${advisory.endDate}`;
}

function compareCodepoint(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

function compareAdvisories(a: HolidayAdvisory, b: HolidayAdvisory): number {
  const riskDiff = RISK_RANK[b.congestionRisk] - RISK_RANK[a.congestionRisk];
  if (riskDiff !== 0) {
    return riskDiff;
  }

  const kindDiff = KIND_RANK[b.kind] - KIND_RANK[a.kind];
  if (kindDiff !== 0) {
    return kindDiff;
  }

  const stateDiff = compareCodepoint(a.state, b.state);
  if (stateDiff !== 0) {
    return stateDiff;
  }

  const startDiff = compareCodepoint(a.startDate, b.startDate);
  if (startDiff !== 0) {
    return startDiff;
  }

  const nameDiff = compareCodepoint(a.name, b.name);
  if (nameDiff !== 0) {
    return nameDiff;
  }

  return compareCodepoint(a.endDate, b.endDate);
}

export function evaluateHolidayAdvisories(input: HolidayEvaluationInput): HolidayAdvisory[] {
  const departureDay = parseCivilDateDayNumber(input.departureDate);
  if (departureDay === undefined) {
    return [];
  }

  const departureDate = formatCivilDateFromDayNumber(departureDay);
  const deduped = new Map<string, HolidayAdvisory>();

  const recordAdvisory = (advisory: HolidayAdvisory) => {
    const key = advisoryKey(advisory);
    const existing = deduped.get(key);
    if (
      existing === undefined ||
      RISK_RANK[advisory.congestionRisk] > RISK_RANK[existing.congestionRisk]
    ) {
      deduped.set(key, advisory);
    }
  };

  for (const stateData of input.states) {
    const parsedHolidays: Array<{
      readonly name: string;
      readonly day: number;
      readonly date: string;
    }> = [];
    const holidayDays = new Set<number>();

    for (const holiday of stateData.publicHolidays) {
      const name = holiday.name.trim();
      const day = parseCivilDateDayNumber(holiday.date);
      if (name.length === 0 || day === undefined) {
        continue;
      }
      holidayDays.add(day);
      parsedHolidays.push({ name, day, date: formatCivilDateFromDayNumber(day) });
    }

    for (const holiday of parsedHolidays) {
      const delta = departureDay - holiday.day;
      if (delta === 0) {
        recordAdvisory({
          state: stateData.state,
          kind: "public_holiday",
          name: holiday.name,
          startDate: holiday.date,
          endDate: holiday.date,
          congestionRisk: isHighRiskOnHolidayDate(holiday.day, holidayDays) ? "high" : "moderate",
        });
      } else if (Math.abs(delta) === 1) {
        const startDate = delta < 0 ? departureDate : holiday.date;
        const endDate = delta < 0 ? holiday.date : departureDate;
        recordAdvisory({
          state: stateData.state,
          kind: "bridge_day_window",
          name: holiday.name,
          startDate,
          endDate,
          congestionRisk: isHighRiskBridgeWindow(holiday.day, departureDay) ? "high" : "moderate",
        });
      }
    }

    for (const vacation of stateData.schoolVacations) {
      const name = vacation.name.trim();
      const startDay = parseCivilDateDayNumber(vacation.startDate);
      const endDay = parseCivilDateDayNumber(vacation.endDate);
      if (
        name.length === 0 ||
        startDay === undefined ||
        endDay === undefined ||
        startDay > endDay
      ) {
        continue;
      }

      const startDate = formatCivilDateFromDayNumber(startDay);
      const endDate = formatCivilDateFromDayNumber(endDay);
      const nearStart = Math.abs(departureDay - startDay) <= 2;
      const nearEnd = Math.abs(departureDay - endDay) <= 2;

      if (nearStart || nearEnd) {
        recordAdvisory({
          state: stateData.state,
          kind: "school_vacation",
          name,
          startDate,
          endDate,
          congestionRisk: "high",
        });
      } else if (departureDay > startDay && departureDay < endDay) {
        recordAdvisory({
          state: stateData.state,
          kind: "school_vacation",
          name,
          startDate,
          endDate,
          congestionRisk: "moderate",
        });
      }
    }
  }

  return Array.from(deduped.values()).sort(compareAdvisories);
}
