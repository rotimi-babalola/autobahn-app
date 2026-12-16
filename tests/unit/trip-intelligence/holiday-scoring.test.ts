import { describe, expect, it } from "vitest";
import { evaluateHolidayAdvisories } from "@/modules/trip-intelligence";

describe("evaluateHolidayAdvisories (pure Reisewelle scoring)", () => {
  it("scores public holidays on the departure date as high on long-weekend/clustered days and moderate on isolated mid-week days", () => {
    // 2026-05-01 is Friday (long-weekend wave -> high)
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-01",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Tag der Arbeit", date: "2026-05-01" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "public_holiday",
        name: "Tag der Arbeit",
        startDate: "2026-05-01",
        endDate: "2026-05-01",
        congestionRisk: "high",
      },
    ]);

    // 2026-11-01 is Sunday and 2026-05-25 is Monday -> both high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-01",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Allerheiligen", date: "2026-11-01" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("high");

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-25",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Pfingstmontag", date: "2026-05-25" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("high");

    // 2026-11-18 is Wednesday (isolated mid-week holiday -> moderate)
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-18",
        states: [
          {
            state: "SN",
            publicHolidays: [{ name: "Buß- und Bettag", date: "2026-11-18" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "SN",
        kind: "public_holiday",
        name: "Buß- und Bettag",
        startDate: "2026-11-18",
        endDate: "2026-11-18",
        congestionRisk: "moderate",
      },
    ]);

    // Adjacent mid-week holiday cluster (Wed + Thu -> high)
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-18",
        states: [
          {
            state: "BY",
            publicHolidays: [
              { name: "Feiertag A", date: "2026-11-18" },
              { name: "Feiertag B", date: "2026-11-19" },
            ],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "public_holiday",
        name: "Feiertag A",
        startDate: "2026-11-18",
        endDate: "2026-11-18",
        congestionRisk: "high",
      },
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Feiertag B",
        startDate: "2026-11-18",
        endDate: "2026-11-19",
        congestionRisk: "moderate",
      },
    ]);
  });

  it("detects classic Brückentag and long-weekend ±1 day windows as high, mid-week ±1 day as moderate, and excludes ±2 days", () => {
    // Thu Christi Himmelfahrt (2026-05-14) + Fri departure (2026-05-15) -> classic Brückentag high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-15",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Christi Himmelfahrt", date: "2026-05-14" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Christi Himmelfahrt",
        startDate: "2026-05-14",
        endDate: "2026-05-15",
        congestionRisk: "high",
      },
    ]);

    // Tue Heilige Drei Könige (2026-01-06) + Mon departure (2026-01-05) -> classic Brückentag high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-01-05",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Heilige Drei Könige", date: "2026-01-06" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "BY",
        kind: "bridge_day_window",
        name: "Heilige Drei Könige",
        startDate: "2026-01-05",
        endDate: "2026-01-06",
        congestionRisk: "high",
      },
    ]);

    // Fri Karfreitag (2026-04-03) + Thu departure (2026-04-02) -> outbound long-weekend rush high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-04-02",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Karfreitag", date: "2026-04-03" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "HE",
        kind: "bridge_day_window",
        name: "Karfreitag",
        startDate: "2026-04-02",
        endDate: "2026-04-03",
        congestionRisk: "high",
      },
    ]);

    // Sat holiday (2026-10-03) + Fri departure (2026-10-02) -> high; Sun holiday (2026-11-01) + Mon departure (2026-11-02) -> high
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-10-02",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Tag der Deutschen Einheit", date: "2026-10-03" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("high");

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-02",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Allerheiligen", date: "2026-11-01" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("high");

    // Mon Pfingstmontag (2026-05-25) + Sun departure (2026-05-24) -> high; Tue departure (2026-05-26) -> moderate
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-24",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Pfingstmontag", date: "2026-05-25" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("high");

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-26",
        states: [
          {
            state: "HE",
            publicHolidays: [{ name: "Pfingstmontag", date: "2026-05-25" }],
            schoolVacations: [],
          },
        ],
      })[0]?.congestionRisk,
    ).toBe("moderate");

    // Wed holiday (2026-11-18) + Tue departure (2026-11-17) -> moderate; Mon departure (2026-11-16, -2d) -> excluded
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-17",
        states: [
          {
            state: "SN",
            publicHolidays: [{ name: "Buß- und Bettag", date: "2026-11-18" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([
      {
        state: "SN",
        kind: "bridge_day_window",
        name: "Buß- und Bettag",
        startDate: "2026-11-17",
        endDate: "2026-11-18",
        congestionRisk: "moderate",
      },
    ]);

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-11-16",
        states: [
          {
            state: "SN",
            publicHolidays: [{ name: "Buß- und Bettag", date: "2026-11-18" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([]);
  });

  it("scores school vacation ±2 day start/end changeover windows as high, mid-vacation as moderate, and excludes ±3 days outside", () => {
    const sommerferien = [{ name: "Sommerferien", startDate: "2026-08-03", endDate: "2026-09-14" }];
    const score = (departureDate: string) =>
      evaluateHolidayAdvisories({
        departureDate,
        states: [{ state: "BY", publicHolidays: [], schoolVacations: sommerferien }],
      });

    // Outside start (-3d) and outside end (+3d) -> empty
    expect(score("2026-07-31")).toEqual([]);
    expect(score("2026-09-17")).toEqual([]);

    // Start transition window: -2d, 0d, +2d -> high
    expect(score("2026-08-01")[0]?.congestionRisk).toBe("high");
    expect(score("2026-08-03")[0]?.congestionRisk).toBe("high");
    expect(score("2026-08-05")[0]?.congestionRisk).toBe("high");

    // Mid-vacation: start + 3d through end - 3d -> moderate
    expect(score("2026-08-06")).toEqual([
      {
        state: "BY",
        kind: "school_vacation",
        name: "Sommerferien",
        startDate: "2026-08-03",
        endDate: "2026-09-14",
        congestionRisk: "moderate",
      },
    ]);
    expect(score("2026-09-11")[0]?.congestionRisk).toBe("moderate");

    // End transition window: -2d, 0d, +2d -> high
    expect(score("2026-09-12")[0]?.congestionRisk).toBe("high");
    expect(score("2026-09-14")[0]?.congestionRisk).toBe("high");
    expect(score("2026-09-16")[0]?.congestionRisk).toBe("high");
  });

  it("deduplicates matching advisories retaining the highest risk and sorts deterministically by risk, kind, state, startDate, name, and endDate", () => {
    const result = evaluateHolidayAdvisories({
      departureDate: "2026-10-03",
      states: [
        {
          state: "HE",
          publicHolidays: [{ name: "Tag der Deutschen Einheit", date: "2026-10-03" }],
          schoolVacations: [
            { name: "Herbstferien", startDate: "2026-10-05", endDate: "2026-10-17" },
            { name: "Herbstferien", startDate: "2026-10-05", endDate: "2026-10-17" },
            { name: "Herbstferien", startDate: "2026-10-05", endDate: "2026-10-12" },
          ],
        },
        {
          state: "BY",
          publicHolidays: [{ name: "Tag der Deutschen Einheit", date: "2026-10-03" }],
          schoolVacations: [
            { name: "Mid Vacation", startDate: "2026-09-20", endDate: "2026-10-20" },
          ],
        },
      ],
    });

    expect(result).toEqual([
      {
        state: "HE",
        kind: "school_vacation",
        name: "Herbstferien",
        startDate: "2026-10-05",
        endDate: "2026-10-12",
        congestionRisk: "high",
      },
      {
        state: "HE",
        kind: "school_vacation",
        name: "Herbstferien",
        startDate: "2026-10-05",
        endDate: "2026-10-17",
        congestionRisk: "high",
      },
      {
        state: "BY",
        kind: "public_holiday",
        name: "Tag der Deutschen Einheit",
        startDate: "2026-10-03",
        endDate: "2026-10-03",
        congestionRisk: "high",
      },
      {
        state: "HE",
        kind: "public_holiday",
        name: "Tag der Deutschen Einheit",
        startDate: "2026-10-03",
        endDate: "2026-10-03",
        congestionRisk: "high",
      },
      {
        state: "BY",
        kind: "school_vacation",
        name: "Mid Vacation",
        startDate: "2026-09-20",
        endDate: "2026-10-20",
        congestionRisk: "moderate",
      },
    ]);

    // Duplicate state block with adjacent holiday upgrades the same public_holiday key from moderate -> high
    const upgraded = evaluateHolidayAdvisories({
      departureDate: "2026-11-18",
      states: [
        {
          state: "BY",
          publicHolidays: [{ name: "Feiertag A", date: "2026-11-18" }],
          schoolVacations: [],
        },
        {
          state: "BY",
          publicHolidays: [
            { name: "Feiertag A", date: "2026-11-18" },
            { name: "Feiertag B", date: "2026-11-19" },
          ],
          schoolVacations: [],
        },
      ],
    });
    expect(
      upgraded.find((a) => a.name === "Feiertag A" && a.kind === "public_holiday")?.congestionRisk,
    ).toBe("high");
  });

  it("ignores invalid departure dates and malformed holiday/vacation entries safely", () => {
    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-02-30",
        states: [
          {
            state: "BY",
            publicHolidays: [{ name: "Neujahrstag", date: "2026-01-01" }],
            schoolVacations: [],
          },
        ],
      }),
    ).toEqual([]);

    expect(
      evaluateHolidayAdvisories({
        departureDate: "2026-05-01",
        states: [
          {
            state: "BY",
            publicHolidays: [
              { name: "   ", date: "2026-05-01" },
              { name: "Bad Date", date: "2026-02-30" },
            ],
            schoolVacations: [
              { name: "Inverted", startDate: "2026-05-10", endDate: "2026-05-01" },
              { name: "", startDate: "2026-05-01", endDate: "2026-05-05" },
            ],
          },
        ],
      }),
    ).toEqual([]);
  });
});
