import { describe, expect, it, vi } from "vitest";
import { mapWithConcurrency } from "@/lib/async";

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

  it("clamps worker count when concurrency exceeds items length", async () => {
    const items = ["A1", "A3"];
    const results = await mapWithConcurrency(items, 10, async (item, index) => `${index}:${item}`);
    expect(results).toEqual(["0:A1", "1:A3"]);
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
