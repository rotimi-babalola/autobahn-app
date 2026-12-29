import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INTER_FONT_FAMILY,
  loadInterFonts,
  OG_IMAGE_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  OG_PALETTE,
  OG_RADIUS,
} from "@/lib/og-image";

describe("server-only Open Graph image helper (src/lib/og-image.ts)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("exports shared Uber-monochrome palette, radius tokens, dimensions, and PNG content type", () => {
    expect(OG_IMAGE_SIZE).toEqual({ width: 1200, height: 630 });
    expect(OG_IMAGE_CONTENT_TYPE).toBe("image/png");
    expect(INTER_FONT_FAMILY).toBe("Inter");
    expect(OG_PALETTE).toEqual({
      canvas: "#000000",
      elevated: "#282828",
      inkOnDark: "#ffffff",
      mute: "#afafaf",
    });
    expect(OG_RADIUS).toEqual({
      card: "16px",
      pill: "999px",
    });
  });

  it("loads bundled Inter 400, 500, and 700 WOFF fonts from disk with zero network fetches and caches the promise", async () => {
    const blockedFetch = vi.fn(() => {
      throw new Error("Unexpected external network fetch while loading bundled Inter fonts");
    });
    vi.stubGlobal("fetch", blockedFetch);

    const firstFonts = await loadInterFonts();
    const secondFonts = await loadInterFonts();

    expect(blockedFetch).not.toHaveBeenCalled();
    expect(secondFonts).toBe(firstFonts);
    expect(
      firstFonts.map((font) => ({ name: font.name, weight: font.weight, style: font.style })),
    ).toEqual([
      { name: "Inter", weight: 400, style: "normal" },
      { name: "Inter", weight: 500, style: "normal" },
      { name: "Inter", weight: 700, style: "normal" },
    ]);

    for (const font of firstFonts) {
      const byteLength =
        font.data instanceof ArrayBuffer ? font.data.byteLength : font.data.byteLength;
      expect(byteLength).toBeGreaterThan(1000);
    }
  });

  it("rejects browser runtimes via server-only enforcement", async () => {
    vi.stubGlobal("window", {});
    await expect(loadInterFonts()).rejects.toThrow(/server-only|browser/i);

    vi.resetModules();
    await expect(import("@/lib/og-image")).rejects.toThrow(/server-only|browser/i);
  });
});
