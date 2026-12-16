import { describe, expect, it } from "vitest";
import {
  getBundeslandSlug,
  isBundeslandCode,
  resolveBundeslandByAgsPrefix,
  resolveBundeslandCode,
  resolveCityStateCode,
} from "@/lib/bundesland";
import type { BundeslandCode } from "@/lib/domain";
import { formatRoundedCoord } from "@/lib/geo";

describe("shared bundesland registry", () => {
  it("validates canonical BundeslandCode values and maps all 16 AGS two-digit prefixes", () => {
    const agsPairs: ReadonlyArray<readonly [string, string]> = [
      ["01", "SH"],
      ["02", "HH"],
      ["03", "NI"],
      ["04", "HB"],
      ["05", "NW"],
      ["06", "HE"],
      ["07", "RP"],
      ["08", "BW"],
      ["09", "BY"],
      ["10", "SL"],
      ["11", "BE"],
      ["12", "BB"],
      ["13", "MV"],
      ["14", "SN"],
      ["15", "ST"],
      ["16", "TH"],
    ];

    for (const [ags, code] of agsPairs) {
      expect(isBundeslandCode(code)).toBe(true);
      expect(resolveBundeslandByAgsPrefix(ags)).toBe(code);
    }

    expect(isBundeslandCode("XX")).toBe(false);
    expect(resolveBundeslandByAgsPrefix("00")).toBeUndefined();
    expect(resolveBundeslandByAgsPrefix("17")).toBeUndefined();
    expect(resolveBundeslandByAgsPrefix(null)).toBeUndefined();
  });

  it("resolves official prefixes, umlauts, English names, and city-states", () => {
    expect(resolveBundeslandCode("Freistaat Bayern")).toBe("BY");
    expect(resolveBundeslandCode("Baden-Württemberg")).toBe("BW");
    expect(resolveBundeslandCode("North Rhine-Westphalia")).toBe("NW");
    expect(resolveCityStateCode("Bremerhaven")).toBe("HB");
    expect(resolveBundeslandCode(undefined, "Berlin")).toBe("BE");
  });

  it("maps all 16 Bundesland codes to canonical mehr-schulferien.de API v2.1 slugs", () => {
    const expectedSlugs: Record<BundeslandCode, string> = {
      BW: "baden-wuerttemberg",
      BY: "bayern",
      BE: "berlin",
      BB: "brandenburg",
      HB: "bremen",
      HH: "hamburg",
      HE: "hessen",
      MV: "mecklenburg-vorpommern",
      NI: "niedersachsen",
      NW: "nordrhein-westfalen",
      RP: "rheinland-pfalz",
      SL: "saarland",
      SN: "sachsen",
      ST: "sachsen-anhalt",
      SH: "schleswig-holstein",
      TH: "thueringen",
    };

    for (const [code, slug] of Object.entries(expectedSlugs) as Array<[BundeslandCode, string]>) {
      expect(getBundeslandSlug(code)).toBe(slug);
    }
  });

  it("formats rounded coordinates and avoids negative zero", () => {
    expect(formatRoundedCoord(48.1371)).toBe("48.14");
    expect(formatRoundedCoord(-0.001)).toBe("0.00");
    expect(formatRoundedCoord(-0.001, 0)).toBe("0");
  });
});
