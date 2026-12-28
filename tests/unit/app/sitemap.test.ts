import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap, { buildSitemapEntries } from "@/app/sitemap";

describe("sitemap metadata route contract (src/app/sitemap.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the canonical root sitemap entry using the default SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);

    expect(sitemap()).toEqual([
      {
        url: "http://localhost:3000",
        changeFrequency: "daily",
        priority: 1,
      },
    ]);
  });

  it("derives absolute entry URLs free of double slashes from a custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", "  https://autobahn.example///  ");

    const entries = sitemap();
    expect(entries).toEqual([
      {
        url: "https://autobahn.example",
        changeFrequency: "daily",
        priority: 1,
      },
    ]);

    for (const entry of entries) {
      expect(entry.url).toMatch(/^https?:\/\//);
      expect(entry.url).not.toMatch(/(?<!:)\/\//);
    }
  });

  it("normalizes leading and trailing slashes for root and non-root route entries", () => {
    const entries = buildSitemapEntries("https://autobahn.example///", [
      { path: "/", changeFrequency: "daily", priority: 1 },
      { path: "/de/", changeFrequency: "daily", priority: 0.9 },
      { path: "///corridors/a7///", changeFrequency: "weekly", priority: 0.8 },
    ]);

    expect(entries).toEqual([
      {
        url: "https://autobahn.example",
        changeFrequency: "daily",
        priority: 1,
      },
      {
        url: "https://autobahn.example/de",
        changeFrequency: "daily",
        priority: 0.9,
      },
      {
        url: "https://autobahn.example/corridors/a7",
        changeFrequency: "weekly",
        priority: 0.8,
      },
    ]);
  });
});
