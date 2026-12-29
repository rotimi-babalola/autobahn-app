import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCorridorMetadata, buildLocalizedMetadata, ROOT_VIEWPORT } from "@/lib/seo-metadata";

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
