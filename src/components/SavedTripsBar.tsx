"use client";

import { useEffect, useId, useMemo, useRef } from "react";
import { useI18n } from "@/i18n/provider";
import { ensureValidDeparture } from "@/lib/departure-time";
import { normalizeAutobahnId } from "@/lib/domain";
import {
  getCorridorIdentityKey,
  getTripIdentityKey,
  isDistinctTripEndpoints,
  type SavedEntry,
} from "@/lib/saved-trips";
import {
  mapCorridorApiError,
  mapTripApiError,
  submitCorridorPlan,
  submitTripPlan,
} from "@/lib/trip-api";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { AppShellController } from "./AppShell";
import { useSavedTrips } from "./useSavedTrips";

export interface SavedTripsBarProps {
  readonly controller: AppShellController;
}

type ActiveSaveCandidate =
  | {
      readonly kind: "trip";
      readonly id: string;
      readonly origin: PlaceSuggestion;
      readonly destination: PlaceSuggestion;
    }
  | {
      readonly kind: "corridor";
      readonly id: string;
      readonly roadId: string;
    };

export function SavedTripsBar({ controller }: SavedTripsBarProps) {
  const { dictionary, t } = useI18n();
  const headingId = useId();
  const { entries, isSaved, saveTrip, saveCorridor, removeEntry } = useSavedTrips();
  const dictionaryRef = useRef(dictionary);

  useEffect(() => {
    dictionaryRef.current = dictionary;
  }, [dictionary]);

  const {
    mode,
    setMode,
    vehicleType,
    setVehicleType,
    departureValue,
    setDepartureValue,
    tripDraft,
    setTripDraft,
    corridorDraft,
    setCorridorDraft,
    roadCatalog,
    clearValidationErrors,
    runPlanRequest,
  } = controller;

  const activeSaveCandidate = useMemo<ActiveSaveCandidate | null>(() => {
    if (mode === "trip") {
      const { originSuggestion, destinationSuggestion } = tripDraft;
      if (
        originSuggestion === null ||
        destinationSuggestion === null ||
        !isDistinctTripEndpoints(originSuggestion, destinationSuggestion)
      ) {
        return null;
      }

      return {
        kind: "trip",
        id: getTripIdentityKey(originSuggestion, destinationSuggestion, vehicleType),
        origin: originSuggestion,
        destination: destinationSuggestion,
      };
    }

    const normalizedRoadId = normalizeAutobahnId(corridorDraft.roadId);
    if (normalizedRoadId === undefined) {
      return null;
    }
    if (roadCatalog.status === "ready" && !roadCatalog.roads.includes(normalizedRoadId)) {
      return null;
    }

    const corridorKey = getCorridorIdentityKey(normalizedRoadId, vehicleType);
    if (corridorKey === undefined) {
      return null;
    }

    return {
      kind: "corridor",
      id: corridorKey,
      roadId: normalizedRoadId,
    };
  }, [mode, tripDraft, corridorDraft.roadId, roadCatalog, vehicleType]);

  const isCurrentSaved = activeSaveCandidate !== null && isSaved(activeSaveCandidate.id);

  const handleSaveCurrent = () => {
    if (activeSaveCandidate === null || isCurrentSaved) {
      return;
    }

    if (activeSaveCandidate.kind === "trip") {
      saveTrip(activeSaveCandidate.origin, activeSaveCandidate.destination, vehicleType);
    } else {
      saveCorridor(activeSaveCandidate.roadId, vehicleType);
    }
  };

  const handleReload = (entry: SavedEntry) => {
    clearValidationErrors();

    const resolvedDeparture = ensureValidDeparture(departureValue);
    if (resolvedDeparture.updated) {
      setDepartureValue(resolvedDeparture.localValue);
    }

    setVehicleType(entry.vehicleType);

    if (entry.kind === "trip") {
      setMode("trip");
      setTripDraft({
        originText: entry.origin.label,
        originSuggestion: entry.origin,
        destinationText: entry.destination.label,
        destinationSuggestion: entry.destination,
      });

      void runPlanRequest(
        "trip",
        (signal) =>
          submitTripPlan(
            {
              origin: entry.origin.point,
              destination: entry.destination.point,
              departureIso: resolvedDeparture.iso,
              vehicleType: entry.vehicleType,
            },
            signal,
          ),
        {
          formatError: (error) => mapTripApiError(error, dictionaryRef.current.tripForm.errors),
        },
      );
      return;
    }

    setMode("corridor");
    setCorridorDraft({ roadId: entry.roadId });

    void runPlanRequest(
      "corridor",
      (signal) =>
        submitCorridorPlan(
          entry.roadId,
          { departureIso: resolvedDeparture.iso, vehicleType: entry.vehicleType },
          signal,
        ),
      {
        formatError: (error) =>
          mapCorridorApiError(error, dictionaryRef.current.corridorForm.errors),
      },
    );
  };

  const savePillLabel =
    activeSaveCandidate === null
      ? ""
      : isCurrentSaved
        ? t("savedTrips.saved")
        : activeSaveCandidate.kind === "trip"
          ? t("savedTrips.saveTrip")
          : t("savedTrips.saveCorridor");

  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-card border border-surface-pressed bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} className="font-display text-sm font-bold text-ink">
          {t("savedTrips.heading")}
        </h2>

        {activeSaveCandidate !== null ? (
          <button
            type="button"
            aria-pressed={isCurrentSaved}
            onClick={handleSaveCurrent}
            className={`inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-pill px-4 text-xs font-medium transition-colors ${
              isCurrentSaved
                ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                : "bg-surface-soft text-ink hover:bg-surface-pressed"
            }`}
          >
            {savePillLabel}
          </button>
        ) : null}
      </div>

      {entries.length === 0 ? (
        <p className="text-xs leading-5 text-ink-body">{t("savedTrips.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {entries.map((entry) => {
            const vehicleLabel = dictionary.fuelTypes[entry.vehicleType];
            const reloadAriaLabel =
              entry.kind === "trip"
                ? t("savedTrips.reloadTripLabel", {
                    origin: entry.origin.label,
                    destination: entry.destination.label,
                    vehicle: vehicleLabel,
                  })
                : t("savedTrips.reloadCorridorLabel", {
                    roadId: entry.roadId,
                    vehicle: vehicleLabel,
                  });
            const removeAriaLabel =
              entry.kind === "trip"
                ? t("savedTrips.removeTripLabel", {
                    origin: entry.origin.label,
                    destination: entry.destination.label,
                    vehicle: vehicleLabel,
                  })
                : t("savedTrips.removeCorridorLabel", {
                    roadId: entry.roadId,
                    vehicle: vehicleLabel,
                  });

            return (
              <li key={entry.id} className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={reloadAriaLabel}
                  onClick={() => handleReload(entry)}
                  className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-pill bg-surface-soft px-3.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-surface-pressed"
                >
                  <span
                    className={`min-w-0 truncate ${entry.kind === "corridor" ? "tabular-nums" : ""}`}
                  >
                    {entry.kind === "trip"
                      ? `${entry.origin.label} → ${entry.destination.label}`
                      : entry.roadId}
                  </span>
                  <span className="tabular-nums shrink-0 rounded-pill bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-body">
                    {vehicleLabel}
                  </span>
                </button>

                <button
                  type="button"
                  aria-label={removeAriaLabel}
                  onClick={() => removeEntry(entry.id)}
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-pill bg-surface-soft text-ink-body transition-colors hover:bg-surface-pressed hover:text-ink"
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
