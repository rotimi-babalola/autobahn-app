"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import { MAJOR_AUTOBAHN_IDS, normalizeAutobahnId, toAutobahnSlug } from "@/lib/domain";
import { buildLocalizedPath, stripLocaleFromPathname } from "@/lib/locale-routing";
import type { AppShellController } from "./AppShell";
import { DeparturePicker } from "./DeparturePicker";
import { OnDemandLink } from "./OnDemandLink";
import { VehicleSelector } from "./VehicleSelector";

export interface CorridorPickerProps {
  readonly controller: AppShellController;
}

const EMPTY_ROADS: readonly string[] = [];

type RoadValidationKey = "roadRequired";
type DepartureValidationKey = "departureRequired";

interface CorridorValidationErrors {
  readonly road?: RoadValidationKey;
  readonly departure?: DepartureValidationKey;
}

const EMPTY_CORRIDOR_VALIDATION_ERRORS: CorridorValidationErrors = {};

export function CorridorPicker({ controller }: CorridorPickerProps) {
  const { locale, dictionary, t } = useI18n();
  const pathname = usePathname();
  const normalizedPathname = pathname !== null ? stripLocaleFromPathname(pathname) : "";
  const baseId = useId();
  const roadSelectId = `${baseId}-road`;
  const roadErrorId = `${baseId}-road-error`;
  const quickPicksHeadingId = `${baseId}-quick-picks`;
  const departureInputId = `${baseId}-departure`;
  const departureErrorId = `${baseId}-departure-error`;

  const [validationErrors, setValidationErrors] = useState<CorridorValidationErrors>(
    EMPTY_CORRIDOR_VALIDATION_ERRORS,
  );

  const {
    corridorDraft,
    setCorridorDraft,
    roadCatalog,
    retryRoads,
    departureValue,
    setDepartureValue,
    vehicleType,
    setVehicleType,
    subscribeValidationReset,
    requestState,
    submitCorridor,
  } = controller;

  useEffect(
    () => subscribeValidationReset(() => setValidationErrors(EMPTY_CORRIDOR_VALIDATION_ERRORS)),
    [subscribeValidationReset],
  );

  const roads = roadCatalog.status === "ready" ? roadCatalog.roads : EMPTY_ROADS;
  const roadSet = useMemo(() => new Set(roads), [roads]);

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
    [setCorridorDraft],
  );

  const handleRetryRoads = useCallback(() => {
    setValidationErrors((prev) => (prev.road ? { departure: prev.departure } : prev));
    retryRoads();
  }, [retryRoads]);

  const handleDepartureChange = useCallback(
    (nextValue: string) => {
      setDepartureValue(nextValue);
      setValidationErrors((prev) => (prev.departure ? { road: prev.road } : prev));
    },
    [setDepartureValue],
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

    setValidationErrors(EMPTY_CORRIDOR_VALIDATION_ERRORS);
    void submitCorridor(selectedRoadId, { departureIso, vehicleType });
  };

  return (
    <div className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-4">
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={roadSelectId} className="text-xs font-medium text-ink-body">
            {t("corridorForm.roadLabel")}
          </label>

          <div className="relative flex min-h-[44px] w-full items-center">
            <select
              id={roadSelectId}
              value={selectedRoadId ?? ""}
              onChange={(event) => handleRoadChange(event.target.value)}
              disabled={isSelectDisabled}
              aria-invalid={roadError ? "true" : undefined}
              aria-describedby={roadError ? roadErrorId : undefined}
              className="tabular-nums min-h-[44px] w-full cursor-pointer appearance-none rounded-input bg-surface-subtle py-2 pr-10 pl-3.5 text-sm font-medium text-ink disabled:cursor-not-allowed disabled:text-ink-body"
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
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-pill bg-uber-black px-4 text-xs font-medium text-canvas transition-colors hover:bg-uber-black-elevated"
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

        <div className="flex flex-col gap-2">
          <p id={quickPicksHeadingId} className="text-xs font-medium text-ink-body">
            {t("corridorForm.quickPicksHeading")}
          </p>
          <div role="group" aria-labelledby={quickPicksHeadingId} className="flex flex-wrap gap-2">
            {MAJOR_AUTOBAHN_IDS.map((roadId) => {
              const corridorSubPath = `/autobahn/${toAutobahnSlug(roadId)}`;
              const isCurrentCorridor = normalizedPathname === corridorSubPath;
              return (
                <OnDemandLink
                  key={roadId}
                  href={buildLocalizedPath(locale, corridorSubPath)}
                  aria-current={isCurrentCorridor ? "page" : undefined}
                  className={`tabular-nums inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-pill px-3.5 text-xs font-medium transition-colors ${
                    isCurrentCorridor
                      ? "bg-uber-black text-canvas hover:bg-uber-black-elevated has-[[data-link-pending=true]]:bg-uber-black-elevated"
                      : "bg-surface-soft text-ink hover:bg-surface-pressed has-[[data-link-pending=true]]:bg-surface-pressed"
                  }`}
                >
                  {roadId}
                </OnDemandLink>
              );
            })}
          </div>
          <Link
            href={buildLocalizedPath(locale, "/autobahn")}
            className="inline-flex min-h-[44px] min-w-[44px] w-full items-center justify-center rounded-pill border border-surface-pressed bg-canvas px-4 text-xs font-medium text-ink transition-colors hover:border-uber-black hover:bg-surface-soft"
          >
            {t("corridorForm.browseAllAutobahnen")}
          </Link>
        </div>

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
