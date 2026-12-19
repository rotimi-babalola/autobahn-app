"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAutobahnRoads } from "@/lib/trip-api";

export type AutobahnCatalogState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly roads: readonly string[] }
  | { readonly status: "error" };

const IDLE_CATALOG_STATE: AutobahnCatalogState = { status: "idle" };

export interface UseAutobahnCatalogResult {
  readonly roadCatalog: AutobahnCatalogState;
  readonly ensureRoadsLoaded: () => void;
  readonly retryRoads: () => void;
}

export function useAutobahnCatalog(): UseAutobahnCatalogResult {
  const [roadCatalog, setRoadCatalog] = useState<AutobahnCatalogState>(IDLE_CATALOG_STATE);
  const statusRef = useRef<AutobahnCatalogState["status"]>("idle");
  const abortControllerRef = useRef<AbortController | null>(null);

  const loadRoads = useCallback(() => {
    const previousController = abortControllerRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    if (previousController) {
      previousController.abort();
    }

    statusRef.current = "loading";
    setRoadCatalog({ status: "loading" });

    void fetchAutobahnRoads(controller.signal)
      .then((roads) => {
        if (abortControllerRef.current !== controller || controller.signal.aborted) {
          return;
        }
        abortControllerRef.current = null;
        statusRef.current = "ready";
        setRoadCatalog({ status: "ready", roads });
      })
      .catch(() => {
        if (abortControllerRef.current !== controller || controller.signal.aborted) {
          return;
        }
        abortControllerRef.current = null;
        statusRef.current = "error";
        setRoadCatalog({ status: "error" });
      });
  }, []);

  const ensureRoadsLoaded = useCallback(() => {
    if (statusRef.current !== "idle") {
      return;
    }
    loadRoads();
  }, [loadRoads]);

  const retryRoads = useCallback(() => {
    loadRoads();
  }, [loadRoads]);

  useEffect(() => {
    return () => {
      const activeController = abortControllerRef.current;
      abortControllerRef.current = null;
      if (activeController) {
        activeController.abort();
        if (statusRef.current === "loading") {
          statusRef.current = "idle";
        }
      }
    };
  }, []);

  return {
    roadCatalog,
    ensureRoadsLoaded,
    retryRoads,
  };
}
