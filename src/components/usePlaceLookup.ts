"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchPlaceSuggestions,
  GEOCODE_DEBOUNCE_MS,
  MAX_GEOCODE_QUERY_LENGTH,
  MIN_GEOCODE_QUERY_LENGTH,
} from "@/lib/trip-api";
import type { GeocodeLanguage, PlaceSuggestion } from "@/modules/route-engine/types";

export type DropdownState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "empty" }
  | { readonly status: "error" }
  | {
      readonly status: "results";
      readonly open: boolean;
      readonly suggestions: readonly PlaceSuggestion[];
      readonly activeIndex: number;
      readonly resultsId: number;
    };

export const IDLE_DROPDOWN_STATE: DropdownState = { status: "idle" };

export interface UsePlaceLookupOptions {
  readonly locale: GeocodeLanguage;
  readonly debounceMs?: number;
}

export interface UsePlaceLookupResult {
  readonly dropdown: DropdownState;
  readonly scheduleLookup: (rawQuery: string) => void;
  readonly resetLookup: () => void;
  readonly closeDropdown: () => void;
  readonly highlightIndex: (index: number) => void;
  readonly moveHighlight: (direction: "next" | "prev") => void;
  readonly consumeResults: (resultsId: number) => boolean;
}

export function usePlaceLookup({
  locale,
  debounceMs = GEOCODE_DEBOUNCE_MS,
}: UsePlaceLookupOptions): UsePlaceLookupResult {
  const [dropdown, setDropdown] = useState<DropdownState>(IDLE_DROPDOWN_STATE);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const consumedResultsIdRef = useRef(-1);
  const localeRef = useRef(locale);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const cancelPendingLookup = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current !== null) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    requestSeqRef.current += 1;
  }, []);

  const resetLookup = useCallback(() => {
    cancelPendingLookup();
    setDropdown((prev) => (prev === IDLE_DROPDOWN_STATE ? prev : IDLE_DROPDOWN_STATE));
  }, [cancelPendingLookup]);

  const closeDropdown = useCallback(() => {
    cancelPendingLookup();
    setDropdown((prev) => {
      if (prev.status === "results") {
        return prev.open || prev.activeIndex !== -1
          ? { ...prev, open: false, activeIndex: -1 }
          : prev;
      }
      return prev === IDLE_DROPDOWN_STATE ? prev : IDLE_DROPDOWN_STATE;
    });
  }, [cancelPendingLookup]);

  const scheduleLookup = useCallback(
    (rawQuery: string) => {
      cancelPendingLookup();

      const trimmed = rawQuery.trim();
      if (trimmed.length < MIN_GEOCODE_QUERY_LENGTH || trimmed.length > MAX_GEOCODE_QUERY_LENGTH) {
        setDropdown((prev) => (prev === IDLE_DROPDOWN_STATE ? prev : IDLE_DROPDOWN_STATE));
        return;
      }

      const scheduledSeq = requestSeqRef.current;

      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        if (scheduledSeq !== requestSeqRef.current) {
          return;
        }

        const activeSeq = ++requestSeqRef.current;
        const controller = new AbortController();
        abortControllerRef.current = controller;

        setDropdown({ status: "loading" });

        void fetchPlaceSuggestions(trimmed, localeRef.current, controller.signal)
          .then((results) => {
            if (activeSeq !== requestSeqRef.current || controller.signal.aborted) {
              return;
            }
            abortControllerRef.current = null;
            if (results.length === 0) {
              setDropdown({ status: "empty" });
              return;
            }
            setDropdown({
              status: "results",
              open: true,
              suggestions: results,
              activeIndex: -1,
              resultsId: activeSeq,
            });
          })
          .catch(() => {
            if (activeSeq !== requestSeqRef.current || controller.signal.aborted) {
              return;
            }
            abortControllerRef.current = null;
            setDropdown({ status: "error" });
          });
      }, debounceMs);
    },
    [cancelPendingLookup, debounceMs],
  );

  const highlightIndex = useCallback((index: number) => {
    setDropdown((prev) =>
      prev.status === "results" && prev.open && prev.activeIndex !== index
        ? { ...prev, activeIndex: index }
        : prev,
    );
  }, []);

  const moveHighlight = useCallback((direction: "next" | "prev") => {
    setDropdown((prev) => {
      if (prev.status !== "results" || prev.suggestions.length === 0) {
        return prev;
      }
      const count = prev.suggestions.length;
      if (!prev.open) {
        return {
          ...prev,
          open: true,
          activeIndex: direction === "next" ? 0 : count - 1,
        };
      }
      const nextIndex =
        direction === "next"
          ? (prev.activeIndex + 1) % count
          : prev.activeIndex <= 0
            ? count - 1
            : prev.activeIndex - 1;
      return { ...prev, activeIndex: nextIndex };
    });
  }, []);

  const consumeResults = useCallback((resultsId: number): boolean => {
    if (consumedResultsIdRef.current === resultsId) {
      return false;
    }
    consumedResultsIdRef.current = resultsId;
    return true;
  }, []);

  useEffect(() => {
    return () => {
      cancelPendingLookup();
    };
  }, [cancelPendingLookup]);

  return {
    dropdown,
    scheduleLookup,
    resetLookup,
    closeDropdown,
    highlightIndex,
    moveHighlight,
    consumeResults,
  };
}
