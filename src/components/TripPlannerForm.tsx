"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { formatLocalDateTimeInput, localDateTimeToIso } from "@/lib/departure-time";
import { mapTripApiError, submitTripPlan } from "@/lib/trip-api";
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

type OriginValidationKey = "originRequired";
type DestinationValidationKey = "destinationRequired" | "sameOriginDestination";
type DepartureValidationKey = "departureRequired";

interface TripValidationErrors {
  readonly origin?: OriginValidationKey;
  readonly destination?: DestinationValidationKey;
  readonly departure?: DepartureValidationKey;
}

export function TripPlannerForm({ controller }: TripPlannerFormProps) {
  const { dictionary, t } = useI18n();
  const baseId = useId();
  const originInputId = `${baseId}-origin`;
  const destinationInputId = `${baseId}-destination`;
  const departureInputId = `${baseId}-departure`;
  const originErrorId = `${baseId}-origin-error`;
  const destinationErrorId = `${baseId}-destination-error`;
  const departureErrorId = `${baseId}-departure-error`;

  const [validationErrors, setValidationErrors] = useState<TripValidationErrors>({});
  const dictionaryRef = useRef(dictionary);
  dictionaryRef.current = dictionary;

  const {
    tripDraft,
    setTripDraft,
    departureValue,
    setDepartureValue,
    vehicleType,
    setVehicleType,
    requestState,
    runPlanRequest,
  } = controller;

  const isTripSubmitting = requestState.status === "loading" && requestState.requestMode === "trip";

  const clearOriginErrors = () => {
    setValidationErrors((prev) => {
      if (!prev.origin && prev.destination !== "sameOriginDestination") {
        return prev;
      }
      return {
        destination: prev.destination === "sameOriginDestination" ? undefined : prev.destination,
        departure: prev.departure,
      };
    });
  };

  const clearDestinationErrors = () => {
    setValidationErrors((prev) => {
      if (!prev.destination) {
        return prev;
      }
      return {
        origin: prev.origin,
        departure: prev.departure,
      };
    });
  };

  const clearDepartureError = () => {
    setValidationErrors((prev) => {
      if (!prev.departure) {
        return prev;
      }
      return {
        origin: prev.origin,
        destination: prev.destination,
      };
    });
  };

  const handleOriginInputChange = (nextValue: string) => {
    setTripDraft((prev) => ({
      ...prev,
      originText: nextValue,
      originSuggestion:
        prev.originSuggestion && nextValue === prev.originSuggestion.label
          ? prev.originSuggestion
          : null,
    }));
    clearOriginErrors();
  };

  const handleOriginSelect = (suggestion: PlaceSuggestion) => {
    setTripDraft((prev) => ({
      ...prev,
      originText: suggestion.label,
      originSuggestion: suggestion,
    }));
    clearOriginErrors();
  };

  const handleOriginClear = () => {
    setTripDraft((prev) => ({
      ...prev,
      originText: "",
      originSuggestion: null,
    }));
    clearOriginErrors();
  };

  const handleDestinationInputChange = (nextValue: string) => {
    setTripDraft((prev) => ({
      ...prev,
      destinationText: nextValue,
      destinationSuggestion:
        prev.destinationSuggestion && nextValue === prev.destinationSuggestion.label
          ? prev.destinationSuggestion
          : null,
    }));
    clearDestinationErrors();
  };

  const handleDestinationSelect = (suggestion: PlaceSuggestion) => {
    setTripDraft((prev) => ({
      ...prev,
      destinationText: suggestion.label,
      destinationSuggestion: suggestion,
    }));
    clearDestinationErrors();
  };

  const handleDestinationClear = () => {
    setTripDraft((prev) => ({
      ...prev,
      destinationText: "",
      destinationSuggestion: null,
    }));
    clearDestinationErrors();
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

  const handleDepartureChange = (nextValue: string) => {
    setDepartureValue(nextValue);
    clearDepartureError();
  };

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

    let departureIso = localDateTimeToIso(departureValue);
    if (departureIso === null) {
      const nowLocal = formatLocalDateTimeInput(new Date());
      setDepartureValue(nowLocal);
      departureIso = localDateTimeToIso(nowLocal) ?? new Date().toISOString();
    }

    dispatchTripRequest({
      origin: preset.origin.point,
      destination: preset.destination.point,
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
                onInputChange={handleOriginInputChange}
                onSelect={handleOriginSelect}
                onClear={handleOriginClear}
                invalid={Boolean(validationErrors.origin)}
                errorId={originErrorId}
              />

              <PlaceAutocomplete
                id={destinationInputId}
                label={t("tripForm.destinationLabel")}
                placeholder={t("tripForm.destinationPlaceholder")}
                value={tripDraft.destinationText}
                selectedSuggestion={tripDraft.destinationSuggestion}
                onInputChange={handleDestinationInputChange}
                onSelect={handleDestinationSelect}
                onClear={handleDestinationClear}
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
