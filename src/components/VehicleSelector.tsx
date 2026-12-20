"use client";

import { memo, useRef, type KeyboardEvent } from "react";
import { useI18n } from "@/i18n/provider";
import { VEHICLE_FUEL_TYPES, type VehicleFuelType } from "@/lib/domain";

export interface VehicleSelectorProps {
  readonly value: VehicleFuelType;
  readonly onChange: (nextVehicle: VehicleFuelType) => void;
}

export const VehicleSelector = memo(function VehicleSelector({
  value,
  onChange,
}: VehicleSelectorProps) {
  const { dictionary, t } = useI18n();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectByIndex = (nextIndex: number) => {
    const nextFuel = VEHICLE_FUEL_TYPES[nextIndex];
    if (!nextFuel) {
      return;
    }
    onChange(nextFuel);
    buttonRefs.current[nextIndex]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        event.preventDefault();
        selectByIndex((currentIndex + 1) % VEHICLE_FUEL_TYPES.length);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        event.preventDefault();
        selectByIndex((currentIndex - 1 + VEHICLE_FUEL_TYPES.length) % VEHICLE_FUEL_TYPES.length);
        break;
      case "Home":
        event.preventDefault();
        selectByIndex(0);
        break;
      case "End":
        event.preventDefault();
        selectByIndex(VEHICLE_FUEL_TYPES.length - 1);
        break;
      default:
        break;
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p aria-hidden="true" className="text-xs font-medium text-ink-body">
        {t("tripForm.vehicleLabel")}
      </p>

      <div
        role="radiogroup"
        aria-label={t("tripForm.vehicleLabel")}
        className="flex flex-wrap gap-2"
      >
        {VEHICLE_FUEL_TYPES.map((fuelType, index) => {
          const isSelected = value === fuelType;
          return (
            <button
              key={fuelType}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onChange(fuelType)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-pill px-4 text-sm font-medium transition-colors ${
                isSelected
                  ? "bg-uber-black text-canvas hover:bg-uber-black-elevated focus-visible:ring-2 focus-visible:ring-canvas"
                  : "bg-surface-soft text-ink hover:bg-surface-pressed"
              }`}
            >
              {dictionary.fuelTypes[fuelType]}
            </button>
          );
        })}
      </div>
    </div>
  );
});
