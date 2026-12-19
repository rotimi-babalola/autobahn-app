"use client";

import {
  useCallback,
  useEffect,
  useRef,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { useI18n } from "@/i18n/provider";
import { GEOCODE_DEBOUNCE_MS, isSameSuggestionLabel } from "@/lib/trip-api";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import { usePlaceLookup } from "./usePlaceLookup";

export interface PlaceAutocompleteProps {
  readonly id: string;
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly selectedSuggestion: PlaceSuggestion | null;
  readonly onInputChange: (nextValue: string) => void;
  readonly onSelect: (suggestion: PlaceSuggestion) => void;
  readonly onClear: () => void;
  readonly invalid?: boolean;
  readonly errorId?: string;
  readonly debounceMs?: number;
}

function isPrimaryButtonEvent(event: { readonly button?: number }): boolean {
  return event.button === undefined || event.button === 0;
}

export function PlaceAutocomplete({
  id,
  label,
  placeholder,
  value,
  selectedSuggestion,
  onInputChange,
  onSelect,
  onClear,
  invalid = false,
  errorId,
  debounceMs = GEOCODE_DEBOUNCE_MS,
}: PlaceAutocompleteProps) {
  const { locale, t } = useI18n();
  const listboxId = `${id}-listbox`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedSuggestionsRef = useRef<readonly PlaceSuggestion[] | null>(null);

  const isSelectionMatched = isSameSuggestionLabel(value, selectedSuggestion);

  const { dropdown, scheduleLookup, resetLookup, closeDropdown, highlightIndex, moveHighlight } =
    usePlaceLookup({ value, locale, isSelectionMatched, debounceMs });

  const hasOpenResults = dropdown.status === "results" && dropdown.open;
  const isDropdownVisible =
    dropdown.status === "loading" ||
    dropdown.status === "empty" ||
    dropdown.status === "error" ||
    hasOpenResults;

  // Dismiss dropdown on outside pointer/mouse interaction.
  useEffect(() => {
    if (!isDropdownVisible) {
      return;
    }

    const handleOutsidePointer = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && containerRef.current?.contains(target)) {
        return;
      }
      closeDropdown();
    };

    document.addEventListener("pointerdown", handleOutsidePointer);
    document.addEventListener("mousedown", handleOutsidePointer);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer);
      document.removeEventListener("mousedown", handleOutsidePointer);
    };
  }, [isDropdownVisible, closeDropdown]);

  const handleSelectSuggestion = useCallback(
    (suggestion: PlaceSuggestion) => {
      if (dropdown.status !== "results" || !dropdown.open) {
        return;
      }
      if (selectedSuggestionsRef.current === dropdown.suggestions) {
        return;
      }
      selectedSuggestionsRef.current = dropdown.suggestions;
      resetLookup();
      onSelect(suggestion);
    },
    [dropdown, resetLookup, onSelect],
  );

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value;
    onInputChange(nextValue);

    if (isSameSuggestionLabel(nextValue, selectedSuggestion)) {
      resetLookup();
      return;
    }

    scheduleLookup(nextValue);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    switch (event.key) {
      case "ArrowDown": {
        if (dropdown.status !== "results" || dropdown.suggestions.length === 0) {
          return;
        }
        event.preventDefault();
        moveHighlight("next");
        break;
      }
      case "ArrowUp": {
        if (dropdown.status !== "results" || dropdown.suggestions.length === 0) {
          return;
        }
        event.preventDefault();
        moveHighlight("prev");
        break;
      }
      case "Enter": {
        if (hasOpenResults && dropdown.activeIndex >= 0) {
          const target = dropdown.suggestions[dropdown.activeIndex];
          if (target) {
            event.preventDefault();
            handleSelectSuggestion(target);
          }
        }
        break;
      }
      case "Escape": {
        if (isDropdownVisible) {
          event.preventDefault();
          closeDropdown();
        }
        break;
      }
      default:
        break;
    }
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const nextFocused = event.relatedTarget;
    if (nextFocused instanceof Node && containerRef.current?.contains(nextFocused)) {
      return;
    }
    closeDropdown();
  };

  const handleClearClick = () => {
    resetLookup();
    onClear();
    inputRef.current?.focus();
  };

  const activeOptionId =
    hasOpenResults && dropdown.activeIndex >= 0
      ? `${listboxId}-option-${dropdown.activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>

      <div className="flex min-h-[44px] w-full items-center rounded-input bg-surface-subtle focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-uber-black">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={hasOpenResults}
          aria-controls={hasOpenResults ? listboxId : undefined}
          aria-activedescendant={activeOptionId}
          aria-invalid={invalid ? "true" : undefined}
          aria-describedby={invalid && errorId ? errorId : undefined}
          placeholder={placeholder}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          className="min-h-[44px] w-full min-w-0 bg-transparent px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-body focus:outline-none"
        />

        {value.length > 0 ? (
          <button
            type="button"
            aria-label={t("tripForm.clearInput")}
            onClick={handleClearClick}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-input text-ink-body transition-colors hover:text-ink"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M4 4L12 12M12 4L4 12"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
      </div>

      {isDropdownVisible ? (
        <div
          onMouseDown={(event) => {
            if (isPrimaryButtonEvent(event)) {
              event.preventDefault();
            }
          }}
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-card border border-surface-pressed bg-canvas py-1 shadow-card"
        >
          {dropdown.status === "loading" ? (
            <div role="status" aria-live="polite" className="px-4 py-3 text-sm text-ink-body">
              {t("tripForm.autocompleteLoading")}
            </div>
          ) : null}

          {dropdown.status === "empty" ? (
            <div role="status" aria-live="polite" className="px-4 py-3 text-sm text-ink-body">
              {t("tripForm.autocompleteEmpty")}
            </div>
          ) : null}

          {dropdown.status === "error" ? (
            <div role="alert" className="px-4 py-3 text-sm font-medium text-ink">
              {t("tripForm.autocompleteError")}
            </div>
          ) : null}

          {hasOpenResults ? (
            <div id={listboxId} role="listbox" aria-label={label}>
              {dropdown.suggestions.map((suggestion, index) => {
                const isActive = index === dropdown.activeIndex;
                const optionId = `${listboxId}-option-${index}`;
                const optionKey = `${suggestion.label}-${suggestion.point.lat}-${suggestion.point.lon}-${index}`;

                return (
                  <div
                    key={optionKey}
                    id={optionId}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => highlightIndex(index)}
                    onPointerDown={(event) => {
                      if (!isPrimaryButtonEvent(event)) {
                        return;
                      }
                      event.preventDefault();
                      handleSelectSuggestion(suggestion);
                    }}
                    onMouseDown={(event) => {
                      if (!isPrimaryButtonEvent(event)) {
                        return;
                      }
                      event.preventDefault();
                      handleSelectSuggestion(suggestion);
                    }}
                    onClick={(event) => {
                      if (!isPrimaryButtonEvent(event)) {
                        return;
                      }
                      handleSelectSuggestion(suggestion);
                    }}
                    className={`flex min-h-[44px] cursor-pointer items-center px-4 py-2.5 text-sm transition-colors ${
                      isActive ? "bg-surface-soft font-medium text-ink" : "bg-canvas text-ink"
                    }`}
                  >
                    <span className="truncate">{suggestion.label}</span>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
