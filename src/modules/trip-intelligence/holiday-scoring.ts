import type {
  HolidayAdvisory,
  HolidayAdvisoryKind,
  HolidayEvaluationInput,
  RiskLevel,
} from "./types";

const ISO_CIVIL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_LEADING_DATE_REGEX = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/;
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

export function parseCivilDateDayNumber(rawDate: string): number | undefined {
  const match = ISO_CIVIL_DATE_REGEX.exec(rawDate.trim());
  if (match === null) {
    return undefined;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const date = new Date(utcMs);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return undefined;
  }

  return Math.floor(utcMs / MS_PER_DAY);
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

function parseValidDepartureTimestamp(departureIso: string): number | undefined {
  const trimmed = departureIso.trim();
  const leadingDateMatch = ISO_LEADING_DATE_REGEX.exec(trimmed);
  if (leadingDateMatch !== null && parseCivilDateDayNumber(leadingDateMatch[1]) === undefined) {
    return undefined;
  }

  const parsedMs = Date.parse(trimmed);
  return Number.isFinite(parsedMs) ? parsedMs : undefined;
}

export function resolveGermanCalendarDate(departureIso: string): string {
  const parsedMs = parseValidDepartureTimestamp(departureIso);
  const referenceDate = parsedMs !== undefined ? new Date(parsedMs) : new Date();
  const parts = berlinDateFormatter.formatToParts(referenceDate);

  let year = "";
  let month = "";
  let day = "";
  for (const part of parts) {
    if (part.type === "year") {
      year = part.value;
    } else if (part.type === "month") {
      month = part.value;
    } else if (part.type === "day") {
      day = part.value;
    }
  }

  return `${year}-${month}-${day}`;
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

function compareAdvisories(a: HolidayAdvisory, b: HolidayAdvisory): number {
  const riskDiff = RISK_RANK[b.congestionRisk] - RISK_RANK[a.congestionRisk];
  if (riskDiff !== 0) {
    return riskDiff;
  }

  const kindDiff = KIND_RANK[b.kind] - KIND_RANK[a.kind];
  if (kindDiff !== 0) {
    return kindDiff;
  }

  const stateDiff = a.state.localeCompare(b.state);
  if (stateDiff !== 0) {
    return stateDiff;
  }

  const startDiff = a.startDate.localeCompare(b.startDate);
  if (startDiff !== 0) {
    return startDiff;
  }

  return a.name.localeCompare(b.name);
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
