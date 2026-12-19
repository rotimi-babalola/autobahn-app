// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  usePlanRequest,
  type PlanRequestState,
  type UsePlanRequestResult,
} from "@/components/usePlanRequest";
import type { TripPlanResponse } from "@/types/trip-plan";

const SAMPLE_TRIP_PLAN: TripPlanResponse = {
  route: {
    mode: "trip",
    departureIso: "2026-11-15T14:30:00Z",
    distanceKm: 118,
    durationMinutes: 95,
    geometry: [],
    autobahnIds: ["A3"],
    waypoints: [],
    statesCrossed: ["HE"],
  },
  autobahn: {
    roadsQueried: ["A3"],
    roadworks: [],
    closures: [],
    warnings: [],
    webcams: [],
    parking: [],
    evStations: [],
    degradedSources: [],
  },
  intelligence: {
    weatherAlongRoute: [],
    alerts: [],
    holidayAdvisories: [],
    summary: { overallRisk: "low", reasons: ["clear_conditions"] },
    degradedSources: [],
  },
  stops: {
    vehicleType: "e10",
    fuelStops: [],
    evStops: [],
    isDemoPrices: false,
    degradedSources: [],
  },
  degradedSources: [],
};

const SAMPLE_CORRIDOR_PLAN: TripPlanResponse = {
  ...SAMPLE_TRIP_PLAN,
  route: {
    ...SAMPLE_TRIP_PLAN.route,
    mode: "corridor",
    distanceKm: 0,
    durationMinutes: 0,
    autobahnIds: ["A7"],
    statesCrossed: [],
  },
  autobahn: {
    ...SAMPLE_TRIP_PLAN.autobahn,
    roadsQueried: ["A7"],
  },
};

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("usePlanRequest", () => {
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;
  let latest: UsePlanRequestResult;

  function mountHook(initialState?: PlanRequestState, defaultErrorMessage?: string) {
    function Harness() {
      latest = usePlanRequest({ initialState, defaultErrorMessage });
      return null;
    }

    act(() => {
      activeRoot = createRoot(container);
      activeRoot.render(<Harness />);
    });
  }

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (activeRoot) {
      act(() => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    container.remove();
    vi.restoreAllMocks();
  });

  it("transitions atomically through idle -> loading -> ready and clears controller ref on settlement", async () => {
    mountHook();
    expect(latest.requestState).toEqual({ status: "idle" });

    const deferred = createDeferred<TripPlanResponse>();
    let capturedSignal: AbortSignal | undefined;
    let requestPromise!: Promise<TripPlanResponse | null>;

    act(() => {
      requestPromise = latest.runPlanRequest("trip", (signal) => {
        capturedSignal = signal;
        return deferred.promise;
      });
    });

    expect(latest.requestState).toEqual({ status: "loading", requestMode: "trip" });
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      deferred.resolve(SAMPLE_TRIP_PLAN);
      const result = await requestPromise;
      expect(result).toBe(SAMPLE_TRIP_PLAN);
    });

    expect(latest.requestState).toEqual({ status: "ready", plan: SAMPLE_TRIP_PLAN });

    // Calling cancelActiveRequest after settlement is a no-op and does not abort the settled signal
    act(() => {
      latest.cancelActiveRequest();
    });
    expect(capturedSignal?.aborted).toBe(false);
    expect(latest.requestState).toEqual({ status: "ready", plan: SAMPLE_TRIP_PLAN });
  });

  it("resets loading to idle atomically on cancelActiveRequest and ignores late resolution or rejection", async () => {
    mountHook();

    const firstDeferred = createDeferred<TripPlanResponse>();
    let firstSignal: AbortSignal | undefined;
    let firstPromise!: Promise<TripPlanResponse | null>;

    act(() => {
      firstPromise = latest.runPlanRequest("trip", (signal) => {
        firstSignal = signal;
        return firstDeferred.promise;
      });
    });
    expect(latest.requestState).toEqual({ status: "loading", requestMode: "trip" });

    act(() => {
      latest.cancelActiveRequest();
    });
    expect(firstSignal?.aborted).toBe(true);
    expect(latest.requestState).toEqual({ status: "idle" });

    // Late rejection after cancellation must not flip state to error
    await act(async () => {
      firstDeferred.reject(new DOMException("Aborted", "AbortError"));
      expect(await firstPromise).toBeNull();
    });
    expect(latest.requestState).toEqual({ status: "idle" });

    // Also verify late resolution after cancellation is ignored
    const secondDeferred = createDeferred<TripPlanResponse>();
    let secondPromise!: Promise<TripPlanResponse | null>;
    act(() => {
      secondPromise = latest.runPlanRequest("corridor", () => secondDeferred.promise);
    });
    expect(latest.requestState).toEqual({ status: "loading", requestMode: "corridor" });

    act(() => {
      latest.cancelActiveRequest();
    });
    expect(latest.requestState).toEqual({ status: "idle" });

    await act(async () => {
      secondDeferred.resolve(SAMPLE_CORRIDOR_PLAN);
      expect(await secondPromise).toBeNull();
    });
    expect(latest.requestState).toEqual({ status: "idle" });
  });

  it("aborts superseded requests and prevents stale responses or errors from clobbering newer requests", async () => {
    mountHook();

    const req1 = createDeferred<TripPlanResponse>();
    const req2 = createDeferred<TripPlanResponse>();
    const signals: AbortSignal[] = [];
    let p1!: Promise<TripPlanResponse | null>;
    let p2!: Promise<TripPlanResponse | null>;

    act(() => {
      p1 = latest.runPlanRequest("trip", (signal) => {
        signals.push(signal);
        return req1.promise;
      });
    });
    expect(latest.requestState).toEqual({ status: "loading", requestMode: "trip" });

    act(() => {
      p2 = latest.runPlanRequest("corridor", (signal) => {
        signals.push(signal);
        return req2.promise;
      });
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
    expect(latest.requestState).toEqual({ status: "loading", requestMode: "corridor" });

    // Stale request 1 fails late — request 2 must remain loading
    await act(async () => {
      req1.reject(new Error("Stale failure"));
      expect(await p1).toBeNull();
    });
    expect(latest.requestState).toEqual({ status: "loading", requestMode: "corridor" });

    // Request 2 resolves cleanly
    await act(async () => {
      req2.resolve(SAMPLE_CORRIDOR_PLAN);
      expect(await p2).toBe(SAMPLE_CORRIDOR_PLAN);
    });
    expect(latest.requestState).toEqual({ status: "ready", plan: SAMPLE_CORRIDOR_PLAN });
  });

  it("transitions ready -> loading -> error without retaining a stale plan and uses fallback error messages", async () => {
    mountHook({ status: "ready", plan: SAMPLE_TRIP_PLAN }, "Fallback error copy");

    const deferred = createDeferred<TripPlanResponse>();
    let failedSignal: AbortSignal | undefined;
    let promise!: Promise<TripPlanResponse | null>;

    act(() => {
      promise = latest.runPlanRequest("trip", (signal) => {
        failedSignal = signal;
        return deferred.promise;
      });
    });
    expect(latest.requestState).toEqual({ status: "loading", requestMode: "trip" });

    await act(async () => {
      deferred.reject("non-error failure");
      expect(await promise).toBeNull();
    });
    expect(latest.requestState).toEqual({ status: "error", error: "Fallback error copy" });

    // Controller ref was cleared on error settlement
    act(() => {
      latest.cancelActiveRequest();
    });
    expect(failedSignal?.aborted).toBe(false);
    expect(latest.requestState).toEqual({ status: "error", error: "Fallback error copy" });
  });

  it("aborts any in-flight request on unmount without updating state after unmount", async () => {
    mountHook();

    const deferred = createDeferred<TripPlanResponse>();
    let signalRef: AbortSignal | undefined;
    let promise!: Promise<TripPlanResponse | null>;

    act(() => {
      promise = latest.runPlanRequest("trip", (signal) => {
        signalRef = signal;
        return deferred.promise;
      });
    });
    expect(signalRef?.aborted).toBe(false);

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    act(() => {
      activeRoot?.unmount();
      activeRoot = null;
    });
    expect(signalRef?.aborted).toBe(true);

    await act(async () => {
      deferred.resolve(SAMPLE_TRIP_PLAN);
      expect(await promise).toBeNull();
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
