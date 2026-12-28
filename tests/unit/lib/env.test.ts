import { afterEach, describe, expect, it, vi } from "vitest";
import { getServerEnv } from "@/lib/env";
import { resolveSiteUrl } from "@/lib/site-url";

describe("server-only environment configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns default OSRM_BASE_URL, default SITE_URL, and undefined TANKERKOENIG_API_KEY when env vars are unset", () => {
    vi.stubEnv("OSRM_BASE_URL", undefined);
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    vi.stubEnv("SITE_URL", undefined);

    expect(getServerEnv()).toEqual({
      OSRM_BASE_URL: "https://router.project-osrm.org",
      TANKERKOENIG_API_KEY: undefined,
      SITE_URL: "http://localhost:3000",
    });
  });

  it("falls back to the default OSRM_BASE_URL when OSRM_BASE_URL is blank whitespace", () => {
    vi.stubEnv("OSRM_BASE_URL", "   ");

    expect(getServerEnv().OSRM_BASE_URL).toBe("https://router.project-osrm.org");
  });

  it("trims whitespace and strips trailing slashes from a custom OSRM_BASE_URL", () => {
    vi.stubEnv("OSRM_BASE_URL", "  https://osrm.internal.example/v1///  ");

    expect(getServerEnv().OSRM_BASE_URL).toBe("https://osrm.internal.example/v1");
  });

  it("rejects malformed, non-HTTP(S), or query/fragment OSRM_BASE_URL values", () => {
    vi.stubEnv("OSRM_BASE_URL", "not-a-valid-url");
    expect(() => getServerEnv()).toThrow();

    vi.stubEnv("OSRM_BASE_URL", "ftp://router.project-osrm.org");
    expect(() => getServerEnv()).toThrow();

    vi.stubEnv("OSRM_BASE_URL", "javascript:alert(1)");
    expect(() => getServerEnv()).toThrow();

    vi.stubEnv("OSRM_BASE_URL", "https://osrm.internal.example/v1?foo=bar");
    expect(() => getServerEnv()).toThrow(/query|fragment/i);

    vi.stubEnv("OSRM_BASE_URL", "https://osrm.internal.example/v1#section");
    expect(() => getServerEnv()).toThrow(/query|fragment/i);
  });

  it("normalizes blank TANKERKOENIG_API_KEY values to undefined and trims configured keys", () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", "");
    expect(getServerEnv().TANKERKOENIG_API_KEY).toBeUndefined();

    vi.stubEnv("TANKERKOENIG_API_KEY", "   ");
    expect(getServerEnv().TANKERKOENIG_API_KEY).toBeUndefined();

    vi.stubEnv("TANKERKOENIG_API_KEY", "  demo-secret-key-123  ");
    expect(getServerEnv().TANKERKOENIG_API_KEY).toBe("demo-secret-key-123");
  });

  it("falls back to the default SITE_URL when SITE_URL is empty, whitespace-only, or unset in production", () => {
    vi.stubEnv("SITE_URL", "");
    expect(getServerEnv().SITE_URL).toBe("http://localhost:3000");

    vi.stubEnv("SITE_URL", "   ");
    expect(getServerEnv().SITE_URL).toBe("http://localhost:3000");

    vi.stubEnv("SITE_URL", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_URL", "preview-branch.vercel.app");
    vi.stubEnv("VERCEL_BRANCH_URL", "git-branch.vercel.app");
    expect(getServerEnv().SITE_URL).toBe("http://localhost:3000");
  });

  it("trims whitespace, canonicalizes, and strips trailing slashes from a custom SITE_URL", () => {
    vi.stubEnv("SITE_URL", "  https://autobahn.example///  ");
    expect(getServerEnv().SITE_URL).toBe("https://autobahn.example");

    vi.stubEnv("SITE_URL", "  http://localhost:3000/  ");
    expect(getServerEnv().SITE_URL).toBe("http://localhost:3000");

    vi.stubEnv("SITE_URL", "HTTPS://AUTOBAHN.EXAMPLE:443/");
    expect(getServerEnv().SITE_URL).toBe("https://autobahn.example");

    vi.stubEnv("SITE_URL", "https://autobahn.example/a<b/");
    expect(getServerEnv().SITE_URL).toBe("https://autobahn.example/a%3Cb");
  });

  it("rejects malformed, non-HTTP(S), unsafe, credentialed, or query/fragment SITE_URL values", () => {
    vi.stubEnv("SITE_URL", "not-a-valid-url");
    expect(() => getServerEnv()).toThrow(/SITE_URL/i);

    vi.stubEnv("SITE_URL", "ftp://autobahn.example");
    expect(() => getServerEnv()).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", "javascript:alert(1)");
    expect(() => getServerEnv()).toThrow(/SITE_URL/i);

    vi.stubEnv("SITE_URL", "https:autobahn.example");
    expect(() => getServerEnv()).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", "http:localhost:3000");
    expect(() => getServerEnv()).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", "https:///autobahn.example");
    expect(() => getServerEnv()).toThrow(/http:\/\/ or https:\/\//i);

    vi.stubEnv("SITE_URL", "https:\\\\autobahn.example");
    expect(() => getServerEnv()).toThrow(/whitespace|control|backslash/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example/\r\nDisallow:/");
    expect(() => getServerEnv()).toThrow(/whitespace|control|backslash/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example/\tpath");
    expect(() => getServerEnv()).toThrow(/whitespace|control|backslash/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example/path with spaces");
    expect(() => getServerEnv()).toThrow(/whitespace|control|backslash/i);

    vi.stubEnv("SITE_URL", "https://user:pass@autobahn.example");
    expect(() => getServerEnv()).toThrow(/credentials/i);

    vi.stubEnv("SITE_URL", "https://:pass@autobahn.example");
    expect(() => getServerEnv()).toThrow(/credentials/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example?utm_source=test");
    expect(() => getServerEnv()).toThrow(/query|fragment/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example/?");
    expect(() => getServerEnv()).toThrow(/query|fragment/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example#top");
    expect(() => getServerEnv()).toThrow(/query|fragment/i);

    vi.stubEnv("SITE_URL", "https://autobahn.example/#");
    expect(() => getServerEnv()).toThrow(/query|fragment/i);
  });

  it("ignores NEXT_PUBLIC_* variables for server secrets and SITE_URL", () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    vi.stubEnv("NEXT_PUBLIC_TANKERKOENIG_API_KEY", "leaked-public-key");
    vi.stubEnv("SITE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://public-override.example");

    const env = getServerEnv();
    expect(env.TANKERKOENIG_API_KEY).toBeUndefined();
    expect(env.SITE_URL).toBe("http://localhost:3000");
    expect(Object.keys(env)).toEqual(["OSRM_BASE_URL", "TANKERKOENIG_API_KEY", "SITE_URL"]);
  });

  it("throws when accessed in a browser runtime", () => {
    vi.stubGlobal("window", {});

    expect(() => getServerEnv()).toThrow(/server-only|browser/i);
  });

  it("throws on module evaluation in a browser runtime", async () => {
    vi.resetModules();
    vi.stubGlobal("window", {});

    await expect(import("@/lib/env")).rejects.toThrow(/server-only|browser/i);
  });

  it("exposes resolveSiteUrl with identical canonicalization to getServerEnv().SITE_URL", () => {
    expect(resolveSiteUrl(undefined)).toBe("http://localhost:3000");
    expect(resolveSiteUrl("   ")).toBe("http://localhost:3000");
    expect(resolveSiteUrl("  HTTPS://AUTOBAHN.EXAMPLE:443///  ")).toBe("https://autobahn.example");
    expect(() => resolveSiteUrl("https://autobahn.example?ref=1")).toThrow(/query|fragment/i);
  });
});
