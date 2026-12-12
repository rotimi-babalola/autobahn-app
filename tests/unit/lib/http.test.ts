import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearHttpCache,
  fetchJsonWithCache,
  mapWithConcurrency,
  UpstreamHttpError,
  UpstreamNetworkError,
  UpstreamParseError,
  UpstreamTimeoutError,
} from "@/lib/http";

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function createHangingFetch(): typeof fetch {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
    });
}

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

  it("aborts hung requests after the default 8000ms timeout, throws UpstreamTimeoutError with redacted credentials, and does not cache the failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url =
      "https://creativecommons.tankerkoenig.de/json/list.php?lat=48.14&apikey=super-secret-key&type=e10";

    const pending = fetchJsonWithCache(url, { ttlSeconds: 300 });
    const caught = pending.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(7_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    const error = await caught;

    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamTimeoutError);
    if (error instanceof UpstreamTimeoutError) {
      expect(error.timeoutMs).toBe(8000);
      expect(error.url).toContain("apikey=REDACTED");
      expect(error.url).not.toContain("super-secret-key");
      expect(error.message).not.toContain("super-secret-key");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 300 });
    expect(recovered).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws UpstreamHttpError on non-2xx responses with redacted credentials and does not cache the failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("Service Unavailable", {
          status: 503,
          statusText: "Service Unavailable",
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://example.test/feed?api_key=hidden-key&token=hidden-tok";

    const error = await fetchJsonWithCache(url, { ttlSeconds: 300 }).catch((e: unknown) => e);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamHttpError);
    if (error instanceof UpstreamHttpError) {
      expect(error.status).toBe(503);
      expect(error.statusText).toBe("Service Unavailable");
      expect(error.url).toContain("api_key=REDACTED");
      expect(error.url).toContain("token=REDACTED");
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
    expect(error).toBeInstanceOf(UpstreamParseError);
    if (error instanceof UpstreamParseError) {
      expect(error.url).toContain("apikey=REDACTED");
      expect(error.url).not.toContain("secret123");
      expect(error.message).not.toContain("secret123");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 120 });
    expect(recovered).toEqual({ valid: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("redacts sensitive query parameters on non-timeout network rejections and clears timers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(
        new TypeError(
          "fetch failed for https://creativecommons.tankerkoenig.de/json/list.php?apikey=net-secret&type=e10",
        ),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    const url = "https://creativecommons.tankerkoenig.de/json/list.php?apikey=net-secret&type=e10";

    const error = await fetchJsonWithCache(url, { ttlSeconds: 300 }).catch((e: unknown) => e);
    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(UpstreamNetworkError);
    if (error instanceof UpstreamNetworkError) {
      expect(error.url).toContain("apikey=REDACTED");
      expect(error.url).not.toContain("net-secret");
      expect(error.message).toContain("apikey=REDACTED");
      expect(error.message).not.toContain("net-secret");
    }

    const recovered = await fetchJsonWithCache(url, { ttlSeconds: 300 });
    expect(recovered).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("supports custom timeoutMs and sends Accept: application/json without overwriting custom headers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(createHangingFetch())
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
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

    const secondCallInit = fetchMock.mock.calls[1]?.[1];
    const headers = new Headers(secondCallInit?.headers);
    expect(headers.get("accept")).toBe("application/json");
    expect(headers.get("x-custom-header")).toBe("autobahn");
    expect(vi.getTimerCount()).toBe(0);
  });
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("mapWithConcurrency", () => {
  it("caps simultaneous in-flight tasks at max 6 and preserves input order when tasks finish out of order", async () => {
    const items = Array.from({ length: 15 }, (_, index) => `road-${index}`);
    const deferredByIndex = new Map<number, Deferred<string>>();
    let activeCount = 0;
    let peakActive = 0;

    const pendingResult = mapWithConcurrency(items, 6, async (item, index) => {
      activeCount += 1;
      peakActive = Math.max(peakActive, activeCount);

      const deferred = createDeferred<string>();
      deferredByIndex.set(index, deferred);

      try {
        return await deferred.promise;
      } finally {
        activeCount -= 1;
      }
    });

    await Promise.resolve();
    expect(activeCount).toBe(6);
    expect(peakActive).toBe(6);

    while (deferredByIndex.size > 0) {
      const readyEntries = Array.from(deferredByIndex.entries()).reverse();
      for (const [idx, deferred] of readyEntries) {
        deferredByIndex.delete(idx);
        deferred.resolve(`done:${items[idx]}`);
        await Promise.resolve();
        await Promise.resolve();
        expect(activeCount).toBeLessThanOrEqual(6);
      }
    }

    const results = await pendingResult;
    expect(peakActive).toBe(6);
    expect(results).toEqual(items.map((item) => `done:${item}`));
  });

  it("returns an empty array immediately without invoking the mapper for empty inputs", async () => {
    const mapper = vi.fn(async (value: number) => value * 2);

    const results = await mapWithConcurrency([], 6, mapper);

    expect(results).toEqual([]);
    expect(mapper).not.toHaveBeenCalled();
  });

  it("rejects non-positive or non-integer concurrency limits with a RangeError", async () => {
    const mapper = vi.fn(async (value: number) => value);

    await expect(mapWithConcurrency([1, 2], 0, mapper)).rejects.toThrow(RangeError);
    await expect(mapWithConcurrency([1, 2], -2, mapper)).rejects.toThrow(RangeError);
    await expect(mapWithConcurrency([1, 2], 2.5, mapper)).rejects.toThrow(RangeError);
    await expect(mapWithConcurrency([1, 2], Number.NaN, mapper)).rejects.toThrow(RangeError);
    expect(mapper).not.toHaveBeenCalled();
  });

  it("propagates uncaught mapper rejections", async () => {
    const boom = new Error("upstream boom");

    await expect(
      mapWithConcurrency([1, 2, 3, 4], 2, async (item) => {
        if (item === 2) {
          throw boom;
        }
        return item * 10;
      }),
    ).rejects.toThrow("upstream boom");
  });
});
