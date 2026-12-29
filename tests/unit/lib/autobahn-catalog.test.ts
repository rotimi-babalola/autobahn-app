import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  compareAutobahnIds,
  getAutobahnRoadCatalog,
  getStaticAutobahnRoads,
  MAJOR_AUTOBAHN_IDS,
  resolveCorridorRoad,
  sortAutobahnIds,
  toAutobahnSlug,
} from "@/lib/autobahn-catalog";
import { STATIC_AUTOBAHN_IDS } from "@/lib/domain";
import { clearHttpCache } from "@/lib/http";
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

  it("exposes all 119 bundled static German motorways in numeric order matching STATIC_AUTOBAHN_IDS", () => {
    const staticRoads = getStaticAutobahnRoads();
    expect(staticRoads).toHaveLength(119);
    expect(staticRoads).toEqual([...STATIC_AUTOBAHN_IDS]);
    expect(new Set(staticRoads).size).toBe(119);
    expect(staticRoads[0]).toBe("A1");
    expect(staticRoads.indexOf("A2")).toBeLessThan(staticRoads.indexOf("A10"));
    expect(staticRoads.indexOf("A99")).toBeLessThan(staticRoads.indexOf("A100"));
    expect(staticRoads[staticRoads.length - 1]).toBe("A995");
    for (const major of MAJOR_AUTOBAHN_IDS) {
      expect(staticRoads).toContain(major);
    }
  });

  it("returns numerically sorted normalized live roads with isDegraded: false when upstream succeeds", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        roads: ["A100", "A10", "a 3", "A2", "A99", "A1", "A3", "B10", "A995", "A7"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const catalog = await getAutobahnRoadCatalog();

    expect(catalog).toEqual({
      roads: ["A1", "A2", "A3", "A7", "A10", "A99", "A100", "A995"],
      isDegraded: false,
    });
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

  it("validates and canonicalizes corridor road params: valid lowercase passes, uppercase/spaced redirects, invalid/absent/malformed returns not_found", async () => {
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
        roads: ["A1", "A2", "A3", "A5", "A7", "A9", "A100", "A995"],
        isDegraded: false,
      },
    });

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
    const absent = await resolveCorridorRoad("a999");
    expect(absent.status).toBe("not_found");

    const absentUpper = await resolveCorridorRoad("A999");
    expect(absentUpper.status).toBe("not_found");
  });

  it("rejects browser runtimes via server-only enforcement", async () => {
    vi.stubGlobal("window", {});
    await expect(getAutobahnRoadCatalog()).rejects.toThrow(/server-only|browser/i);

    vi.resetModules();
    await expect(import("@/lib/autobahn-catalog")).rejects.toThrow(/server-only|browser/i);
  });
});
