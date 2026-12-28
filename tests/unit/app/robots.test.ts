import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";

describe("robots metadata route contract (src/app/robots.ts)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows public routes, disallows /api/, and points sitemap to the default SITE_URL", () => {
    vi.stubEnv("SITE_URL", undefined);

    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: "/api/",
      },
      sitemap: "http://localhost:3000/sitemap.xml",
    });
  });

  it("derives an absolute sitemap URL free of double slashes from a custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", "  https://autobahn.example///  ");

    const result = robots();
    expect(result).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: "/api/",
      },
      sitemap: "https://autobahn.example/sitemap.xml",
    });
    expect(result.sitemap).not.toMatch(/(?<!:)\/\//);
  });
});
