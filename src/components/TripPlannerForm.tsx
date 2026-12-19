"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { ensureValidDeparture, localDateTimeToIso } from "@/lib/departure-time";
import { isSameSuggestionLabel, mapTripApiError, submitTripPlan } from "@/lib/trip-api";
import { GERMAN_ROUTE_PRESETS, type TripRoutePreset } from "@/lib/trip-presets";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import type { TripPlanRequest } from "@/types/trip-plan";
import type { AppShellController } from "./AppShell";
import { DeparturePicker } from "./DeparturePicker";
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
  const { dictionary, t } = useI18n();
  const baseId = useId();
  const originInputId = `${baseId}-origin`;
  const destinationInputId = `${baseId}-destination`;
  const departureInputId = `${baseId}-departure`;
  const originErrorId = `${baseId}-origin-error`;
  const destinationErrorId = `${baseId}-destination-error`;
  const departureErrorId = `${baseId}-departure-error`;

  const [validationState, setValidationState] = useState<{
    readonly resetToken: number;
    readonly errors: TripValidationErrors;
  }>({ resetToken: controller.validationResetCount, errors: EMPTY_TRIP_VALIDATION_ERRORS });
  const dictionaryRef = useRef(dictionary);

  useEffect(() => {
    dictionaryRef.current = dictionary;
  }, [dictionary]);

  const {
    tripDraft,
    setTripDraft,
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
      : EMPTY_TRIP_VALIDATION_ERRORS;

  const setValidationErrors = useCallback(
    (next: TripValidationErrors | ((prev: TripValidationErrors) => TripValidationErrors)) => {
      setValidationState((current) => {
        const base =
          current.resetToken === validationResetCount
            ? current.errors
            : EMPTY_TRIP_VALIDATION_ERRORS;
        const resolved = typeof next === "function" ? next(base) : next;
        if (current.resetToken === validationResetCount && resolved === base) {
          return current;
        }
        return { resetToken: validationResetCount, errors: resolved };
      });
    },
    [validationResetCount],
  );

  const isTripSubmitting = requestState.status === "loading" && requestState.requestMode === "trip";

  const clearFieldErrors = useCallback(
    (field: ValidationField) => {
      setValidationErrors((prev) => {
        if (field === "origin") {
          if (!prev.origin && prev.destination !== "sameOriginDestination") {
            return prev;
          }
          return {
            destination:
              prev.destination === "sameOriginDestination" ? undefined : prev.destination,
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
    },
    [setValidationErrors],
  );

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

  const dispatchTripRequest = (payload: TripPlanRequest) => {
    void runPlanRequest("trip", (signal) => submitTripPlan(payload, signal), {
      formatError: (error) => mapTripApiError(error, dictionaryRef.current.tripForm.errors),
    });
  };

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
      originSuggestion.point.lat === destinationSuggestion.point.lat &&
      originSuggestion.point.lon === destinationSuggestion.point.lon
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

    setValidationErrors({});
    dispatchTripRequest({
      origin: originSuggestion.point,
      destination: destinationSuggestion.point,
      departureIso,
      vehicleType,
    });
  };

  const handlePresetClick = (preset: TripRoutePreset) => {
    setValidationErrors({});
    setTripDraft({
      originText: preset.origin.label,
      originSuggestion: preset.origin,
      destinationText: preset.destination.label,
      destinationSuggestion: preset.destination,
    });

    const resolvedDeparture = ensureValidDeparture(departureValue);
    if (resolvedDeparture.updated) {
      setDepartureValue(resolvedDeparture.localValue);
    }

    dispatchTripRequest({
      origin: preset.origin.point,
      destination: preset.destination.point,
      departureIso: resolvedDeparture.iso,
      vehicleType,
    });
  };

  return (
    <div className="flex flex-col gap-4 rounded-card border border-surface-pressed bg-canvas p-4">
      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-stretch gap-2.5">
            {/* Uber vertical connector: solid #000000 circle -> 1px #4b4b4b hairline -> solid #000000 square */}
            <div aria-hidden="true" className="flex w-3 shrink-0 flex-col items-center py-[18px]">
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
        <p className="text-xs font-medium text-ink-body">{t("tripForm.presetsHeading")}</p>
        <div className="flex flex-wrap gap-2">
          {GERMAN_ROUTE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetClick(preset)}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-pill bg-surface-soft px-3.5 text-xs font-medium text-ink transition-colors hover:bg-surface-pressed"
            >
              {dictionary.tripForm.presets[preset.id]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
