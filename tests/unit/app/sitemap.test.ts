import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap, { buildSitemapEntries } from "@/app/sitemap";

describe("sitemap metadata route contract (src/app/sitemap.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("emits localized /de and /en entries with reciprocal hreflang alternates using default SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);

    const expectedAlternates = {
      languages: {
        de: "http://localhost:3000/de",
        en: "http://localhost:3000/en",
        "x-default": "http://localhost:3000/en",
      },
    };

    expect(sitemap()).toEqual([
      {
        url: "http://localhost:3000/de",
        changeFrequency: "daily",
        priority: 1,
        alternates: expectedAlternates,
      },
      {
        url: "http://localhost:3000/en",
        changeFrequency: "daily",
        priority: 1,
        alternates: expectedAlternates,
      },
    ]);
  });

  it("derives normalized absolute localized URLs free of double or trailing slashes from custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", "  https://autobahn.example///  ");

    const expectedAlternates = {
      languages: {
        de: "https://autobahn.example/de",
        en: "https://autobahn.example/en",
        "x-default": "https://autobahn.example/en",
      },
    };

    const entries = sitemap();
    expect(entries).toEqual([
      {
        url: "https://autobahn.example/de",
        changeFrequency: "daily",
        priority: 1,
        alternates: expectedAlternates,
      },
      {
        url: "https://autobahn.example/en",
        changeFrequency: "daily",
        priority: 1,
        alternates: expectedAlternates,
      },
    ]);

    for (const entry of entries) {
      expect(entry.url).toMatch(/^https?:\/\//);
      expect(entry.url).not.toMatch(/(?<!:)\/\//);
      expect(entry.url).not.toMatch(/\/$/);
      for (const alternateUrl of Object.values(entry.alternates?.languages ?? {})) {
        expect(alternateUrl).toMatch(/^https?:\/\//);
        expect(alternateUrl).not.toMatch(/(?<!:)\/\//);
        expect(alternateUrl).not.toMatch(/\/$/);
      }
    }
  });

  it("expands extensible nested corridor-style sub-paths into reciprocal /de and /en entries", () => {
    const entries = buildSitemapEntries("  https://autobahn.example///  ", [
      { path: "/", changeFrequency: "daily", priority: 1 },
      { path: "/autobahn/a3/", changeFrequency: "hourly", priority: 0.9 },
      { path: "///corridors/a7///?ref=ignored#top", changeFrequency: "weekly", priority: 0.8 },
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
    const expectedA7Alternates = {
      languages: {
        de: "https://autobahn.example/de/corridors/a7",
        en: "https://autobahn.example/en/corridors/a7",
        "x-default": "https://autobahn.example/en/corridors/a7",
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
        url: "https://autobahn.example/de/corridors/a7",
        changeFrequency: "weekly",
        priority: 0.8,
        alternates: expectedA7Alternates,
      },
      {
        url: "https://autobahn.example/en/corridors/a7",
        changeFrequency: "weekly",
        priority: 0.8,
        alternates: expectedA7Alternates,
      },
    ]);

    expect(buildSitemapEntries("https://autobahn.example", [])).toEqual([]);
  });
});
