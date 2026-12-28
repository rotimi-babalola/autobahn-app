import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRootMetadata, ROOT_VIEWPORT } from "@/lib/seo-metadata";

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
      template: "%s | Autobahn Co-Pilot",
    });

    const titleObj = meta.title as { default: string; template: string };
    expect(titleObj.default.length).toBeGreaterThanOrEqual(55);
    expect(titleObj.default.length).toBeLessThanOrEqual(65);
    expect(titleObj.default).toContain("Autobahn Co-Pilot");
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
      siteName: "Autobahn Co-Pilot",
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
      title: "Autobahn",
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
