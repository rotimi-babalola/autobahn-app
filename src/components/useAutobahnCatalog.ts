"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchAutobahnRoads } from "@/lib/trip-api";

export type AutobahnCatalogState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly roads: readonly string[] }
  | { readonly status: "error" };

const IDLE_CATALOG_STATE: AutobahnCatalogState = { status: "idle" };

export interface UseAutobahnCatalogResult {
  readonly roadCatalog: AutobahnCatalogState;
  readonly retryRoads: () => void;
}

export function useAutobahnCatalog(enabled: boolean): UseAutobahnCatalogResult {
  const [attempt, setAttempt] = useState(() => (enabled ? 1 : 0));
  const [roadCatalog, setRoadCatalog] = useState<AutobahnCatalogState>(IDLE_CATALOG_STATE);

  if (enabled && attempt === 0) {
    setAttempt(1);
  }

  useEffect(() => {
    if (attempt === 0) {
      return;
    }

    const controller = new AbortController();
    setRoadCatalog({ status: "loading" });

    void fetchAutobahnRoads(controller.signal)
      .then((roads) => {
        if (!controller.signal.aborted) {
          setRoadCatalog({ status: "ready", roads });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRoadCatalog({ status: "error" });
        }
      });

    return () => {
      controller.abort();
    };
  }, [attempt]);

  const retryRoads = useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  return {
    roadCatalog,
    retryRoads,
  };
}
