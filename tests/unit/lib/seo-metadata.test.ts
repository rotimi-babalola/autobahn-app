import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildCorridorMetadata,
  buildDirectoryMetadata,
  buildLocalizedMetadata,
  buildRouteMetadata,
  inheritParentSocialImages,
  ROOT_VIEWPORT,
} from "@/lib/seo-metadata";
import { getTripPresetBySlug, listTripPresets } from "@/lib/trip-presets";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../public");

describe("localized SEO metadata builder (src/lib/seo-metadata.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("produces self-referencing canonicals, reciprocal hreflang alternates (x-default -> /en), and localized EN/DE copy under default and custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);
    const enMeta = buildLocalizedMetadata("en");
    const deMeta = buildLocalizedMetadata("de");

    expect(enMeta.metadataBase).toBeInstanceOf(URL);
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

    expect(enTitle.default.length).toBeGreaterThanOrEqual(55);
    expect(enTitle.default.length).toBeLessThanOrEqual(65);
    expect(enTitle.default).toContain("Bahnblick");
    expect(enTitle.default).toMatch(/traffic/i);
    expect(enTitle.default).toMatch(/roadworks/i);
    expect(enTitle.default).toMatch(/weather/i);
    expect(enTitle.default).toMatch(/fuel/i);
    expect(enTitle.default).toMatch(/\bEV\b/);

    const enDescription = enMeta.description as string;
    expect(enDescription.length).toBeGreaterThanOrEqual(130);
    expect(enDescription.length).toBeLessThanOrEqual(160);
    expect(enDescription).toMatch(/closures/i);
    expect(enDescription).toMatch(/roadworks/i);
    expect(enDescription).toMatch(/ETA-aligned/i);
    expect(enDescription).toMatch(/DWD/);
    expect(enDescription).toMatch(/NINA/);
    expect(enDescription).toMatch(/Reisewelle/);
    expect(enDescription).toMatch(/holiday/i);
    expect(enDescription).toMatch(/off-exit/i);
    expect(enDescription).toMatch(/fuel/i);
    expect(enDescription).toMatch(/\bEV\b/);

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

  it("supports per-page localized title and description overrides while returning a plain title string for layout templating and leaving social images unset", () => {
    vi.stubEnv("SITE_URL", "https://autobahn.example");

    const deCorridor = buildLocalizedMetadata("de", "/autobahn/a3/", {
      title: "A3 Aktuell: Sperrungen, Baustellen & Wetter",
      description:
        "Live-Meldungen für die A3: aktuelle Sperrungen, Baustellen, DWD-Wetter, NINA-Warnungen und günstige Tank- & Ladestopps.",
    });

    const enRoute = buildLocalizedMetadata("en", "/route/munich-hamburg", {
      title: "Munich to Hamburg Live Autobahn Conditions",
      description:
        "Live traffic, closures, roadworks, ETA weather, and off-exit fuel or EV stops along the Munich to Hamburg Autobahn route.",
    });

    // Child page metadata returns a plain string title so [locale]/layout.tsx's "%s | Bahnblick" template applies
    expect(deCorridor.title).toBe("A3 Aktuell: Sperrungen, Baustellen & Wetter");
    expect(deCorridor.description).toBe(
      "Live-Meldungen für die A3: aktuelle Sperrungen, Baustellen, DWD-Wetter, NINA-Warnungen und günstige Tank- & Ladestopps.",
    );
    expect(deCorridor.alternates).toEqual({
      canonical: "/de/autobahn/a3",
      languages: {
        de: "/de/autobahn/a3",
        en: "/en/autobahn/a3",
        "x-default": "/en/autobahn/a3",
      },
    });
    expect(deCorridor.openGraph).toEqual({
      type: "website",
      siteName: "Bahnblick",
      title: "A3 Aktuell: Sperrungen, Baustellen & Wetter | Bahnblick",
      description: deCorridor.description,
      url: "/de/autobahn/a3",
      locale: "de_DE",
      alternateLocale: ["en_US"],
    });
    expect(deCorridor.openGraph).not.toHaveProperty("images");
    expect(deCorridor.twitter).toEqual({
      card: "summary_large_image",
      title: "A3 Aktuell: Sperrungen, Baustellen & Wetter | Bahnblick",
      description: deCorridor.description,
    });
    expect(deCorridor.twitter).not.toHaveProperty("images");
    expect(deCorridor.appleWebApp).toEqual({
      capable: true,
      statusBarStyle: "default",
      title: "Bahnblick",
    });
    expect(deCorridor.icons).toBeDefined();

    // English route override
    expect(enRoute.title).toBe("Munich to Hamburg Live Autobahn Conditions");
    expect(enRoute.openGraph?.title).toBe("Munich to Hamburg Live Autobahn Conditions | Bahnblick");
    expect(enRoute.twitter?.title).toBe("Munich to Hamburg Live Autobahn Conditions | Bahnblick");
    expect(enRoute.openGraph?.url).toBe("/en/route/munich-hamburg");
    expect(enRoute.openGraph?.locale).toBe("en_US");
    expect(enRoute.openGraph?.alternateLocale).toEqual(["de_DE"]);
    expect(enRoute.alternates).toEqual({
      canonical: "/en/route/munich-hamburg",
      languages: {
        de: "/de/route/munich-hamburg",
        en: "/en/route/munich-hamburg",
        "x-default": "/en/route/munich-hamburg",
      },
    });
    expect(enRoute.openGraph).not.toHaveProperty("images");
    expect(enRoute.twitter).not.toHaveProperty("images");

    // Partial and blank overrides fall back cleanly to localized defaults
    const titleOnly = buildLocalizedMetadata("en", "/autobahn", {
      title: "  German Autobahnen Directory  ",
    });
    expect(titleOnly.title).toBe("German Autobahnen Directory");
    expect(titleOnly.openGraph?.title).toBe("German Autobahnen Directory | Bahnblick");
    expect(titleOnly.description).toBe(buildLocalizedMetadata("en").description);

    const blankOverrides = buildLocalizedMetadata("de", "/autobahn", {
      title: "   ",
      description: "  ",
    });
    const defaultDe = buildLocalizedMetadata("de");
    expect(blankOverrides.title).toEqual(defaultDe.title);
    expect(blankOverrides.description).toBe(defaultDe.description);
    expect(blankOverrides.openGraph?.title).toBe(defaultDe.openGraph?.title);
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

    expect(ROOT_VIEWPORT).toEqual({
      width: "device-width",
      initialScale: 1,
      themeColor: "#000000",
    });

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

    expect(existsSync(path.join(PUBLIC_DIR, "icon.svg"))).toBe(true);
    expect(existsSync(path.join(PUBLIC_DIR, "icon-192.png"))).toBe(true);
    expect(existsSync(path.join(PUBLIC_DIR, "apple-touch-icon.png"))).toBe(true);
  });

  it("builds localized per-corridor metadata with normalized road ID, SERP budgets, canonical URL, and reciprocal hreflang alternates", () => {
    vi.stubEnv("SITE_URL", "https://bahnblick.de");

    const deA3 = buildCorridorMetadata("de", " a 3 ");
    const enA3 = buildCorridorMetadata("en", "a3");
    const enA100 = buildCorridorMetadata("en", "A100");
    const deA100 = buildCorridorMetadata("de", "A100");

    expect(typeof deA3.title).toBe("string");
    expect(typeof enA3.title).toBe("string");
    expect(deA3.title).not.toBe(enA3.title);
    expect(deA3.description).not.toBe(enA3.description);

    // Final rendered titles (plain title + " | Bahnblick") stay within SERP budget
    const renderedDeA3Title = `${String(deA3.title)} | Bahnblick`;
    const renderedEnA3Title = `${String(enA3.title)} | Bahnblick`;
    const renderedDeA100Title = `${String(deA100.title)} | Bahnblick`;
    const renderedEnA100Title = `${String(enA100.title)} | Bahnblick`;

    for (const rendered of [
      renderedDeA3Title,
      renderedEnA3Title,
      renderedDeA100Title,
      renderedEnA100Title,
    ]) {
      expect(rendered.length).toBeGreaterThanOrEqual(50);
      expect(rendered.length).toBeLessThanOrEqual(65);
    }

    expect(deA3.title).toContain("A3");
    expect(enA3.title).toContain("A3");
    expect(enA100.title).toContain("A100");
    expect(deA100.title).toContain("A100");

    const enDesc = enA3.description as string;
    const deDesc = deA3.description as string;
    expect(enDesc.length).toBeGreaterThanOrEqual(130);
    expect(enDesc.length).toBeLessThanOrEqual(160);
    expect(deDesc.length).toBeGreaterThanOrEqual(130);
    expect(deDesc.length).toBeLessThanOrEqual(160);

    expect(`${String(enA3.title)} ${enDesc}`).toMatch(/A3/);
    expect(`${String(enA3.title)} ${enDesc}`).toMatch(/closures/i);
    expect(`${String(enA3.title)} ${enDesc}`).toMatch(/roadworks/i);
    expect(`${String(enA3.title)} ${enDesc}`).toMatch(/weather/i);
    expect(`${String(enA3.title)} ${enDesc}`).toMatch(/fuel/i);
    expect(`${String(enA3.title)} ${enDesc}`).toMatch(/\bEV\b/);

    expect(`${String(deA3.title)} ${deDesc}`).toMatch(/A3/);
    expect(`${String(deA3.title)} ${deDesc}`).toMatch(/Sperrungen/);
    expect(`${String(deA3.title)} ${deDesc}`).toMatch(/Baustellen/);
    expect(`${String(deA3.title)} ${deDesc}`).toMatch(/Wetter/);
    expect(`${String(deA3.title)} ${deDesc}`).toMatch(/Tank/i);
    expect(`${String(deA3.title)} ${deDesc}`).toMatch(/\bEV\b/);

    expect(deA3.alternates).toEqual({
      canonical: "/de/autobahn/a3",
      languages: {
        de: "/de/autobahn/a3",
        en: "/en/autobahn/a3",
        "x-default": "/en/autobahn/a3",
      },
    });
    expect(enA3.alternates).toEqual({
      canonical: "/en/autobahn/a3",
      languages: {
        de: "/de/autobahn/a3",
        en: "/en/autobahn/a3",
        "x-default": "/en/autobahn/a3",
      },
    });

    expect(deA3.openGraph?.url).toBe("/de/autobahn/a3");
    expect(deA3.openGraph?.title).toBe(renderedDeA3Title);
    expect(deA3.openGraph?.locale).toBe("de_DE");
    expect(deA3.openGraph?.alternateLocale).toEqual(["en_US"]);
    expect(deA3.openGraph).not.toHaveProperty("images");
    expect(deA3.twitter?.title).toBe(renderedDeA3Title);
    expect(deA3.twitter).not.toHaveProperty("images");

    expect(enA3.openGraph?.url).toBe("/en/autobahn/a3");
    expect(enA3.openGraph?.title).toBe(renderedEnA3Title);
    expect(enA3.openGraph?.locale).toBe("en_US");
    expect(enA3.openGraph?.alternateLocale).toEqual(["de_DE"]);
    expect(enA3.openGraph).not.toHaveProperty("images");
    expect(enA3.twitter?.title).toBe(renderedEnA3Title);
    expect(enA3.twitter).not.toHaveProperty("images");

    expect(() => buildCorridorMetadata("en", "invalid")).toThrow(/Invalid Autobahn/i);
  });

  it("builds localized Autobahn directory metadata within SERP budgets with self-referencing canonical, reciprocal hreflang, and no manual image overrides", () => {
    vi.stubEnv("SITE_URL", "https://bahnblick.de");

    const deDirectory = buildDirectoryMetadata("de");
    const enDirectory = buildDirectoryMetadata("en");

    expect(typeof deDirectory.title).toBe("string");
    expect(typeof enDirectory.title).toBe("string");
    expect(deDirectory.title).not.toBe(enDirectory.title);
    expect(deDirectory.description).not.toBe(enDirectory.description);

    const renderedDeTitle = `${String(deDirectory.title)} | Bahnblick`;
    const renderedEnTitle = `${String(enDirectory.title)} | Bahnblick`;
    expect(renderedDeTitle.length).toBeGreaterThanOrEqual(50);
    expect(renderedDeTitle.length).toBeLessThanOrEqual(65);
    expect(renderedEnTitle.length).toBeGreaterThanOrEqual(50);
    expect(renderedEnTitle.length).toBeLessThanOrEqual(65);

    const deDesc = deDirectory.description as string;
    const enDesc = enDirectory.description as string;
    expect(deDesc.length).toBeGreaterThanOrEqual(130);
    expect(deDesc.length).toBeLessThanOrEqual(160);
    expect(enDesc.length).toBeGreaterThanOrEqual(130);
    expect(enDesc.length).toBeLessThanOrEqual(160);

    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/Autobahnen/);
    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/routes/i);
    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/closures/i);
    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/roadworks/i);
    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/weather/i);
    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/fuel/i);
    expect(`${renderedEnTitle} ${enDesc}`).toMatch(/\bEV\b/);

    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/Autobahnen/);
    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/Routen/);
    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/Sperrungen/);
    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/Baustellen/);
    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/Wetter/);
    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/Tank/i);
    expect(`${renderedDeTitle} ${deDesc}`).toMatch(/\bEV\b/);

    expect(deDirectory.alternates).toEqual({
      canonical: "/de/autobahn",
      languages: {
        de: "/de/autobahn",
        en: "/en/autobahn",
        "x-default": "/en/autobahn",
      },
    });
    expect(enDirectory.alternates).toEqual({
      canonical: "/en/autobahn",
      languages: {
        de: "/de/autobahn",
        en: "/en/autobahn",
        "x-default": "/en/autobahn",
      },
    });

    expect(deDirectory.openGraph?.url).toBe("/de/autobahn");
    expect(deDirectory.openGraph?.title).toBe(renderedDeTitle);
    expect(deDirectory.openGraph?.locale).toBe("de_DE");
    expect(deDirectory.openGraph?.alternateLocale).toEqual(["en_US"]);
    expect(deDirectory.openGraph).not.toHaveProperty("images");
    expect(deDirectory.twitter?.title).toBe(renderedDeTitle);
    expect(deDirectory.twitter).not.toHaveProperty("images");

    expect(enDirectory.openGraph?.url).toBe("/en/autobahn");
    expect(enDirectory.openGraph?.title).toBe(renderedEnTitle);
    expect(enDirectory.openGraph?.locale).toBe("en_US");
    expect(enDirectory.openGraph?.alternateLocale).toEqual(["de_DE"]);
    expect(enDirectory.openGraph).not.toHaveProperty("images");
    expect(enDirectory.twitter?.title).toBe(renderedEnTitle);
    expect(enDirectory.twitter).not.toHaveProperty("images");
  });

  it("builds localized popular route metadata for every curated preset within SERP budgets, with localized city names, canonical URL, and reciprocal hreflang alternates", () => {
    vi.stubEnv("SITE_URL", "https://bahnblick.de");

    const munichHamburg = getTripPresetBySlug("munich-hamburg")!;
    const deRoute = buildRouteMetadata("de", munichHamburg);
    const enRoute = buildRouteMetadata("en", munichHamburg);

    expect(typeof deRoute.title).toBe("string");
    expect(typeof enRoute.title).toBe("string");
    expect(deRoute.title).toContain("München");
    expect(deRoute.title).toContain("Hamburg");
    expect(enRoute.title).toContain("Munich");
    expect(enRoute.title).toContain("Hamburg");
    expect(deRoute.title).not.toBe(enRoute.title);
    expect(deRoute.description).not.toBe(enRoute.description);

    expect(deRoute.alternates).toEqual({
      canonical: "/de/route/munich-hamburg",
      languages: {
        de: "/de/route/munich-hamburg",
        en: "/en/route/munich-hamburg",
        "x-default": "/en/route/munich-hamburg",
      },
    });
    expect(enRoute.alternates).toEqual({
      canonical: "/en/route/munich-hamburg",
      languages: {
        de: "/de/route/munich-hamburg",
        en: "/en/route/munich-hamburg",
        "x-default": "/en/route/munich-hamburg",
      },
    });

    expect(deRoute.openGraph?.url).toBe("/de/route/munich-hamburg");
    expect(deRoute.openGraph?.title).toBe(`${String(deRoute.title)} | Bahnblick`);
    expect(deRoute.openGraph?.locale).toBe("de_DE");
    expect(deRoute.openGraph?.alternateLocale).toEqual(["en_US"]);
    expect(deRoute.openGraph).not.toHaveProperty("images");
    expect(deRoute.twitter?.title).toBe(`${String(deRoute.title)} | Bahnblick`);
    expect(deRoute.twitter).not.toHaveProperty("images");

    expect(enRoute.openGraph?.url).toBe("/en/route/munich-hamburg");
    expect(enRoute.openGraph?.title).toBe(`${String(enRoute.title)} | Bahnblick`);
    expect(enRoute.openGraph?.locale).toBe("en_US");
    expect(enRoute.openGraph?.alternateLocale).toEqual(["de_DE"]);
    expect(enRoute.openGraph).not.toHaveProperty("images");
    expect(enRoute.twitter?.title).toBe(`${String(enRoute.title)} | Bahnblick`);
    expect(enRoute.twitter).not.toHaveProperty("images");

    const seenEnTitles = new Set<string>();
    const seenDeTitles = new Set<string>();
    const seenEnDescriptions = new Set<string>();
    const seenDeDescriptions = new Set<string>();

    for (const preset of listTripPresets()) {
      const enMeta = buildRouteMetadata("en", preset);
      const deMeta = buildRouteMetadata("de", preset);

      const renderedEnTitle = `${String(enMeta.title)} | Bahnblick`;
      const renderedDeTitle = `${String(deMeta.title)} | Bahnblick`;
      const enDesc = enMeta.description as string;
      const deDesc = deMeta.description as string;

      expect(renderedEnTitle.length, `EN title length for ${preset.slug}`).toBeGreaterThanOrEqual(
        50,
      );
      expect(renderedEnTitle.length, `EN title length for ${preset.slug}`).toBeLessThanOrEqual(65);
      expect(renderedDeTitle.length, `DE title length for ${preset.slug}`).toBeGreaterThanOrEqual(
        50,
      );
      expect(renderedDeTitle.length, `DE title length for ${preset.slug}`).toBeLessThanOrEqual(65);

      expect(enDesc.length, `EN description length for ${preset.slug}`).toBeGreaterThanOrEqual(130);
      expect(enDesc.length, `EN description length for ${preset.slug}`).toBeLessThanOrEqual(160);
      expect(deDesc.length, `DE description length for ${preset.slug}`).toBeGreaterThanOrEqual(130);
      expect(deDesc.length, `DE description length for ${preset.slug}`).toBeLessThanOrEqual(160);

      expect(`${String(enMeta.title)} ${enDesc}`).toMatch(/Autobahn/);
      expect(`${String(enMeta.title)} ${enDesc}`).toMatch(/closures/i);
      expect(`${String(enMeta.title)} ${enDesc}`).toMatch(/roadworks/i);
      expect(`${String(enMeta.title)} ${enDesc}`).toMatch(/weather/i);
      expect(`${String(enMeta.title)} ${enDesc}`).toMatch(/fuel/i);
      expect(`${String(enMeta.title)} ${enDesc}`).toMatch(/\bEV\b/);

      expect(`${String(deMeta.title)} ${deDesc}`).toMatch(/Autobahn/);
      expect(`${String(deMeta.title)} ${deDesc}`).toMatch(/Sperrungen/);
      expect(`${String(deMeta.title)} ${deDesc}`).toMatch(/Baustellen/);
      expect(`${String(deMeta.title)} ${deDesc}`).toMatch(/Wetter/);
      expect(`${String(deMeta.title)} ${deDesc}`).toMatch(/Tank/i);
      expect(`${String(deMeta.title)} ${deDesc}`).toMatch(/\bEV\b/);

      expect(seenEnTitles.has(renderedEnTitle)).toBe(false);
      expect(seenDeTitles.has(renderedDeTitle)).toBe(false);
      expect(seenEnDescriptions.has(enDesc)).toBe(false);
      expect(seenDeDescriptions.has(deDesc)).toBe(false);
      seenEnTitles.add(renderedEnTitle);
      seenDeTitles.add(renderedDeTitle);
      seenEnDescriptions.add(enDesc);
      seenDeDescriptions.add(deDesc);
    }
  });

  it("preserves parent Open Graph and Twitter social images when inheriting root /opengraph-image on child pages without overwriting explicit child images", async () => {
    vi.stubEnv("SITE_URL", "https://bahnblick.de");
    const baseDirectoryMeta = buildDirectoryMetadata("en");

    // With resolved parent social images, preserves both openGraph.images and twitter.images
    const parentImages = [
      {
        url: new URL("https://bahnblick.de/opengraph-image"),
        width: 1200,
        height: 630,
        alt: "Bahnblick — Live German Autobahn conditions",
        type: "image/png",
      },
    ];
    const mockParent = Promise.resolve({
      openGraph: { images: parentImages },
      twitter: { images: parentImages },
    });

    const merged = await inheritParentSocialImages(baseDirectoryMeta, mockParent);
    expect(merged.openGraph?.images).toEqual(parentImages);
    expect(merged.twitter?.images).toEqual(parentImages);
    expect(merged.title).toBe(baseDirectoryMeta.title);
    expect(merged.openGraph?.url).toBe("/en/autobahn");

    // Empty or null parent images leave metadata unchanged
    const emptyParent = Promise.resolve({
      openGraph: { images: [] },
      twitter: { images: [] },
    });
    const unmerged = await inheritParentSocialImages(baseDirectoryMeta, emptyParent);
    expect(unmerged.openGraph).not.toHaveProperty("images");
    expect(unmerged.twitter).not.toHaveProperty("images");

    const nullParent = Promise.resolve({ openGraph: null, twitter: null });
    const unmergedNull = await inheritParentSocialImages(baseDirectoryMeta, nullParent);
    expect(unmergedNull.openGraph).not.toHaveProperty("images");
    expect(unmergedNull.twitter).not.toHaveProperty("images");

    // Explicit child images are preserved rather than overwritten by parent images
    const childImage = [{ url: "https://bahnblick.de/custom-og.png", width: 1200, height: 630 }];
    const withChildImages = {
      ...baseDirectoryMeta,
      openGraph: { ...baseDirectoryMeta.openGraph, images: childImage },
      twitter: { ...baseDirectoryMeta.twitter, images: childImage },
    };
    const preserved = await inheritParentSocialImages(withChildImages, mockParent);
    expect(preserved.openGraph?.images).toEqual(childImage);
    expect(preserved.twitter?.images).toEqual(childImage);
  });

  it("rejects browser runtimes and invalid SITE_URL values via server-only enforcement", async () => {
    vi.stubEnv("SITE_URL", "javascript:alert(1)");
    expect(() => buildLocalizedMetadata("de")).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", undefined);
    vi.stubGlobal("window", {});
    expect(() => buildLocalizedMetadata("de")).toThrow(/server-only|browser/i);

    vi.resetModules();
    await expect(import("@/lib/seo-metadata")).rejects.toThrow(/server-only|browser/i);
  });
});
