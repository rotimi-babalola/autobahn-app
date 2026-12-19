// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetSavedTripsStore,
  useSavedTrips,
  type UseSavedTripsResult,
} from "@/components/useSavedTrips";
import { SAVED_TRIPS_STORAGE_KEY } from "@/lib/saved-trips";
import { HAMBURG_SUGGESTION, MUNICH_SUGGESTION } from "./test-helpers";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

interface ProbeProps {
  readonly onSnapshot: (result: UseSavedTripsResult) => void;
}

function StoreProbe({ onSnapshot }: ProbeProps) {
  const result = useSavedTrips();
  onSnapshot(result);
  return <output>{result.entries.map((entry) => entry.id).join(",")}</output>;
}

describe("useSavedTrips external store fallback & lifecycle (#72)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    resetSavedTripsStore();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    window.localStorage.clear();
    resetSavedTripsStore();
    vi.restoreAllMocks();
  });

  it("preserves in-memory fallback entries across unmount/remount and keeps multiple consumers in sync when localStorage throws SecurityError", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });

    let consumerA!: UseSavedTripsResult;
    let consumerB!: UseSavedTripsResult;

    act(() => {
      root = createRoot(container);
      root.render(
        <>
          <StoreProbe
            onSnapshot={(value) => {
              consumerA = value;
            }}
          />
          <StoreProbe
            onSnapshot={(value) => {
              consumerB = value;
            }}
          />
        </>,
      );
    });

    expect(consumerA.entries).toEqual([]);
    expect(consumerB.entries).toEqual([]);

    // Saving through consumer A immediately updates consumer B in fallback mode
    act(() => {
      expect(consumerA.saveTrip(MUNICH_SUGGESTION, HAMBURG_SUGGESTION, "diesel")).toBe(true);
    });

    expect(consumerA.entries).toHaveLength(1);
    expect(consumerB.entries).toEqual(consumerA.entries);
    expect(consumerB.isSaved(consumerA.entries[0]!.id)).toBe(true);

    // Unmounting all consumers and remounting during the same session preserves fallback state
    act(() => {
      root?.unmount();
    });
    root = null;

    let remounted!: UseSavedTripsResult;
    act(() => {
      root = createRoot(container);
      root.render(
        <StoreProbe
          onSnapshot={(value) => {
            remounted = value;
          }}
        />,
      );
    });

    expect(remounted.entries).toHaveLength(1);
    expect(remounted.entries[0]).toMatchObject({
      kind: "trip",
      origin: MUNICH_SUGGESTION,
      destination: HAMBURG_SUGGESTION,
      vehicleType: "diesel",
    });

    // Removing the entry in fallback mode updates session state cleanly
    act(() => {
      expect(remounted.removeEntry(remounted.entries[0]!.id)).toBe(true);
    });
    expect(remounted.entries).toEqual([]);
  });

  it("keeps empty fallback state after removing all entries under QuotaExceededError and recovers once storage succeeds or emits a storage event", () => {
    window.localStorage.setItem(
      SAVED_TRIPS_STORAGE_KEY,
      JSON.stringify([
        {
          kind: "corridor",
          roadId: "A3",
          vehicleType: "e10",
          savedAtIso: "2026-11-10T10:00:00Z",
        },
      ]),
    );

    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    let latest!: UseSavedTripsResult;
    act(() => {
      root = createRoot(container);
      root.render(
        <StoreProbe
          onSnapshot={(value) => {
            latest = value;
          }}
        />,
      );
    });

    expect(latest.entries).toHaveLength(1);
    const a3Id = latest.entries[0]!.id;

    // Removing A3 while setItem fails must NOT resurrect stale A3 from localStorage
    act(() => {
      expect(latest.removeEntry(a3Id)).toBe(true);
    });
    expect(latest.entries).toEqual([]);

    // Restoring localStorage and firing a cross-tab storage event clears fallback and syncs back
    setItemSpy.mockRestore();
    const crossTabPayload = JSON.stringify([
      {
        kind: "corridor",
        roadId: "A7",
        vehicleType: "ev",
        savedAtIso: "2026-11-16T08:00:00Z",
      },
    ]);
    act(() => {
      window.localStorage.setItem(SAVED_TRIPS_STORAGE_KEY, crossTabPayload);
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: SAVED_TRIPS_STORAGE_KEY,
          newValue: crossTabPayload,
        }),
      );
    });

    expect(latest.entries).toHaveLength(1);
    expect(latest.entries[0]).toMatchObject({ kind: "corridor", roadId: "A7", vehicleType: "ev" });
  });

  it("attaches only one window storage listener across multiple consumers and removes it when all consumers unmount", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    act(() => {
      root = createRoot(container);
      root.render(
        <>
          <StoreProbe onSnapshot={() => {}} />
          <StoreProbe onSnapshot={() => {}} />
          <StoreProbe onSnapshot={() => {}} />
        </>,
      );
    });

    const storageAdds = addSpy.mock.calls.filter(([eventName]) => eventName === "storage");
    expect(storageAdds).toHaveLength(1);

    act(() => {
      root?.unmount();
    });
    root = null;

    const storageRemoves = removeSpy.mock.calls.filter(([eventName]) => eventName === "storage");
    expect(storageRemoves).toHaveLength(1);
  });
});
