"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { localDateTimeToIso } from "@/lib/departure-time";
import { buildLocalizedPath, stripLocaleFromPathname } from "@/lib/locale-routing";
import { isDistinctTripEndpoints } from "@/lib/saved-trips";
import { isSameSuggestionLabel } from "@/lib/trip-api";
import { FEATURED_ROUTE_PRESETS } from "@/lib/trip-presets";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { AppShellController } from "./AppShell";
import { DeparturePicker } from "./DeparturePicker";
import { LinkPendingIndicator } from "./LinkPendingIndicator";
import { PlaceAutocomplete } from "./PlaceAutocomplete";
import { VehicleSelector } from "./VehicleSelector";

export interface TripPlannerFormProps {
  readonly controller: AppShellController;
}

type EndpointField = "origin" | "destination";
type ValidationField = EndpointField | "departure";
type OriginValidationKey = "originRequired";
type DestinationValidationKey = "destinationRequired" | "sameOriginDestination";
type DepartureValidationKey = "departureRequired";

interface TripValidationErrors {
  readonly origin?: OriginValidationKey;
  readonly destination?: DestinationValidationKey;
  readonly departure?: DepartureValidationKey;
}

const EMPTY_TRIP_VALIDATION_ERRORS: TripValidationErrors = {};

export function TripPlannerForm({ controller }: TripPlannerFormProps) {
  const { locale, dictionary, t } = useI18n();
  const pathname = usePathname();
  const normalizedPathname = pathname !== null ? stripLocaleFromPathname(pathname) : "";
  const baseId = useId();
  const originInputId = `${baseId}-origin`;
  const destinationInputId = `${baseId}-destination`;
  const departureInputId = `${baseId}-departure`;
  const originErrorId = `${baseId}-origin-error`;
  const destinationErrorId = `${baseId}-destination-error`;
  const departureErrorId = `${baseId}-departure-error`;
  const presetsHeadingId = `${baseId}-presets`;

  const [validationErrors, setValidationErrors] = useState<TripValidationErrors>(
    EMPTY_TRIP_VALIDATION_ERRORS,
  );

  const {
    tripDraft,
    setTripDraft,
    departureValue,
    setDepartureValue,
    vehicleType,
    setVehicleType,
    subscribeValidationReset,
    requestState,
    submitTrip,
  } = controller;

  useEffect(
    () => subscribeValidationReset(() => setValidationErrors(EMPTY_TRIP_VALIDATION_ERRORS)),
    [subscribeValidationReset],
  );

  const isTripSubmitting = requestState.status === "loading" && requestState.requestMode === "trip";

  const clearFieldErrors = useCallback((field: ValidationField) => {
    setValidationErrors((prev) => {
      if (field === "origin") {
        if (!prev.origin && prev.destination !== "sameOriginDestination") {
          return prev;
        }
        return {
          destination: prev.destination === "sameOriginDestination" ? undefined : prev.destination,
          departure: prev.departure,
        };
      }
      if (field === "destination") {
        if (!prev.destination) {
          return prev;
        }
        return { origin: prev.origin, departure: prev.departure };
      }
      if (!prev.departure) {
        return prev;
      }
      return { origin: prev.origin, destination: prev.destination };
    });
  }, []);

  const updateEndpoint = (
    field: EndpointField,
    nextText: string,
    nextSuggestion: PlaceSuggestion | null,
  ) => {
    setTripDraft((prev) =>
      field === "origin"
        ? { ...prev, originText: nextText, originSuggestion: nextSuggestion }
        : { ...prev, destinationText: nextText, destinationSuggestion: nextSuggestion },
    );
    clearFieldErrors(field);
  };

  const handleEndpointInputChange = (field: EndpointField, nextValue: string) => {
    setTripDraft((prev) => {
      const currentSuggestion =
        field === "origin" ? prev.originSuggestion : prev.destinationSuggestion;
      const retainedSuggestion = isSameSuggestionLabel(nextValue, currentSuggestion)
        ? currentSuggestion
        : null;
      return field === "origin"
        ? { ...prev, originText: nextValue, originSuggestion: retainedSuggestion }
        : { ...prev, destinationText: nextValue, destinationSuggestion: retainedSuggestion };
    });
    clearFieldErrors(field);
  };

  const handleSwap = () => {
    setTripDraft((prev) => ({
      originText: prev.destinationText,
      originSuggestion: prev.destinationSuggestion,
      destinationText: prev.originText,
      destinationSuggestion: prev.originSuggestion,
    }));
    setValidationErrors((prev) => {
      if (!prev.origin && !prev.destination) {
        return prev;
      }
      return { departure: prev.departure };
    });
  };

  const handleDepartureChange = useCallback(
    (nextValue: string) => {
      setDepartureValue(nextValue);
      clearFieldErrors("departure");
    },
    [setDepartureValue, clearFieldErrors],
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextErrors: {
      origin?: OriginValidationKey;
      destination?: DestinationValidationKey;
      departure?: DepartureValidationKey;
    } = {};

    const { originSuggestion, destinationSuggestion } = tripDraft;
    if (!originSuggestion) {
      nextErrors.origin = "originRequired";
    }

    if (!destinationSuggestion) {
      nextErrors.destination = "destinationRequired";
    } else if (
      originSuggestion &&
      !isDistinctTripEndpoints(originSuggestion, destinationSuggestion)
    ) {
      nextErrors.destination = "sameOriginDestination";
    }

    const departureIso = localDateTimeToIso(departureValue);
    if (departureIso === null) {
      nextErrors.departure = "departureRequired";
    }

    if (
      nextErrors.origin ||
      nextErrors.destination ||
      nextErrors.departure ||
      !originSuggestion ||
      !destinationSuggestion ||
      departureIso === null
    ) {
      setValidationErrors(nextErrors);
      return;
    }

    setValidationErrors(EMPTY_TRIP_VALIDATION_ERRORS);
    void submitTrip({
      origin: originSuggestion.point,
      destination: destinationSuggestion.point,
      departureIso,
      vehicleType,
    });
  };

  return (
    <div className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-4">
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-stretch gap-2.5">
            {/* Uber vertical connector: solid #000000 circle -> 1px #4b4b4b hairline -> solid #000000 square */}
            <div aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center pb-4 pt-10">
              <span className="h-2.5 w-2.5 shrink-0 rounded-pill bg-uber-black" />
              <span className="my-1 w-px flex-1 bg-ink-hairline" />
              <span className="h-2.5 w-2.5 shrink-0 bg-uber-black" />
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <PlaceAutocomplete
                id={originInputId}
                label={t("tripForm.originLabel")}
                placeholder={t("tripForm.originPlaceholder")}
                value={tripDraft.originText}
                selectedSuggestion={tripDraft.originSuggestion}
                onInputChange={(nextValue) => handleEndpointInputChange("origin", nextValue)}
                onSelect={(suggestion) => updateEndpoint("origin", suggestion.label, suggestion)}
                onClear={() => updateEndpoint("origin", "", null)}
                invalid={Boolean(validationErrors.origin)}
                errorId={originErrorId}
              />

              <PlaceAutocomplete
                id={destinationInputId}
                label={t("tripForm.destinationLabel")}
                placeholder={t("tripForm.destinationPlaceholder")}
                value={tripDraft.destinationText}
                selectedSuggestion={tripDraft.destinationSuggestion}
                onInputChange={(nextValue) => handleEndpointInputChange("destination", nextValue)}
                onSelect={(suggestion) =>
                  updateEndpoint("destination", suggestion.label, suggestion)
                }
                onClear={() => updateEndpoint("destination", "", null)}
                invalid={Boolean(validationErrors.destination)}
                errorId={destinationErrorId}
              />
            </div>

            <div className="flex shrink-0 items-center">
              <button
                type="button"
                aria-label={t("tripForm.swapPoints")}
                onClick={handleSwap}
                className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill bg-surface-soft text-ink transition-colors hover:bg-surface-pressed"
              >
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 18 18"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M6 3V14M6 14L3.5 11.5M6 14L8.5 11.5M12 15V4M12 4L9.5 6.5M12 4L14.5 6.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>

          {validationErrors.origin ? (
            <p id={originErrorId} role="alert" className="text-xs font-medium text-ink">
              {dictionary.tripForm.validation[validationErrors.origin]}
            </p>
          ) : null}

          {validationErrors.destination ? (
            <p id={destinationErrorId} role="alert" className="text-xs font-medium text-ink">
              {dictionary.tripForm.validation[validationErrors.destination]}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <DeparturePicker
            id={departureInputId}
            value={departureValue}
            onChange={handleDepartureChange}
            invalid={Boolean(validationErrors.departure)}
            errorId={departureErrorId}
          />

          {validationErrors.departure ? (
            <p id={departureErrorId} role="alert" className="text-xs font-medium text-ink">
              {dictionary.tripForm.validation[validationErrors.departure]}
            </p>
          ) : null}
        </div>

        <VehicleSelector value={vehicleType} onChange={setVehicleType} />

        <button
          type="submit"
          aria-busy={isTripSubmitting}
          className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-pill bg-uber-black px-5 py-3 text-base font-medium text-canvas transition-colors hover:bg-uber-black-elevated"
        >
          {isTripSubmitting ? t("tripForm.submitting") : t("tripForm.submit")}
        </button>
      </form>

      <div className="flex flex-col gap-2 border-t border-surface-pressed pt-3">
        <p id={presetsHeadingId} className="text-xs font-medium text-ink-body">
          {t("tripForm.presetsHeading")}
        </p>
        <div role="group" aria-labelledby={presetsHeadingId} className="flex flex-wrap gap-2">
          {FEATURED_ROUTE_PRESETS.map((preset) => {
            const routeSubPath = `/route/${preset.slug}`;
            const isCurrentRoute = normalizedPathname === routeSubPath;
            return (
              <Link
                key={preset.slug}
                href={buildLocalizedPath(locale, routeSubPath)}
                prefetch={false}
                aria-current={isCurrentRoute ? "page" : undefined}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-pill px-3.5 text-xs font-medium transition-colors ${
                  isCurrentRoute
                    ? "bg-uber-black text-canvas hover:bg-uber-black-elevated"
                    : "bg-surface-soft text-ink hover:bg-surface-pressed"
                }`}
              >
                {dictionary.tripForm.presets[preset.id]}
                <LinkPendingIndicator />
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
