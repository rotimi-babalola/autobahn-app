import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../public");

describe("PWA manifest contract (src/app/manifest.ts)", () => {
  it("returns valid standalone Uber-monochrome PWA metadata and installable raster/vector icons", () => {
    const result = manifest();

    expect(result.name).toBe("Autobahn Co-Pilot");
    expect(result.short_name).toBe("Autobahn");
    expect(result.start_url).toBe("/");
    expect(result.display).toBe("standalone");
    expect(result.background_color).toBe("#ffffff");
    expect(result.theme_color).toBe("#000000");

    expect(result.icons).toBeDefined();
    expect(result.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icon-192.png", sizes: "192x192", type: "image/png" }),
        expect.objectContaining({ src: "/icon-512.png", sizes: "512x512", type: "image/png" }),
        expect.objectContaining({
          src: "/icon-maskable-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        }),
        expect.objectContaining({ src: "/icon.svg", type: "image/svg+xml" }),
      ]),
    );

    for (const icon of result.icons ?? []) {
      const iconPath = path.join(PUBLIC_DIR, icon.src.replace(/^\//, ""));
      expect(existsSync(iconPath)).toBe(true);
    }

    expect(existsSync(path.join(PUBLIC_DIR, "apple-touch-icon.png"))).toBe(true);
  });
});
