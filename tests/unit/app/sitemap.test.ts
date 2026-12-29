import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sitemap, { buildSitemapEntries, revalidate } from "@/app/sitemap";
import { MAJOR_AUTOBAHN_IDS, toAutobahnSlug } from "@/lib/domain";
import { clearHttpCache } from "@/lib/http";
import { STATIC_AUTOBAHN_ROADS } from "@/lib/static-autobahn-roads";
import { listTripPresets } from "@/lib/trip-presets";
import { jsonResponse } from "../helpers/http";

const MAJOR_AUTOBAHN_SET = new Set<string>(MAJOR_AUTOBAHN_IDS);

function assertCleanAbsoluteUrl(url: string): void {
  expect(url).toMatch(/^https?:\/\//);
  expect(url).not.toMatch(/(?<!:)\/\//);
  expect(url).not.toMatch(/\/$/);
}

describe("async sitemap metadata route contract (src/app/sitemap.ts)", () => {
  beforeEach(() => {
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("exports hourly ISR revalidation", () => {
    expect(revalidate).toBe(3600);
  });

  it("emits deduplicated localized /de and /en entries for home, directory, live+static corridors, and all curated routes with priority tiers and reciprocal hreflang alternates", async () => {
    vi.stubEnv("SITE_URL", "  https://bahnblick.de///  ");
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(
        jsonResponse({
          roads: ["A101", "A3", "a 3", "A1", "B10", "invalid", "A100", "A995"],
        }),
      ),
    );

    const presets = listTripPresets();
    const entries = await sitemap();
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));

    // 1 home + 1 directory + (119 static + 1 extra live A101) corridors + all curated presets, each in /de and /en
    const expectedUniquePaths = 1 + 1 + (STATIC_AUTOBAHN_ROADS.length + 1) + presets.length;
    expect(entries).toHaveLength(expectedUniquePaths * 2);
    expect(byUrl.size).toBe(entries.length);

    // Every emitted URL and alternate URL is normalized, absolute, and reciprocal
    for (const entry of entries) {
      assertCleanAbsoluteUrl(entry.url);
      const parsed = new URL(entry.url);
      const subPath = parsed.pathname.replace(/^\/(de|en)/, "");
      const expectedDe = `https://bahnblick.de/de${subPath}`;
      const expectedEn = `https://bahnblick.de/en${subPath}`;

      expect(entry.alternates).toEqual({
        languages: {
          de: expectedDe,
          en: expectedEn,
          "x-default": expectedEn,
        },
      });
      for (const alternateUrl of Object.values(entry.alternates?.languages ?? {})) {
        expect(typeof alternateUrl).toBe("string");
        assertCleanAbsoluteUrl(alternateUrl ?? "");
      }
    }

    // Home tier: priority 1.0, daily
    expect(byUrl.get("https://bahnblick.de/de")).toMatchObject({
      priority: 1,
      changeFrequency: "daily",
    });
    expect(byUrl.get("https://bahnblick.de/en")).toMatchObject({
      priority: 1,
      changeFrequency: "daily",
    });

    // Directory tier: priority 0.9, daily
    expect(byUrl.get("https://bahnblick.de/de/autobahn")).toMatchObject({
      priority: 0.9,
      changeFrequency: "daily",
    });
    expect(byUrl.get("https://bahnblick.de/en/autobahn")).toMatchObject({
      priority: 0.9,
      changeFrequency: "daily",
    });

    // Major motorways (A1, A2, A3, A5, A7, A9): priority 0.9, hourly
    for (const majorRoadId of MAJOR_AUTOBAHN_IDS) {
      const slug = toAutobahnSlug(majorRoadId);
      expect(byUrl.get(`https://bahnblick.de/de/autobahn/${slug}`)).toMatchObject({
        priority: 0.9,
        changeFrequency: "hourly",
      });
      expect(byUrl.get(`https://bahnblick.de/en/autobahn/${slug}`)).toMatchObject({
        priority: 0.9,
        changeFrequency: "hourly",
      });
    }

    // Remaining motorways (including live-only A101): priority 0.7, hourly
    for (const roadId of [...STATIC_AUTOBAHN_ROADS, "A101"]) {
      if (MAJOR_AUTOBAHN_SET.has(roadId)) {
        continue;
      }
      const slug = toAutobahnSlug(roadId);
      expect(byUrl.get(`https://bahnblick.de/de/autobahn/${slug}`)).toMatchObject({
        priority: 0.7,
        changeFrequency: "hourly",
      });
      expect(byUrl.get(`https://bahnblick.de/en/autobahn/${slug}`)).toMatchObject({
        priority: 0.7,
        changeFrequency: "hourly",
      });
    }

    // Non-Autobahn noise is excluded
    expect(byUrl.has("https://bahnblick.de/de/autobahn/b10")).toBe(false);
    expect(byUrl.has("https://bahnblick.de/en/autobahn/invalid")).toBe(false);

    // Every curated popular German city-pair route: priority 0.8, hourly
    expect(presets.length).toBeGreaterThanOrEqual(24);
    expect(presets.length).toBeLessThanOrEqual(30);
    for (const preset of presets) {
      expect(byUrl.get(`https://bahnblick.de/de/route/${preset.slug}`)).toMatchObject({
        priority: 0.8,
        changeFrequency: "hourly",
      });
      expect(byUrl.get(`https://bahnblick.de/en/route/${preset.slug}`)).toMatchObject({
        priority: 0.8,
        changeFrequency: "hourly",
      });
    }
  });

  it("falls back seamlessly to the bundled 119-road static catalog with default SITE_URL when upstream Autobahn road list fails", async () => {
    vi.stubEnv("SITE_URL", undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("Upstream down", { status: 503 })),
    );

    const presets = listTripPresets();
    const entries = await sitemap();
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));

    const expectedUniquePaths = 1 + 1 + STATIC_AUTOBAHN_ROADS.length + presets.length;
    expect(entries).toHaveLength(expectedUniquePaths * 2);
    expect(byUrl.size).toBe(entries.length);

    expect(byUrl.get("http://localhost:3000/de")).toMatchObject({
      priority: 1,
      changeFrequency: "daily",
    });
    expect(byUrl.get("http://localhost:3000/en/autobahn")).toMatchObject({
      priority: 0.9,
      changeFrequency: "daily",
    });
    expect(byUrl.get("http://localhost:3000/de/autobahn/a3")).toMatchObject({
      priority: 0.9,
      changeFrequency: "hourly",
    });
    expect(byUrl.get("http://localhost:3000/en/autobahn/a995")).toMatchObject({
      priority: 0.7,
      changeFrequency: "hourly",
    });
    expect(byUrl.get("http://localhost:3000/en/route/munich-hamburg")).toMatchObject({
      priority: 0.8,
      changeFrequency: "hourly",
    });
  });

  it("normalizes and deduplicates nested route paths into reciprocal /de and /en entries", () => {
    const entries = buildSitemapEntries("  https://autobahn.example///  ", [
      { path: "/", changeFrequency: "daily", priority: 1 },
      { path: "/autobahn/a3/", changeFrequency: "hourly", priority: 0.9 },
      { path: "///autobahn//a3///?ref=ignored#top", changeFrequency: "hourly", priority: 0.7 },
      { path: "/route/munich-hamburg/", changeFrequency: "hourly", priority: 0.8 },
    ]);

    const expectedHomeAlternates = {
      languages: {
        de: "https://autobahn.example/de",
        en: "https://autobahn.example/en",
        "x-default": "https://autobahn.example/en",
      },
    };
    const expectedA3Alternates = {
      languages: {
        de: "https://autobahn.example/de/autobahn/a3",
        en: "https://autobahn.example/en/autobahn/a3",
        "x-default": "https://autobahn.example/en/autobahn/a3",
      },
    };
    const expectedRouteAlternates = {
      languages: {
        de: "https://autobahn.example/de/route/munich-hamburg",
        en: "https://autobahn.example/en/route/munich-hamburg",
        "x-default": "https://autobahn.example/en/route/munich-hamburg",
      },
    };

    expect(entries).toEqual([
      {
        url: "https://autobahn.example/de",
        changeFrequency: "daily",
        priority: 1,
        alternates: expectedHomeAlternates,
      },
      {
        url: "https://autobahn.example/en",
        changeFrequency: "daily",
        priority: 1,
        alternates: expectedHomeAlternates,
      },
      {
        url: "https://autobahn.example/de/autobahn/a3",
        changeFrequency: "hourly",
        priority: 0.9,
        alternates: expectedA3Alternates,
      },
      {
        url: "https://autobahn.example/en/autobahn/a3",
        changeFrequency: "hourly",
        priority: 0.9,
        alternates: expectedA3Alternates,
      },
      {
        url: "https://autobahn.example/de/route/munich-hamburg",
        changeFrequency: "hourly",
        priority: 0.8,
        alternates: expectedRouteAlternates,
      },
      {
        url: "https://autobahn.example/en/route/munich-hamburg",
        changeFrequency: "hourly",
        priority: 0.8,
        alternates: expectedRouteAlternates,
      },
    ]);

    expect(buildSitemapEntries("https://autobahn.example", [])).toEqual([]);
  });
});
