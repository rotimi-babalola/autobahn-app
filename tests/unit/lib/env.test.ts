import { afterEach, describe, expect, it, vi } from "vitest";
import { getServerEnv } from "@/lib/env";

describe("server-only environment configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns the default OSRM_BASE_URL and undefined TANKERKOENIG_API_KEY when env vars are unset", () => {
    vi.stubEnv("OSRM_BASE_URL", undefined);
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);

    expect(getServerEnv()).toEqual({
      OSRM_BASE_URL: "https://router.project-osrm.org",
      TANKERKOENIG_API_KEY: undefined,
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

  it("ignores NEXT_PUBLIC_* variables for server secrets", () => {
    vi.stubEnv("TANKERKOENIG_API_KEY", undefined);
    vi.stubEnv("NEXT_PUBLIC_TANKERKOENIG_API_KEY", "leaked-public-key");

    const env = getServerEnv();
    expect(env.TANKERKOENIG_API_KEY).toBeUndefined();
    expect(Object.keys(env)).toEqual(["OSRM_BASE_URL", "TANKERKOENIG_API_KEY"]);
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
});
