"use client";

import { useCallback, useEffect, useState } from "react";
import { normalizeUniqueRoadIds } from "@/lib/domain";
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

export function useAutobahnCatalog(
  enabled: boolean,
  initialRoads?: readonly string[],
): UseAutobahnCatalogResult {
  const [roadCatalog, setRoadCatalog] = useState<AutobahnCatalogState>(() => {
    const normalized = initialRoads ? normalizeUniqueRoadIds(initialRoads) : [];
    return normalized.length > 0 ? { status: "ready", roads: normalized } : IDLE_CATALOG_STATE;
  });
  const [attempt, setAttempt] = useState(() => (enabled && roadCatalog.status === "idle" ? 1 : 0));

  if (enabled && attempt === 0 && roadCatalog.status === "idle") {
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
