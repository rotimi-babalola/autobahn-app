"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import { normalizeAutobahnId } from "@/lib/domain";
import { mapCorridorApiError, submitCorridorPlan } from "@/lib/trip-api";
import type { AppShellController } from "./AppShell";
import { DeparturePicker } from "./DeparturePicker";
import { VehicleSelector } from "./VehicleSelector";

export interface CorridorPickerProps {
  readonly controller: AppShellController;
}

const MAJOR_AUTOBAHN_IDS = ["A1", "A2", "A3", "A5", "A7", "A9"] as const;
const EMPTY_ROADS: readonly string[] = [];

type RoadValidationKey = "roadRequired";
type DepartureValidationKey = "departureRequired";

interface CorridorValidationErrors {
  readonly road?: RoadValidationKey;
  readonly departure?: DepartureValidationKey;
}

const EMPTY_CORRIDOR_VALIDATION_ERRORS: CorridorValidationErrors = {};

export function CorridorPicker({ controller }: CorridorPickerProps) {
  const { dictionary, t } = useI18n();
  const baseId = useId();
  const roadSelectId = `${baseId}-road`;
  const roadErrorId = `${baseId}-road-error`;
  const quickPicksHeadingId = `${baseId}-quick-picks`;
  const departureInputId = `${baseId}-departure`;
  const departureErrorId = `${baseId}-departure-error`;

  const [validationState, setValidationState] = useState<{
    readonly resetToken: number;
    readonly errors: CorridorValidationErrors;
  }>({ resetToken: controller.validationResetCount, errors: EMPTY_CORRIDOR_VALIDATION_ERRORS });
  const dictionaryRef = useRef(dictionary);

  useEffect(() => {
    dictionaryRef.current = dictionary;
  }, [dictionary]);

  const {
    corridorDraft,
    setCorridorDraft,
    roadCatalog,
    retryRoads,
    departureValue,
    setDepartureValue,
    vehicleType,
    setVehicleType,
    validationResetCount,
    requestState,
    runPlanRequest,
  } = controller;

  const validationErrors =
    validationState.resetToken === validationResetCount
      ? validationState.errors
      : EMPTY_CORRIDOR_VALIDATION_ERRORS;

  const setValidationErrors = useCallback(
    (
      next:
        CorridorValidationErrors | ((prev: CorridorValidationErrors) => CorridorValidationErrors),
    ) => {
      setValidationState((current) => {
        const base =
          current.resetToken === validationResetCount
            ? current.errors
            : EMPTY_CORRIDOR_VALIDATION_ERRORS;
        const resolved = typeof next === "function" ? next(base) : next;
        if (current.resetToken === validationResetCount && resolved === base) {
          return current;
        }
        return { resetToken: validationResetCount, errors: resolved };
      });
    },
    [validationResetCount],
  );

  const roads = roadCatalog.status === "ready" ? roadCatalog.roads : EMPTY_ROADS;
  const roadSet = useMemo(() => new Set(roads), [roads]);
  const quickPickRoads = useMemo(
    () => MAJOR_AUTOBAHN_IDS.filter((id) => roadSet.has(id)),
    [roadSet],
  );

  const normalizedDraftRoad = normalizeAutobahnId(corridorDraft.roadId);
  const selectedRoadId =
    normalizedDraftRoad !== undefined && roadSet.has(normalizedDraftRoad)
      ? normalizedDraftRoad
      : undefined;

  const isSelectDisabled = roadCatalog.status !== "ready" || roads.length === 0;
  const isCorridorSubmitting =
    requestState.status === "loading" && requestState.requestMode === "corridor";

  const roadError =
    validationErrors.road && selectedRoadId === undefined ? validationErrors.road : undefined;
  const departureError =
    validationErrors.departure && localDateTimeToIso(departureValue) === null
      ? validationErrors.departure
      : undefined;

  const handleRoadChange = useCallback(
    (nextRoadId: string) => {
      setCorridorDraft({ roadId: nextRoadId });
      setValidationErrors((prev) => (prev.road ? { departure: prev.departure } : prev));
    },
    [setCorridorDraft, setValidationErrors],
  );

  const handleRetryRoads = useCallback(() => {
    setValidationErrors((prev) => (prev.road ? { departure: prev.departure } : prev));
    retryRoads();
  }, [retryRoads, setValidationErrors]);

  const handleDepartureChange = useCallback(
    (nextValue: string) => {
      setDepartureValue(nextValue);
      setValidationErrors((prev) => (prev.departure ? { road: prev.road } : prev));
    },
    [setDepartureValue, setValidationErrors],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const departureIso = localDateTimeToIso(departureValue);
    if (selectedRoadId === undefined || departureIso === null) {
      setValidationErrors({
        road: selectedRoadId === undefined ? "roadRequired" : undefined,
        departure: departureIso === null ? "departureRequired" : undefined,
      });
      return;
    }

    setValidationErrors({});
    void runPlanRequest(
      "corridor",
      (signal) => submitCorridorPlan(selectedRoadId, { departureIso, vehicleType }, signal),
      {
        formatError: (error) =>
          mapCorridorApiError(error, dictionaryRef.current.corridorForm.errors),
      },
    );
  };

  return (
    <div className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-4">
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={roadSelectId} className="text-xs font-medium text-ink-body">
            {t("corridorForm.roadLabel")}
          </label>

          <div className="relative flex min-h-[44px] w-full items-center rounded-input bg-surface-subtle focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-uber-black">
            <select
              id={roadSelectId}
              value={selectedRoadId ?? ""}
              onChange={(event) => handleRoadChange(event.target.value)}
              disabled={isSelectDisabled}
              aria-invalid={roadError ? "true" : undefined}
              aria-describedby={roadError ? roadErrorId : undefined}
              className="tabular-nums min-h-[44px] w-full cursor-pointer appearance-none bg-transparent py-2 pr-10 pl-3.5 text-sm font-medium text-ink focus:outline-none disabled:cursor-not-allowed disabled:text-ink-body"
            >
              <option value="">{t("corridorForm.roadPlaceholder")}</option>
              {roads.map((roadId) => (
                <option key={roadId} value={roadId}>
                  {roadId}
                </option>
              ))}
            </select>

            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className={`pointer-events-none absolute right-3.5 ${
                isSelectDisabled ? "text-ink-body" : "text-ink"
              }`}
            >
              <path
                d="M4 6L8 10L12 6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          {roadCatalog.status === "loading" ? (
            <p role="status" aria-live="polite" className="text-xs font-medium text-ink-body">
              {t("corridorForm.loadingRoads")}
            </p>
          ) : null}

          {roadCatalog.status === "ready" && roads.length === 0 ? (
            <p role="status" aria-live="polite" className="text-xs font-medium text-ink-body">
              {t("corridorForm.emptyRoads")}
            </p>
          ) : null}

          {roadCatalog.status === "error" ? (
            <div
              role="alert"
              className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-input border border-uber-black bg-surface-soft px-3.5 py-2.5"
            >
              <p className="text-xs font-medium text-ink">{t("corridorForm.roadsError")}</p>
              <button
                type="button"
                onClick={handleRetryRoads}
                className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center rounded-pill bg-uber-black px-4 text-xs font-medium text-canvas transition-colors hover:bg-uber-black-elevated"
              >
                {t("corridorForm.retryRoads")}
              </button>
            </div>
          ) : null}

          {roadError ? (
            <p id={roadErrorId} role="alert" className="text-xs font-medium text-ink">
              {dictionary.corridorForm.validation[roadError]}
            </p>
          ) : null}
        </div>

        {roadCatalog.status === "ready" && quickPickRoads.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p id={quickPicksHeadingId} className="text-xs font-medium text-ink-body">
              {t("corridorForm.quickPicksHeading")}
            </p>
            <div
              role="group"
              aria-labelledby={quickPicksHeadingId}
              className="flex flex-wrap gap-2"
            >
              {quickPickRoads.map((roadId) => {
                const isSelected = selectedRoadId === roadId;
                return (
                  <button
                    key={roadId}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleRoadChange(roadId)}
                    className={`tabular-nums inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill px-3.5 text-xs font-medium transition-colors ${
                      isSelected
                        ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                        : "bg-surface-soft text-ink hover:bg-surface-pressed"
                    }`}
                  >
                    {roadId}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <DeparturePicker
            id={departureInputId}
            value={departureValue}
            onChange={handleDepartureChange}
            invalid={Boolean(departureError)}
            errorId={departureErrorId}
          />

          {departureError ? (
            <p id={departureErrorId} role="alert" className="text-xs font-medium text-ink">
              {dictionary.tripForm.validation[departureError]}
            </p>
          ) : null}
        </div>

        <VehicleSelector value={vehicleType} onChange={setVehicleType} />

        <button
          type="submit"
          aria-busy={isCorridorSubmitting}
          className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-pill bg-uber-black px-5 py-3 text-base font-medium text-canvas transition-colors hover:bg-uber-black-elevated"
        >
          {isCorridorSubmitting ? t("corridorForm.submitting") : t("corridorForm.submit")}
        </button>
      </form>
    </div>
  );
}
