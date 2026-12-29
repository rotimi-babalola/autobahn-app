import { describe, expect, it } from "vitest";
import { LOCALE_COOKIE_NAME as I18N_LOCALE_COOKIE_NAME } from "@/i18n";
import {
  buildLocalizedPath,
  extractLocaleFromPathname,
  isLocaleBypassPath,
  LOCALE_COOKIE_NAME,
  negotiateLocale,
  parseAcceptLanguage,
  stripLocaleFromPathname,
  switchLocaleInPath,
} from "@/lib/locale-routing";

describe("locale negotiation helpers (src/lib/locale-routing.ts)", () => {
  it("re-exports the canonical NEXT_LOCALE cookie constant matching src/i18n", () => {
    expect(LOCALE_COOKIE_NAME).toBe("NEXT_LOCALE");
    expect(LOCALE_COOKIE_NAME).toBe(I18N_LOCALE_COOKIE_NAME);
  });

  describe("parseAcceptLanguage", () => {
    it("maps primary and regional German/English tags case-insensitively", () => {
      expect(parseAcceptLanguage("de")).toBe("de");
      expect(parseAcceptLanguage("DE")).toBe("de");
      expect(parseAcceptLanguage("de-DE")).toBe("de");
      expect(parseAcceptLanguage("de-AT")).toBe("de");
      expect(parseAcceptLanguage("de-CH")).toBe("de");
      expect(parseAcceptLanguage("DE-latn-de")).toBe("de");

      expect(parseAcceptLanguage("en")).toBe("en");
      expect(parseAcceptLanguage("EN-us")).toBe("en");
      expect(parseAcceptLanguage("en-GB")).toBe("en");
    });

    it("honors quality weights with default 1.0, excludes q=0 entries, and preserves tie order", () => {
      expect(parseAcceptLanguage("fr-FR,fr;q=0.9,de-DE;q=0.8,en;q=0.7")).toBe("de");
      expect(parseAcceptLanguage("en-GB;q=0.5,de-CH;q=0.9")).toBe("de");
      expect(parseAcceptLanguage("en;q=0.9,de")).toBe("de");
      expect(parseAcceptLanguage("de;q=0.9,en")).toBe("en");

      // Tie-order preservation
      expect(parseAcceptLanguage("de-AT;q=0.8,en-US;q=0.8")).toBe("de");
      expect(parseAcceptLanguage("en-US;q=0.8,de-AT;q=0.8")).toBe("en");
      expect(parseAcceptLanguage("fr-FR;q=1.0,de;q=0.5,en;q=0.5")).toBe("de");

      // Exclude q=0 entries (including 0.0 / 0.000)
      expect(parseAcceptLanguage("de;q=0,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("en;q=0,de;q=0.1")).toBe("de");
      expect(parseAcceptLanguage("de-DE;q=0.000,fr;q=0.9")).toBe("en");
      expect(parseAcceptLanguage("de-DE;q=0.0,de-AT;q=0.7")).toBe("de");

      // Whitespace and uppercase Q parameter
      expect(parseAcceptLanguage("  fr ; q = 0.9 , de-DE ; Q = 0.8 , en ; q = 0.4 ")).toBe("de");
    });

    it("safely ignores malformed tokens and falls back to en (DEFAULT_LOCALE)", () => {
      expect(parseAcceptLanguage(undefined)).toBe("en");
      expect(parseAcceptLanguage(null)).toBe("en");
      expect(parseAcceptLanguage("")).toBe("en");
      expect(parseAcceptLanguage("   ")).toBe("en");
      expect(parseAcceptLanguage("*")).toBe("en");
      expect(parseAcceptLanguage("fr-FR,es-ES;q=0.9,it;q=0.8")).toBe("en");

      // Malformed q-values, unknown parameters, or tags must not override valid entries
      expect(parseAcceptLanguage("de;q=invalid,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("de;bogus,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("de;,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("de;q=1.5,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("de;q=-0.5,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("de;q=,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage("de;q=0.8;q=0.9,en;q=0.5")).toBe("en");
      expect(parseAcceptLanguage(";;;,123-invalid,de-AT;q=0.6")).toBe("de");
      expect(parseAcceptLanguage("de_DE;q=0.9,en;q=0.4")).toBe("en");
    });
  });

  describe("negotiateLocale", () => {
    it("prefers a valid preference cookie over Accept-Language", () => {
      expect(negotiateLocale({ cookieLocale: "de", acceptLanguage: "en-US,en;q=0.9" })).toBe("de");
      expect(negotiateLocale({ cookieLocale: "en", acceptLanguage: "de-DE,de;q=0.9" })).toBe("en");
    });

    it("falls through to Accept-Language when cookie is absent or invalid, then defaults to en", () => {
      expect(negotiateLocale({ cookieLocale: undefined, acceptLanguage: "de-CH,de;q=0.9" })).toBe(
        "de",
      );
      expect(negotiateLocale({ cookieLocale: null, acceptLanguage: "de-AT" })).toBe("de");
      expect(negotiateLocale({ cookieLocale: "fr", acceptLanguage: "de-DE" })).toBe("de");
      expect(negotiateLocale({ cookieLocale: "DE", acceptLanguage: "de-DE" })).toBe("de");
      expect(negotiateLocale({ cookieLocale: "", acceptLanguage: "fr-FR" })).toBe("en");
      expect(negotiateLocale({})).toBe("en");
    });
  });

  describe("extractLocaleFromPathname", () => {
    it("extracts leading supported locale segments without matching partial segment prefixes", () => {
      expect(extractLocaleFromPathname("/de")).toBe("de");
      expect(extractLocaleFromPathname("/de/")).toBe("de");
      expect(extractLocaleFromPathname("/de/autobahn/a3")).toBe("de");
      expect(extractLocaleFromPathname("/en?utm_source=test#top")).toBe("en");
      expect(extractLocaleFromPathname("///en///autobahn/a7")).toBe("en");

      expect(extractLocaleFromPathname("/")).toBeNull();
      expect(extractLocaleFromPathname("/deutsch")).toBeNull();
      expect(extractLocaleFromPathname("/english/a3")).toBeNull();
      expect(extractLocaleFromPathname("/fr")).toBeNull();
      expect(extractLocaleFromPathname("/DE")).toBeNull();
      expect(extractLocaleFromPathname("/api/roads")).toBeNull();
    });
  });

  describe("stripLocaleFromPathname", () => {
    it("removes only a leading supported locale segment, strips query/hash, and normalizes slashes", () => {
      expect(stripLocaleFromPathname("/de")).toBe("/");
      expect(stripLocaleFromPathname("/de/")).toBe("/");
      expect(stripLocaleFromPathname("/en")).toBe("/");
      expect(stripLocaleFromPathname("/de/autobahn/a3")).toBe("/autobahn/a3");
      expect(stripLocaleFromPathname("/en/autobahn/a3/?mode=corridor#timeline")).toBe(
        "/autobahn/a3",
      );
      expect(stripLocaleFromPathname("///en///autobahn//a3///")).toBe("/autobahn/a3");
      expect(stripLocaleFromPathname("/de/autobahn/de/en")).toBe("/autobahn/de/en");

      expect(stripLocaleFromPathname("/")).toBe("/");
      expect(stripLocaleFromPathname("")).toBe("/");
      expect(stripLocaleFromPathname("/autobahn/a3")).toBe("/autobahn/a3");
      expect(stripLocaleFromPathname("/deutsch")).toBe("/deutsch");
      expect(stripLocaleFromPathname("/english/a3")).toBe("/english/a3");
    });
  });

  describe("buildLocalizedPath", () => {
    it("builds canonical localized paths for home and nested sub-paths without double or trailing slashes", () => {
      expect(buildLocalizedPath("de")).toBe("/de");
      expect(buildLocalizedPath("en")).toBe("/en");
      expect(buildLocalizedPath("de", "")).toBe("/de");
      expect(buildLocalizedPath("de", "/")).toBe("/de");
      expect(buildLocalizedPath("de", "///")).toBe("/de");
      expect(buildLocalizedPath("de", "/autobahn/a3")).toBe("/de/autobahn/a3");
      expect(buildLocalizedPath("en", "autobahn/a3")).toBe("/en/autobahn/a3");
      expect(buildLocalizedPath("de", "/autobahn/a3/")).toBe("/de/autobahn/a3");
      expect(buildLocalizedPath("en", "//autobahn//a3///")).toBe("/en/autobahn/a3");
    });

    it("preserves query strings and hash fragments verbatim without corrupting slashes inside them", () => {
      expect(buildLocalizedPath("de", "/?utm_source=share#map")).toBe("/de?utm_source=share#map");
      expect(buildLocalizedPath("de", "?mode=corridor")).toBe("/de?mode=corridor");
      expect(buildLocalizedPath("en", "#results")).toBe("/en#results");
      expect(
        buildLocalizedPath("de", "/autobahn/a3/?next=https://example.com//x#section?raw"),
      ).toBe("/de/autobahn/a3?next=https://example.com//x#section?raw");
      expect(buildLocalizedPath("en", "/#anchor?notquery")).toBe("/en#anchor?notquery");
    });
  });

  describe("switchLocaleInPath", () => {
    it("swaps only the leading locale segment while preserving nested sub-paths, query strings, and hashes", () => {
      expect(switchLocaleInPath("/en", "de")).toBe("/de");
      expect(switchLocaleInPath("/en/", "de")).toBe("/de");
      expect(switchLocaleInPath("/de", "en")).toBe("/en");
      expect(switchLocaleInPath("/de", "de")).toBe("/de");

      expect(switchLocaleInPath("/en/autobahn/a3", "de")).toBe("/de/autobahn/a3");
      expect(switchLocaleInPath("/en/autobahn/a3/", "de")).toBe("/de/autobahn/a3");
      expect(switchLocaleInPath("/de/autobahn/a3?mode=corridor&road=A3#timeline", "en")).toBe(
        "/en/autobahn/a3?mode=corridor&road=A3#timeline",
      );
      expect(switchLocaleInPath("/en?utm_source=test#map", "de")).toBe("/de?utm_source=test#map");

      // Only swaps the leading segment; later en/de segments and query/hash values remain intact
      expect(switchLocaleInPath("/de/autobahn/de/en?lang=de#de", "en")).toBe(
        "/en/autobahn/de/en?lang=de#de",
      );
      expect(switchLocaleInPath("/en#section?foo=bar", "de")).toBe("/de#section?foo=bar");
      expect(
        switchLocaleInPath("///en///autobahn//a3///?redirect=https://a.example//b#top", "de"),
      ).toBe("/de/autobahn/a3?redirect=https://a.example//b#top");
    });

    it("prefixes unprefixed paths cleanly without stripping non-locale leading segments", () => {
      expect(switchLocaleInPath("/", "de")).toBe("/de");
      expect(switchLocaleInPath("/?utm=1#top", "en")).toBe("/en?utm=1#top");
      expect(switchLocaleInPath("/autobahn/a3?x=1#y", "de")).toBe("/de/autobahn/a3?x=1#y");
      expect(switchLocaleInPath("/deutsch", "en")).toBe("/en/deutsch");
    });
  });

  describe("isLocaleBypassPath", () => {
    it("classifies API, framework, metadata, and file-extension static asset routes as unprefixed bypass paths", () => {
      const bypassPaths = [
        "/api",
        "/api/",
        "/api/roads",
        "/api/trip?from=munich",
        "/api/geocode",
        "//api//trip",
        "/manifest.webmanifest",
        "/robots.txt",
        "/sitemap.xml",
        "/opengraph-image",
        "/opengraph-image?123456",
        "/_next/static/chunks/main.js",
        "/_next/image?url=%2Ficon.svg",
        "/_vercel/insights/script.js",
        "/icon.svg",
        "/icon-192.png",
        "/icon-512.png",
        "/apple-touch-icon.png",
        "/favicon.ico",
        "/assets/fonts/inter.woff2",
        "/.well-known/security.txt",
      ];

      for (const pathname of bypassPaths) {
        expect(isLocaleBypassPath(pathname), `Expected bypass for ${pathname}`).toBe(true);
      }
    });

    it("does not classify root, localized, unknown route, or extensionless app paths as bypass paths", () => {
      const nonBypassPaths = [
        "/",
        "/de",
        "/en",
        "/de/",
        "/en/autobahn/a3",
        "/de/autobahn/a3?mode=corridor#timeline",
        "/fr",
        "/unknown",
        "/appliances",
        "/opengraph-image/alt",
        "/de/v1.0/overview",
        "/de/autobahn/a3.",
        "/.hidden",
      ];

      for (const pathname of nonBypassPaths) {
        expect(isLocaleBypassPath(pathname), `Expected non-bypass for ${pathname}`).toBe(false);
      }
    });
  });
});
