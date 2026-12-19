import { describe, expect, it } from "vitest";
import {
  ensureValidDeparture,
  formatLocalDateTimeInput,
  localDateTimeToIso,
} from "@/lib/departure-time";
import { tryParseDepartureIso } from "@/modules/route-engine";

describe("departure-time helpers", () => {
  it("formats a local Date into a zero-padded datetime-local string and returns empty for invalid dates", () => {
    const sample = new Date(2026, 2, 5, 7, 9, 42); // March 5, 2026 07:09:42 local time
    expect(formatLocalDateTimeInput(sample)).toBe("2026-03-05T07:09");
    expect(formatLocalDateTimeInput(new Date(Number.NaN))).toBe("");
  });

  it("converts valid local datetime-local values into ISO-8601 strings with timezone offset compatible with the BFF parser", () => {
    const iso = localDateTimeToIso("2026-11-15T14:30");
    expect(iso).not.toBeNull();
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/);

    const parsed = tryParseDepartureIso(iso!);
    expect(parsed).toBeDefined();

    const expectedLocalEpochMs = new Date(2026, 10, 15, 14, 30, 0, 0).getTime();
    expect(parsed?.epochMs).toBe(expectedLocalEpochMs);
  });

  it("also accepts optional seconds in local datetime-local strings", () => {
    const iso = localDateTimeToIso("2026-07-04T09:15:45");
    expect(iso).not.toBeNull();

    const parsed = tryParseDepartureIso(iso!);
    expect(parsed?.epochMs).toBe(new Date(2026, 6, 4, 9, 15, 45, 0).getTime());
  });

  it.each([
    "",
    "   ",
    "not-a-date",
    "2026-11-15",
    "2026-13-01T10:00",
    "2026-02-30T10:00",
    "2026-04-31T12:00",
    "2026-11-15T24:00",
    "2026-11-15T10:60",
    "2026-11-15T10:00Z",
  ])("rejects empty, malformed, or calendar-invalid local datetime value %j", (invalidValue) => {
    expect(localDateTimeToIso(invalidValue)).toBeNull();
  });

  it("preserves valid local values and falls back to the provided clock when empty or invalid", () => {
    const fallbackNow = new Date(2026, 10, 20, 8, 45, 0);

    const valid = ensureValidDeparture("2026-11-15T14:30", fallbackNow);
    expect(valid.updated).toBe(false);
    expect(valid.localValue).toBe("2026-11-15T14:30");
    expect(valid.iso).toBe(localDateTimeToIso("2026-11-15T14:30"));

    const recovered = ensureValidDeparture("", fallbackNow);
    expect(recovered.updated).toBe(true);
    expect(recovered.localValue).toBe("2026-11-20T08:45");
    expect(recovered.iso).toBe(localDateTimeToIso("2026-11-20T08:45"));
  });
});
