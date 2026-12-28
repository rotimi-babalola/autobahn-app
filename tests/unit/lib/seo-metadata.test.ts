import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLocalizedMetadata, buildRootMetadata, ROOT_VIEWPORT } from "@/lib/seo-metadata";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../public");

describe("root SEO metadata builder (src/lib/seo-metadata.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("derives metadataBase and canonical root alternate from default and custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);
    const defaultMeta = buildRootMetadata();

    expect(defaultMeta.metadataBase).toBeInstanceOf(URL);
    expect(defaultMeta.metadataBase?.href).toBe("http://localhost:3000/");
    expect(defaultMeta.alternates).toEqual({ canonical: "/" });
    expect(new URL(String(defaultMeta.alternates?.canonical), defaultMeta.metadataBase!).href).toBe(
      "http://localhost:3000/",
    );

    vi.stubEnv("SITE_URL", "  https://autobahn.example///  ");
    const customMeta = buildRootMetadata();

    expect(customMeta.metadataBase).toBeInstanceOf(URL);
    expect(customMeta.metadataBase?.href).toBe("https://autobahn.example/");
    expect(customMeta.alternates).toEqual({ canonical: "/" });
    expect(new URL(String(customMeta.alternates?.canonical), customMeta.metadataBase!).href).toBe(
      "https://autobahn.example/",
    );
  });

  it("rejects browser runtimes and invalid SITE_URL values via server-only enforcement", async () => {
    vi.stubEnv("SITE_URL", "ftp://autobahn.example");
    expect(() => buildRootMetadata()).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", undefined);
    vi.stubGlobal("window", {});
    expect(() => buildRootMetadata()).toThrow(/server-only|browser/i);

    vi.resetModules();
    await expect(import("@/lib/seo-metadata")).rejects.toThrow(/server-only|browser/i);
  });

  it("emits a structured SEO title with brand template and a keyword-rich description", () => {
    vi.stubEnv("SITE_URL", undefined);
    const meta = buildRootMetadata();

    expect(meta.title).toEqual({
      default: expect.any(String),
      template: "%s | Bahnblick",
    });

    const titleObj = meta.title as { default: string; template: string };
    expect(titleObj.default.length).toBeGreaterThanOrEqual(55);
    expect(titleObj.default.length).toBeLessThanOrEqual(65);
    expect(titleObj.default).toContain("Bahnblick");
    expect(titleObj.default).toMatch(/traffic/i);
    expect(titleObj.default).toMatch(/roadworks/i);
    expect(titleObj.default).toMatch(/weather/i);
    expect(titleObj.default).toMatch(/fuel/i);
    expect(titleObj.default).toMatch(/\bEV\b/);

    expect(typeof meta.description).toBe("string");
    const description = meta.description as string;
    expect(description.length).toBeGreaterThanOrEqual(130);
    expect(description.length).toBeLessThanOrEqual(160);
    expect(description).toMatch(/closures/i);
    expect(description).toMatch(/roadworks/i);
    expect(description).toMatch(/ETA-aligned/i);
    expect(description).toMatch(/DWD/);
    expect(description).toMatch(/NINA/);
    expect(description).toMatch(/Reisewelle/);
    expect(description).toMatch(/holiday/i);
    expect(description).toMatch(/off-exit/i);
    expect(description).toMatch(/fuel/i);
    expect(description).toMatch(/\bEV\b/);
  });

  it("populates Open Graph and Twitter/X large-card tags without manual image overrides", () => {
    vi.stubEnv("SITE_URL", "https://autobahn.example");
    const meta = buildRootMetadata();
    const titleObj = meta.title as { default: string; template: string };

    expect(meta.openGraph).toEqual({
      type: "website",
      siteName: "Bahnblick",
      title: titleObj.default,
      description: meta.description,
      url: "/",
      locale: "en_US",
      alternateLocale: ["de_DE"],
    });
    expect(meta.openGraph).not.toHaveProperty("images");
    expect(new URL(String(meta.openGraph?.url), meta.metadataBase!).href).toBe(
      "https://autobahn.example/",
    );

    expect(meta.twitter).toEqual({
      card: "summary_large_image",
      title: titleObj.default,
      description: meta.description,
    });
    expect(meta.twitter).not.toHaveProperty("images");
  });

  it("preserves existing PWA viewport, Apple web app, and icon metadata", () => {
    vi.stubEnv("SITE_URL", undefined);
    const meta = buildRootMetadata();

    expect(ROOT_VIEWPORT).toEqual({
      width: "device-width",
      initialScale: 1,
      themeColor: "#000000",
    });

    expect(meta.appleWebApp).toEqual({
      capable: true,
      statusBarStyle: "default",
      title: "Bahnblick",
    });

    expect(meta.icons).toEqual({
      icon: [
        { url: "/icon.svg", type: "image/svg+xml" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    });

    expect(existsSync(path.join(PUBLIC_DIR, "icon.svg"))).toBe(true);
    expect(existsSync(path.join(PUBLIC_DIR, "icon-192.png"))).toBe(true);
    expect(existsSync(path.join(PUBLIC_DIR, "apple-touch-icon.png"))).toBe(true);
  });
});

describe("localized SEO metadata builder (buildLocalizedMetadata)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("produces self-referencing canonicals, reciprocal hreflang alternates (x-default -> /en), and localized copy for both en and de under default and custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);
    const enMeta = buildLocalizedMetadata("en");
    const deMeta = buildLocalizedMetadata("de");

    expect(enMeta.metadataBase?.href).toBe("http://localhost:3000/");
    expect(deMeta.metadataBase?.href).toBe("http://localhost:3000/");

    const expectedHomeAlternates = {
      de: "/de",
      en: "/en",
      "x-default": "/en",
    };

    expect(enMeta.alternates).toEqual({
      canonical: "/en",
      languages: expectedHomeAlternates,
    });
    expect(deMeta.alternates).toEqual({
      canonical: "/de",
      languages: expectedHomeAlternates,
    });

    // Resolved absolute canonicals and hreflang URLs under custom SITE_URL
    vi.stubEnv("SITE_URL", "  https://autobahn.example///  ");
    const customDeMeta = buildLocalizedMetadata("de");
    expect(customDeMeta.metadataBase?.href).toBe("https://autobahn.example/");
    expect(
      new URL(String(customDeMeta.alternates?.canonical), customDeMeta.metadataBase!).href,
    ).toBe("https://autobahn.example/de");
    expect(
      new URL(String(customDeMeta.alternates?.languages?.["x-default"]), customDeMeta.metadataBase!)
        .href,
    ).toBe("https://autobahn.example/en");

    // Localized titles and descriptions within SERP budgets
    const enTitle = enMeta.title as { default: string; template: string };
    const deTitle = deMeta.title as { default: string; template: string };
    expect(enTitle.template).toBe("%s | Bahnblick");
    expect(deTitle.template).toBe("%s | Bahnblick");
    expect(enTitle.default).not.toBe(deTitle.default);
    expect(deTitle.default.length).toBeGreaterThanOrEqual(55);
    expect(deTitle.default.length).toBeLessThanOrEqual(65);
    expect(deTitle.default).toContain("Bahnblick");

    const deDescription = deMeta.description as string;
    expect(deDescription.length).toBeGreaterThanOrEqual(130);
    expect(deDescription.length).toBeLessThanOrEqual(160);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/Autobahn/);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/Baustellen/);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/Sperrungen/);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/DWD/);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/NINA/);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/Reisewelle/);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/tanken/i);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/Laden/i);
    expect(`${deTitle.default} ${deDescription}`).toMatch(/\bEV\b/);
  });

  it("supports optional sub-paths with normalized canonicals, reciprocal hreflang, and matching og:url", () => {
    vi.stubEnv("SITE_URL", "https://autobahn.example");

    const deCorridor = buildLocalizedMetadata("de", "/autobahn/a3/");
    const enCorridor = buildLocalizedMetadata("en", "//autobahn//a3/?utm=test#top");

    const expectedSubpathLanguages = {
      de: "/de/autobahn/a3",
      en: "/en/autobahn/a3",
      "x-default": "/en/autobahn/a3",
    };

    expect(deCorridor.alternates).toEqual({
      canonical: "/de/autobahn/a3",
      languages: expectedSubpathLanguages,
    });
    expect(enCorridor.alternates).toEqual({
      canonical: "/en/autobahn/a3",
      languages: expectedSubpathLanguages,
    });
    expect(deCorridor.openGraph?.url).toBe("/de/autobahn/a3");
    expect(enCorridor.openGraph?.url).toBe("/en/autobahn/a3");
  });

  it("sets matching og:locale, og:locale:alternate, Twitter large card, and preserved PWA/icon metadata without manual image overrides", () => {
    vi.stubEnv("SITE_URL", "https://autobahn.example");
    const enMeta = buildLocalizedMetadata("en");
    const deMeta = buildLocalizedMetadata("de");

    const enTitle = enMeta.title as { default: string; template: string };
    const deTitle = deMeta.title as { default: string; template: string };

    expect(enMeta.openGraph).toEqual({
      type: "website",
      siteName: "Bahnblick",
      title: enTitle.default,
      description: enMeta.description,
      url: "/en",
      locale: "en_US",
      alternateLocale: ["de_DE"],
    });
    expect(enMeta.openGraph).not.toHaveProperty("images");

    expect(deMeta.openGraph).toEqual({
      type: "website",
      siteName: "Bahnblick",
      title: deTitle.default,
      description: deMeta.description,
      url: "/de",
      locale: "de_DE",
      alternateLocale: ["en_US"],
    });
    expect(deMeta.openGraph).not.toHaveProperty("images");

    expect(deMeta.twitter).toEqual({
      card: "summary_large_image",
      title: deTitle.default,
      description: deMeta.description,
    });
    expect(deMeta.twitter).not.toHaveProperty("images");

    expect(deMeta.appleWebApp).toEqual({
      capable: true,
      statusBarStyle: "default",
      title: "Bahnblick",
    });
    expect(deMeta.icons).toEqual({
      icon: [
        { url: "/icon.svg", type: "image/svg+xml" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      ],
      apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    });
  });

  it("rejects browser runtimes and invalid SITE_URL values", () => {
    vi.stubEnv("SITE_URL", "javascript:alert(1)");
    expect(() => buildLocalizedMetadata("de")).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", undefined);
    vi.stubGlobal("window", {});
    expect(() => buildLocalizedMetadata("de")).toThrow(/server-only|browser/i);
  });
});
