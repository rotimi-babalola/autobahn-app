import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getAutobahnRoadCatalog,
  getStaticAutobahnRoads,
  resolveCorridorRoad,
} from "@/lib/autobahn-catalog";
import {
  compareAutobahnIds,
  groupAutobahnRoads,
  MAJOR_AUTOBAHN_IDS,
  sortAutobahnIds,
  toAutobahnSlug,
} from "@/lib/domain";
import { clearHttpCache } from "@/lib/http";
import {
  isKnownStaticAutobahnId,
  resolveCanonicalStaticAutobahnId,
  resolveNormalizedStaticCorridorSlug,
  STATIC_AUTOBAHN_ROADS,
} from "@/lib/static-autobahn-roads";
import { listStaticCorridorRoadIds } from "@/modules/route-engine";
import roadsFixture from "../../fixtures/autobahn/roads.json";
import { getRequestUrl, jsonResponse } from "../helpers/http";

describe("server-only Autobahn road catalog & corridor validation (src/lib/autobahn-catalog.ts)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllGlobals();
  });

  it("exports Germany's six major Autobahnen and normalizes/sorts road identifiers numerically", () => {
    expect(MAJOR_AUTOBAHN_IDS).toEqual(["A1", "A2", "A3", "A5", "A7", "A9"]);

    expect(compareAutobahnIds("A2", "A10")).toBeLessThan(0);
    expect(compareAutobahnIds("A99", "A100")).toBeLessThan(0);
    expect(compareAutobahnIds("A10", "A2")).toBeGreaterThan(0);
    expect(compareAutobahnIds("A3", "A3")).toBe(0);

    // Non-Autobahn inputs fall back cleanly to deterministic lexicographic ordering (never NaN)
    expect(compareAutobahnIds("B10", "B2")).toBe(-1);
    expect(compareAutobahnIds("B2", "B10")).toBe(1);
    expect(compareAutobahnIds("B2", "B2")).toBe(0);
    expect(compareAutobahnIds("A995", "B2")).toBeLessThan(0);
    expect(compareAutobahnIds("B2", "A1")).toBeGreaterThan(0);
    expect(["B2", "A10", "B10", "A2", "invalid"].sort(compareAutobahnIds)).toEqual([
      "A2",
      "A10",
      "B10",
      "B2",
      "invalid",
    ]);

    expect(
      sortAutobahnIds([
        "A100",
        "a2",
        "A10",
        "a 3",
        "A99",
        "A1",
        "A3",
        "B2",
        "invalid",
        "",
        null,
        42,
      ]),
    ).toEqual(["A1", "A2", "A3", "A10", "A99", "A100"]);

    expect(toAutobahnSlug("A3")).toBe("a3");
    expect(toAutobahnSlug(" a 100 ")).toBe("a100");
    expect(() => toAutobahnSlug("invalid")).toThrow(/Invalid Autobahn/i);
  });

  it("groups Autobahn roads into featured major, national (A1–A9), regional (A10–A99), and urban (A100+) sections in strict numeric order", () => {
    const groups = groupAutobahnRoads([
      "A100",
      "A995",
      "A10",
      "a 3",
      "A2",
      "A99",
      "A1",
      "A4",
      "A9",
      "A115",
      "A40",
      "A7",
      "A5",
      "A3",
      "A0",
      "B2",
      "invalid",
      null,
    ]);

    expect(groups).toEqual({
      major: ["A1", "A2", "A3", "A5", "A7", "A9"],
      national: ["A1", "A2", "A3", "A4", "A5", "A7", "A9"],
      regional: ["A10", "A40", "A99"],
      urban: ["A100", "A115", "A995"],
    });

    // Partitioning the full 119-road static catalog accounts for every motorway with numeric order preserved
    const fullGroups = groupAutobahnRoads(getStaticAutobahnRoads());
    expect(fullGroups.major).toEqual(["A1", "A2", "A3", "A5", "A7", "A9"]);
    expect(fullGroups.national).toEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "A9"]);
    expect(fullGroups.regional[0]).toBe("A10");
    expect(fullGroups.regional[fullGroups.regional.length - 1]).toBe("A99");
    expect(fullGroups.urban[0]).toBe("A100");
    expect(fullGroups.urban[fullGroups.urban.length - 1]).toBe("A995");
    expect(fullGroups.national.length + fullGroups.regional.length + fullGroups.urban.length).toBe(
      119,
    );

    // Partial road list filters major group to present roads only
    expect(groupAutobahnRoads(["A9", "A20", "A3"])).toEqual({
      major: ["A3", "A9"],
      national: ["A3", "A9"],
      regional: ["A20"],
      urban: [],
    });

    expect(groupAutobahnRoads([])).toEqual({
      major: [],
      national: [],
      regional: [],
      urban: [],
    });
  });

  it("exposes all 119 bundled static German motorways in numeric order in exact parity with corridor-geometries.json", () => {
    const staticRoads = getStaticAutobahnRoads();
    const geometryRoads = sortAutobahnIds(listStaticCorridorRoadIds());

    expect(staticRoads).toHaveLength(119);
    expect(staticRoads).toBe(STATIC_AUTOBAHN_ROADS);
    expect(staticRoads).toEqual(geometryRoads);
    expect(new Set(staticRoads).size).toBe(119);
    expect(staticRoads[0]).toBe("A1");
    expect(staticRoads.indexOf("A2")).toBeLessThan(staticRoads.indexOf("A10"));
    expect(staticRoads.indexOf("A99")).toBeLessThan(staticRoads.indexOf("A100"));
    expect(staticRoads[staticRoads.length - 1]).toBe("A995");
    expect(isKnownStaticAutobahnId("A3")).toBe(true);
    expect(isKnownStaticAutobahnId("A4")).toBe(true);
    expect(isKnownStaticAutobahnId("A999")).toBe(false);
    for (const major of MAJOR_AUTOBAHN_IDS) {
      expect(staticRoads).toContain(major);
    }
  });

  it("merges normalized live roads with the 119-road static baseline in numeric order with isDegraded: false when upstream succeeds", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        roads: ["A101", "A100", "A10", "a 3", "A2", "A99", "A1", "A3", "B10", "A995", "A7"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const catalog = await getAutobahnRoadCatalog();

    expect(catalog.isDegraded).toBe(false);
    expect(catalog.roads).toHaveLength(120);
    expect(catalog.roads).toContain("A4");
    expect(catalog.roads).toContain("A101");
    expect(catalog.roads.indexOf("A100")).toBeLessThan(catalog.roads.indexOf("A101"));
    expect(catalog.roads.indexOf("A101")).toBeLessThan(catalog.roads.indexOf("A103"));
    expect(catalog.roads).not.toContain("B10");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getRequestUrl(fetchMock.mock.calls[0][0])).toBe(
      "https://verkehr.autobahn.de/o/autobahn/",
    );
  });

  it("falls back seamlessly to the bundled 119-road static catalog with isDegraded: true when upstream fails or returns no valid roads", async () => {
    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Upstream outage", { status: 503 }));
    vi.stubGlobal("fetch", failingFetch);

    const degradedOnHttpError = await getAutobahnRoadCatalog();
    expect(degradedOnHttpError.isDegraded).toBe(true);
    expect(degradedOnHttpError.roads).toEqual(getStaticAutobahnRoads());
    expect(degradedOnHttpError.roads).toHaveLength(119);

    clearHttpCache();
    const networkFailFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("network unreachable"));
    vi.stubGlobal("fetch", networkFailFetch);

    const degradedOnNetworkError = await getAutobahnRoadCatalog();
    expect(degradedOnNetworkError.isDegraded).toBe(true);
    expect(degradedOnNetworkError.roads).toHaveLength(119);

    clearHttpCache();
    const emptyRoadsFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ roads: ["B2", "not-a-road"] }));
    vi.stubGlobal("fetch", emptyRoadsFetch);

    const degradedOnEmptyRoads = await getAutobahnRoadCatalog();
    expect(degradedOnEmptyRoads.isDegraded).toBe(true);
    expect(degradedOnEmptyRoads.roads).toHaveLength(119);
  });

  it("validates and canonicalizes corridor road params: valid lowercase passes, uppercase/spaced redirects, static baseline always resolves, and invalid/absent returns not_found", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(roadsFixture));
    vi.stubGlobal("fetch", fetchMock);

    // Invalid syntax and malformed percent-encoding fail fast without hitting upstream
    expect(await resolveCorridorRoad("invalid")).toEqual({ status: "not_found" });
    expect(await resolveCorridorRoad("b2")).toEqual({ status: "not_found" });
    expect(await resolveCorridorRoad("%E0%A4%A")).toEqual({ status: "not_found" });
    expect(fetchMock).not.toHaveBeenCalled();

    // Valid canonical lowercase slug passes
    const valid = await resolveCorridorRoad("a3");
    expect(valid).toEqual({
      status: "valid",
      roadId: "A3",
      canonicalSlug: "a3",
      catalog: {
        roads: getStaticAutobahnRoads(),
        isDegraded: false,
      },
    });

    // Static-baseline road omitted from the compact live fixture still resolves so middleware 308 never targets a 404
    const staticBaselineValid = await resolveCorridorRoad("a4");
    expect(staticBaselineValid.status).toBe("valid");
    if (staticBaselineValid.status === "valid") {
      expect(staticBaselineValid.roadId).toBe("A4");
      expect(staticBaselineValid.canonicalSlug).toBe("a4");
    }

    const staticBaselineRedirect = await resolveCorridorRoad("A4");
    expect(staticBaselineRedirect.status).toBe("redirect");
    if (staticBaselineRedirect.status === "redirect") {
      expect(staticBaselineRedirect.roadId).toBe("A4");
      expect(staticBaselineRedirect.canonicalSlug).toBe("a4");
    }

    // Non-canonical uppercase or spaced/percent-encoded slugs signal permanent redirect
    const uppercase = await resolveCorridorRoad("A3");
    expect(uppercase.status).toBe("redirect");
    if (uppercase.status === "redirect") {
      expect(uppercase.roadId).toBe("A3");
      expect(uppercase.canonicalSlug).toBe("a3");
    }

    const encodedSpace = await resolveCorridorRoad("a%203");
    expect(encodedSpace.status).toBe("redirect");
    if (encodedSpace.status === "redirect") {
      expect(encodedSpace.roadId).toBe("A3");
      expect(encodedSpace.canonicalSlug).toBe("a3");
    }

    const decodedSpace = await resolveCorridorRoad("a 3");
    expect(decodedSpace.status).toBe("redirect");
    if (decodedSpace.status === "redirect") {
      expect(decodedSpace.roadId).toBe("A3");
      expect(decodedSpace.canonicalSlug).toBe("a3");
    }

    // Valid syntax but absent from resolved Autobahn catalog returns not_found
    expect(await resolveCorridorRoad("a999")).toEqual({ status: "not_found" });
    expect(await resolveCorridorRoad("A999")).toEqual({ status: "not_found" });
  });

  it("validates strict canonical and normalized static corridor slugs offline with zero network fetches", () => {
    const blockedFetch = vi.fn(() => {
      throw new Error("Unexpected network fetch during offline corridor road validation");
    });
    vi.stubGlobal("fetch", blockedFetch);

    // Strict canonical lookup accepts only exact lowercase slugs in STATIC_AUTOBAHN_ROADS
    expect(resolveCanonicalStaticAutobahnId("a3")).toBe("A3");
    expect(resolveCanonicalStaticAutobahnId("a995")).toBe("A995");
    expect(resolveCanonicalStaticAutobahnId("A3")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("A7")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("a%203")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("%20a3")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("a 3")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId(" a3")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("a3 ")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("a03")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("invalid")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("b2")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("%E0%A4%A")).toBeUndefined();
    expect(resolveCanonicalStaticAutobahnId("a999")).toBeUndefined();

    // Normalizing lookup decodes/normalizes variants to canonical slugs for middleware redirects
    expect(resolveNormalizedStaticCorridorSlug("a3")).toBe("a3");
    expect(resolveNormalizedStaticCorridorSlug("A7")).toBe("a7");
    expect(resolveNormalizedStaticCorridorSlug("a%20100")).toBe("a100");
    expect(resolveNormalizedStaticCorridorSlug("%20a3")).toBe("a3");
    expect(resolveNormalizedStaticCorridorSlug("invalid")).toBeUndefined();
    expect(resolveNormalizedStaticCorridorSlug("b2")).toBeUndefined();
    expect(resolveNormalizedStaticCorridorSlug("%E0%A4%A")).toBeUndefined();
    expect(resolveNormalizedStaticCorridorSlug("a999")).toBeUndefined();

    expect(blockedFetch).not.toHaveBeenCalled();
  });

  it("rejects browser runtimes via server-only enforcement", async () => {
    vi.stubGlobal("window", {});
    await expect(getAutobahnRoadCatalog()).rejects.toThrow(/server-only|browser/i);

    vi.resetModules();
    await expect(import("@/lib/autobahn-catalog")).rejects.toThrow(/server-only|browser/i);
  });
});
