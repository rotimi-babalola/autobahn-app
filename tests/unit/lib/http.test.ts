import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearHttpCache,
  DEFAULT_HTTP_CACHE_MAX_ENTRIES,
  fetchJsonWithCache,
  UpstreamError,
  UpstreamHttpError,
  UpstreamNetworkError,
  UpstreamParseError,
  UpstreamTimeoutError,
} from "@/lib/http";
import { createHangingFetch, jsonResponse } from "../helpers/http";

describe("fetchJsonWithCache", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T10:00:00.000Z"));
    clearHttpCache();
  });

  afterEach(() => {
    clearHttpCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fetches JSON once, cleans up timeout timers, serves cached hits within TTL, and refetches after TTL expiry", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ roads: ["A1", "A3"] }))
      .mockResolvedValueOnce(jsonResponse({ roads: ["A1", "A3", "A7"] }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://verkehr.autobahn.de/o/autobahn/";

    const first = await fetchJsonWithCache(url, { ttlSeconds: 120 });
    expect(first).toEqual({ roads: ["A1", "A3"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(119_000);
    const cached = await fetchJsonWithCache(url, { ttlSeconds: 120 });
    expect(cached).toEqual({ roads: ["A1", "A3"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_000);
    const refreshed = await fetchJsonWithCache(url, { ttlSeconds: 120 });
    expect(refreshed).toEqual({ roads: ["A1", "A3", "A7"] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares and isolates cache entries by custom cacheKey and bypasses cache when ttlSeconds <= 0", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ stations: [{ id: "s1" }] }))
      .mockResolvedValueOnce(jsonResponse({ stations: [{ id: "s2" }] }))
      .mockResolvedValueOnce(jsonResponse({ stations: [{ id: "live-1" }] }))
      .mockResolvedValueOnce(jsonResponse({ stations: [{ id: "live-2" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const keyA = "tankerkoenig:48.14,11.58:e10";
    const keyB = "tankerkoenig:50.11,8.68:e10";

    const first = await fetchJsonWithCache(
      "https://creativecommons.tankerkoenig.de/json/list.php?lat=48.141&apikey=secret",
      { ttlSeconds: 300, cacheKey: keyA },
    );
    const hitFromSameKey = await fetchJsonWithCache(
      "https://creativecommons.tankerkoenig.de/json/list.php?lat=48.142&apikey=secret",
      { ttlSeconds: 300, cacheKey: keyA },
    );
    const otherKey = await fetchJsonWithCache(
      "https://creativecommons.tankerkoenig.de/json/list.php?lat=50.110&apikey=secret",
      { ttlSeconds: 300, cacheKey: keyB },
    );

    expect(first).toEqual({ stations: [{ id: "s1" }] });
    expect(hitFromSameKey).toEqual({ stations: [{ id: "s1" }] });
    expect(otherKey).toEqual({ stations: [{ id: "s2" }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const liveFirst = await fetchJsonWithCache("https://api.brightsky.dev/alerts", {
      ttlSeconds: 0,
    });
    const liveSecond = await fetchJsonWithCache("https://api.brightsky.dev/alerts", {
      ttlSeconds: -10,
    });

    expect(liveFirst).toEqual({ stations: [{ id: "live-1" }] });
    expect(liveSecond).toEqual({ stations: [{ id: "live-2" }] });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("deduplicates concurrent in-flight requests for the same cache key", async () => {
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://verkehr.autobahn.de/o/autobahn/A3/services/warning";
    const req1 = fetchJsonWithCache(url, { ttlSeconds: 120 });
    const req2 = fetchJsonWithCache(url, { ttlSeconds: 120 });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(jsonResponse({ warning: ["w1"] }));
    const [res1, res2] = await Promise.all([req1, req2]);
    expect(res1).toEqual({ warning: ["w1"] });
    expect(res2).toEqual({ warning: ["w1"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("evicts least-recently-used entries when cache exceeds DEFAULT_HTTP_CACHE_MAX_ENTRIES", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => jsonResponse({ url: String(input) }));
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < DEFAULT_HTTP_CACHE_MAX_ENTRIES; i += 1) {
      await fetchJsonWithCache(`https://example.test/item/${i}`, { ttlSeconds: 600 });
    }
    expect(fetchMock).toHaveBeenCalledTimes(DEFAULT_HTTP_CACHE_MAX_ENTRIES);

    // Touch item 0 so item 1 becomes the least recently used entry
    await fetchJsonWithCache("https://example.test/item/0", { ttlSeconds: 600 });
    expect(fetchMock).toHaveBeenCalledTimes(DEFAULT_HTTP_CACHE_MAX_ENTRIES);

    // Inserting one more entry must evict item 1, not item 0
    await fetchJsonWithCache("https://example.test/item/new", { ttlSeconds: 600 });
    expect(fetchMock).toHaveBeenCalledTimes(DEFAULT_HTTP_CACHE_MAX_ENTRIES + 1);

    await fetchJsonWithCache("https://example.test/item/0", { ttlSeconds: 600 });
    expect(fetchMock).toHaveBeenCalledTimes(DEFAULT_HTTP_CACHE_MAX_ENTRIES + 1);

    await fetchJsonWithCache("https://example.test/item/1", { ttlSeconds: 600 });
    expect(fetchMock).toHaveBeenCalledTimes(DEFAULT_HTTP_CACHE_MAX_ENTRIES + 2);
  });

  it("aborts hung requests after the default 8000ms timeout, throws UpstreamTimeoutError (extends UpstreamError) with redacted credentials, and does not cache the failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url =
      "https://alice:s3cr3t@creativecommons.tankerkoenig.de/json/list.php?lat=48.14&apikey=super-secret-key&type=e10#token=frag-secret";

    const pending = fetchJsonWithCache(url, { ttlSeconds: 300 });
    const caught = pending.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const error = await caught;

    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toBeInstanceOf(UpstreamTimeoutError);
    if (error instanceof UpstreamTimeoutError) {
      expect(error.kind).toBe("timeout");
      expect(error.timeoutMs).toBe(8000);
      expect(error.url).toContain("REDACTED@");
      expect(error.url).toContain("apikey=REDACTED");
      expect(error.url).toContain("#token=REDACTED");
      expect(error.url).not.toContain("alice");
      expect(error.url).not.toContain("s3cr3t");
      expect(error.url).not.toContain("super-secret-key");
      expect(error.url).not.toContain("frag-secret");
      expect(error.message).not.toContain("s3cr3t");
      expect(error.message).not.toContain("super-secret-key");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 300 });
    expect(recovered).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws UpstreamTimeoutError if the timeout fires while reading response.json()", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const fakeResponse = {
        ok: true,
        status: 200,
        statusText: "OK",
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      } as unknown as Response;
      return fakeResponse;
    });
    vi.stubGlobal("fetch", fetchMock);

    const pending = fetchJsonWithCache("https://example.test/slow-body", {
      ttlSeconds: 60,
      timeoutMs: 1000,
    });
    const caught = pending.catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(1_000);
    const error = await caught;

    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamTimeoutError);
    if (error instanceof UpstreamTimeoutError) {
      expect(error.timeoutMs).toBe(1000);
    }
  });

  it("throws UpstreamHttpError on non-2xx responses, cancels response body, redacts credentials, and does not cache the failure", async () => {
    const cancelSpy = vi.fn(async () => undefined);
    const errorResponse = new Response("Service Unavailable", {
      status: 503,
      statusText: "Service Unavailable",
    });
    if (errorResponse.body) {
      vi.spyOn(errorResponse.body, "cancel").mockImplementation(cancelSpy);
    }

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(errorResponse)
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://user:pw@example.test/feed?api_key=hidden-key&token=hidden-tok";

    const error = await fetchJsonWithCache(url, { ttlSeconds: 300 }).catch((e: unknown) => e);
    expect(vi.getTimerCount()).toBe(0);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toBeInstanceOf(UpstreamHttpError);
    if (error instanceof UpstreamHttpError) {
      expect(error.kind).toBe("http");
      expect(error.status).toBe(503);
      expect(error.statusText).toBe("Service Unavailable");
      expect(error.url).toContain("REDACTED@");
      expect(error.url).toContain("api_key=REDACTED");
      expect(error.url).toContain("token=REDACTED");
      expect(error.url).not.toContain("pw");
      expect(error.url).not.toContain("hidden-key");
      expect(error.url).not.toContain("hidden-tok");
      expect(error.message).not.toContain("hidden-key");
      expect(error.message).not.toContain("hidden-tok");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 300 });
    expect(recovered).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws UpstreamParseError on malformed JSON responses and does not cache the failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("<html>not json</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ valid: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://verkehr.autobahn.de/o/autobahn/A3/services/warning?apikey=secret123";

    const error = await fetchJsonWithCache(url, { ttlSeconds: 120 }).catch((e: unknown) => e);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toBeInstanceOf(UpstreamParseError);
    if (error instanceof UpstreamParseError) {
      expect(error.kind).toBe("parse");
      expect(error.url).toContain("apikey=REDACTED");
      expect(error.url).not.toContain("secret123");
      expect(error.message).not.toContain("secret123");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 120 });
    expect(recovered).toEqual({ valid: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("redacts sensitive credentials on network rejections including malformed URLs and clears timers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(
        new TypeError(
          "fetch failed for https://bob:pw@creativecommons.tankerkoenig.de/json/list.php?apikey=net-secret&type=e10",
        ),
      )
      .mockRejectedValueOnce("non-error rejection")
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://creativecommons.tankerkoenig.de/json/list.php?apikey=net-secret&type=e10";

    const error = await fetchJsonWithCache(url, { ttlSeconds: 300 }).catch((e: unknown) => e);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamError);
    expect(error).toBeInstanceOf(UpstreamNetworkError);
    if (error instanceof UpstreamNetworkError) {
      expect(error.kind).toBe("network");
      expect(error.url).toContain("apikey=REDACTED");
      expect(error.url).not.toContain("net-secret");
      expect(error.message).toContain("REDACTED@");
      expect(error.message).toContain("apikey=REDACTED");
      expect(error.message).not.toContain("bob:pw");
      expect(error.message).not.toContain("net-secret");
    }

    const malformedErr = await fetchJsonWithCache("not a url?access_token=bad-tok", {
      ttlSeconds: 300,
    }).catch((e: unknown) => e);
    expect(malformedErr).toBeInstanceOf(UpstreamNetworkError);
    if (malformedErr instanceof UpstreamNetworkError) {
      expect(malformedErr.url).toContain("access_token=REDACTED");
      expect(malformedErr.url).not.toContain("bad-tok");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 300 });
    expect(recovered).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects invalid timeoutMs values with RangeError before issuing a fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchJsonWithCache("https://example.test/a", { ttlSeconds: 60, timeoutMs: 0 }),
    ).rejects.toThrow(RangeError);
    await expect(
      fetchJsonWithCache("https://example.test/a", { ttlSeconds: 60, timeoutMs: -100 }),
    ).rejects.toThrow(RangeError);
    await expect(
      fetchJsonWithCache("https://example.test/a", { ttlSeconds: 60, timeoutMs: Number.NaN }),
    ).rejects.toThrow(RangeError);
    await expect(
      fetchJsonWithCache("https://example.test/a", {
        ttlSeconds: 60,
        timeoutMs: Number.POSITIVE_INFINITY,
      }),
    ).rejects.toThrow(RangeError);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("supports custom timeoutMs, defaults Accept: application/json, and preserves caller-supplied Accept and custom headers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ geo: true }));
    vi.stubGlobal("fetch", fetchMock);

    const slow = fetchJsonWithCache("https://api.brightsky.dev/weather", {
      ttlSeconds: 600,
      timeoutMs: 1500,
    });
    const slowErr = slow.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_500);
    const err = await slowErr;
    expect(vi.getTimerCount()).toBe(0);
    expect(err).toBeInstanceOf(UpstreamTimeoutError);
    if (err instanceof UpstreamTimeoutError) {
      expect(err.timeoutMs).toBe(1500);
    }

    await fetchJsonWithCache("https://api.brightsky.dev/weather", {
      ttlSeconds: 600,
      headers: { "x-custom-header": "autobahn" },
    });

    const secondCallHeaders = new Headers(fetchMock.mock.calls[1]?.[1]?.headers);
    expect(secondCallHeaders.get("accept")).toBe("application/json");
    expect(secondCallHeaders.get("x-custom-header")).toBe("autobahn");

    await fetchJsonWithCache("https://warnung.bund.de/api31/warnings/1.geojson", {
      ttlSeconds: 600,
      headers: { Accept: "application/geo+json" },
    });

    const thirdCallHeaders = new Headers(fetchMock.mock.calls[2]?.[1]?.headers);
    expect(thirdCallHeaders.get("accept")).toBe("application/geo+json");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("parses and caches validated responses via options.parse, skips caching on parse errors, serves isolated parser views on cache and in-flight hits, and runs parse when ttlSeconds <= 0", async () => {
    let resolveConcurrent!: (response: Response) => void;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ invalid: true }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, count: 42 }))
      .mockResolvedValueOnce(jsonResponse({ invalid: true }))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveConcurrent = resolve;
          }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const parseOk = (data: unknown): { ok: boolean } => {
      if (typeof data !== "object" || data === null || !("ok" in data)) {
        throw new Error("Invalid payload shape");
      }
      return { ok: Boolean((data as { ok: unknown }).ok) };
    };
    const parseCount = (data: unknown): { count: number } => {
      if (
        typeof data !== "object" ||
        data === null ||
        !("count" in data) ||
        typeof (data as { count: unknown }).count !== "number"
      ) {
        throw new Error("Missing numeric count");
      }
      return { count: (data as { count: number }).count };
    };
    const parseStrict = (data: unknown): { requiredField: string } => {
      if (typeof data !== "object" || data === null || !("requiredField" in data)) {
        throw new Error("Missing requiredField");
      }
      return { requiredField: String((data as { requiredField: unknown }).requiredField) };
    };

    const url = "https://photon.komoot.io/api/?q=Muenchen";
    await expect(fetchJsonWithCache(url, { ttlSeconds: 600, parse: parseOk })).rejects.toThrow(
      "Invalid payload shape",
    );

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 600, parse: parseOk });
    expect(recovered).toEqual({ ok: true });

    // Cache hit with same parser returns a fresh parsed value with zero extra fetches
    recovered.ok = false;
    const cachedHit = await fetchJsonWithCache(url, { ttlSeconds: 600, parse: parseOk });
    expect(cachedHit).toEqual({ ok: true });

    // Cache hit with a different parser validates against raw JSON instead of returning the first parser's stripped shape
    const cachedCount = await fetchJsonWithCache(url, { ttlSeconds: 600, parse: parseCount });
    expect(cachedCount).toEqual({ count: 42 });

    // Cache hit with an incompatible parser fails validation instead of leaking a wrongly-typed cached value
    await expect(fetchJsonWithCache(url, { ttlSeconds: 600, parse: parseStrict })).rejects.toThrow(
      "Missing requiredField",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(fetchJsonWithCache(url, { ttlSeconds: 0, parse: parseOk })).rejects.toThrow(
      "Invalid payload shape",
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Concurrent in-flight requests with distinct parsers share one fetch while each validates its own contract
    const concurrentUrl = "https://photon.komoot.io/api/?q=Hamburg";
    const reqOk = fetchJsonWithCache(concurrentUrl, { ttlSeconds: 600, parse: parseOk });
    const reqCount = fetchJsonWithCache(concurrentUrl, { ttlSeconds: 600, parse: parseCount });
    const reqStrict = fetchJsonWithCache(concurrentUrl, {
      ttlSeconds: 600,
      parse: parseStrict,
    }).catch((e: unknown) => e);

    resolveConcurrent(jsonResponse({ ok: true, count: 7 }));
    const [resOk, resCount, errStrict] = await Promise.all([reqOk, reqCount, reqStrict]);
    expect(resOk).toEqual({ ok: true });
    expect(resCount).toEqual({ count: 7 });
    expect(errStrict).toBeInstanceOf(Error);
    expect((errStrict as Error).message).toBe("Missing requiredField");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
