import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

describe("PWA manifest contract (src/app/manifest.ts)", () => {
  it("returns valid standalone Uber-monochrome PWA metadata and existing icon", () => {
    const result = manifest();

    expect(result.name).toBe("Autobahn Co-Pilot");
    expect(result.short_name).toBe("Autobahn");
    expect(result.start_url).toBe("/");
    expect(result.display).toBe("standalone");
    expect(result.background_color).toBe("#ffffff");
    expect(result.theme_color).toBe("#000000");

    expect(result.icons).toBeDefined();
    const svgIcon = result.icons?.find((icon) => icon.src === "/icon.svg");
    expect(svgIcon).toBeDefined();
    expect(svgIcon?.type).toBe("image/svg+xml");

    const publicIconPath = path.resolve(import.meta.dirname, "../../../public/icon.svg");
    expect(existsSync(publicIconPath)).toBe(true);
  });
});
