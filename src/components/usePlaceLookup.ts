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
  | {
      readonly status: "loading";
      readonly query: string;
      readonly locale: GeocodeLanguage;
    }
  | {
      readonly status: "empty";
      readonly query: string;
      readonly locale: GeocodeLanguage;
    }
  | {
      readonly status: "error";
      readonly query: string;
      readonly locale: GeocodeLanguage;
    }
  | {
      readonly status: "results";
      readonly query: string;
      readonly locale: GeocodeLanguage;
      readonly open: boolean;
      readonly suggestions: readonly PlaceSuggestion[];
      readonly activeIndex: number;
    };

export const IDLE_DROPDOWN_STATE: DropdownState = { status: "idle" };

export interface UsePlaceLookupOptions {
  readonly value: string;
  readonly locale: GeocodeLanguage;
  readonly isSelectionMatched: boolean;
  readonly debounceMs?: number;
}

export interface UsePlaceLookupResult {
  readonly dropdown: DropdownState;
  readonly scheduleLookup: (rawQuery: string) => void;
  readonly resetLookup: () => void;
  readonly closeDropdown: () => void;
  readonly highlightIndex: (index: number) => void;
  readonly moveHighlight: (direction: "next" | "prev") => void;
}

export function usePlaceLookup({
  value,
  locale,
  isSelectionMatched,
  debounceMs = GEOCODE_DEBOUNCE_MS,
}: UsePlaceLookupOptions): UsePlaceLookupResult {
  const [dropdown, setDropdown] = useState<DropdownState>(IDLE_DROPDOWN_STATE);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingTargetRef = useRef<{
    readonly query: string;
    readonly locale: GeocodeLanguage;
  } | null>(null);
  const requestSeqRef = useRef(0);

  const cancelPendingLookup = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (abortControllerRef.current !== null) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    pendingTargetRef.current = null;
    requestSeqRef.current += 1;
  }, []);

  // Cancel stale timers/fetches and tidy state when value, locale, or selection changes externally.
  useEffect(() => {
    const target = pendingTargetRef.current;
    const matchesPending = target !== null && target.query === value && target.locale === locale;

    if (isSelectionMatched || !matchesPending) {
      cancelPendingLookup();
    }

    setDropdown((prev) => {
      if (prev.status === "idle") {
        return prev;
      }
      if (isSelectionMatched || prev.query !== value || prev.locale !== locale) {
        return IDLE_DROPDOWN_STATE;
      }
      return prev;
    });
  }, [value, locale, isSelectionMatched, cancelPendingLookup]);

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
      pendingTargetRef.current = { query: rawQuery, locale };

      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        if (scheduledSeq !== requestSeqRef.current) {
          return;
        }

        const activeSeq = ++requestSeqRef.current;
        const controller = new AbortController();
        abortControllerRef.current = controller;

        setDropdown({ status: "loading", query: rawQuery, locale });

        void fetchPlaceSuggestions(trimmed, locale, controller.signal)
          .then((results) => {
            if (activeSeq !== requestSeqRef.current || controller.signal.aborted) {
              return;
            }
            abortControllerRef.current = null;
            pendingTargetRef.current = null;
            if (results.length === 0) {
              setDropdown({ status: "empty", query: rawQuery, locale });
              return;
            }
            setDropdown({
              status: "results",
              query: rawQuery,
              locale,
              open: true,
              suggestions: results,
              activeIndex: -1,
            });
          })
          .catch(() => {
            if (activeSeq !== requestSeqRef.current || controller.signal.aborted) {
              return;
            }
            abortControllerRef.current = null;
            pendingTargetRef.current = null;
            setDropdown({ status: "error", query: rawQuery, locale });
          });
      }, debounceMs);
    },
    [cancelPendingLookup, debounceMs, locale],
  );

  const highlightIndex = useCallback(
    (index: number) => {
      setDropdown((prev) =>
        prev.status === "results" &&
        prev.open &&
        prev.query === value &&
        prev.locale === locale &&
        !isSelectionMatched &&
        prev.activeIndex !== index
          ? { ...prev, activeIndex: index }
          : prev,
      );
    },
    [value, locale, isSelectionMatched],
  );

  const moveHighlight = useCallback(
    (direction: "next" | "prev") => {
      setDropdown((prev) => {
        if (
          prev.status !== "results" ||
          prev.suggestions.length === 0 ||
          prev.query !== value ||
          prev.locale !== locale ||
          isSelectionMatched
        ) {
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
    },
    [value, locale, isSelectionMatched],
  );

  useEffect(() => {
    return () => {
      cancelPendingLookup();
    };
  }, [cancelPendingLookup]);

  const activeDropdown: DropdownState =
    isSelectionMatched ||
    (dropdown.status !== "idle" && (dropdown.query !== value || dropdown.locale !== locale))
      ? IDLE_DROPDOWN_STATE
      : dropdown;

  return {
    dropdown: activeDropdown,
    scheduleLookup,
    resetLookup,
    closeDropdown,
    highlightIndex,
    moveHighlight,
  };
}
