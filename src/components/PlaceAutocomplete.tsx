"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import { useI18n } from "@/i18n/provider";
import {
  fetchPlaceSuggestions,
  GEOCODE_DEBOUNCE_MS,
  MAX_GEOCODE_QUERY_LENGTH,
  MIN_GEOCODE_QUERY_LENGTH,
} from "@/lib/trip-api";
import type { PlaceSuggestion } from "@/modules/route-engine/types";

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

type DropdownStatus = "idle" | "loading" | "results" | "empty" | "error";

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

  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState<DropdownStatus>("idle");
  const [suggestions, setSuggestions] = useState<readonly PlaceSuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const isOpenRef = useRef(false);
  const localeRef = useRef(locale);
  localeRef.current = locale;

  const setDropdownOpen = useCallback((nextOpen: boolean) => {
    isOpenRef.current = nextOpen;
    setIsOpen(nextOpen);
  }, []);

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

  const closeDropdown = useCallback(() => {
    setDropdownOpen(false);
    setActiveIndex(-1);
  }, [setDropdownOpen]);

  // Close and cancel pending lookups if value matches a newly bound suggestion or becomes too short externally (e.g. preset or swap).
  useEffect(() => {
    const trimmed = value.trim();
    if (
      trimmed.length < MIN_GEOCODE_QUERY_LENGTH ||
      (selectedSuggestion !== null && trimmed === selectedSuggestion.label.trim())
    ) {
      cancelPendingLookup();
      setDropdownOpen(false);
      setStatus("idle");
      setSuggestions([]);
      setActiveIndex(-1);
    }
  }, [selectedSuggestion, value, cancelPendingLookup, setDropdownOpen]);

  // Dismiss dropdown on outside pointer/mouse interaction.
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleOutsidePointer = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && containerRef.current?.contains(target)) {
        return;
      }
      cancelPendingLookup();
      closeDropdown();
    };

    document.addEventListener("pointerdown", handleOutsidePointer);
    document.addEventListener("mousedown", handleOutsidePointer);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer);
      document.removeEventListener("mousedown", handleOutsidePointer);
    };
  }, [isOpen, cancelPendingLookup, closeDropdown]);

  // Clean up timers and in-flight requests on unmount.
  useEffect(() => {
    return () => {
      cancelPendingLookup();
    };
  }, [cancelPendingLookup]);

  const handleSelectSuggestion = useCallback(
    (suggestion: PlaceSuggestion) => {
      if (!isOpenRef.current) {
        return;
      }
      cancelPendingLookup();
      setDropdownOpen(false);
      setStatus("idle");
      setSuggestions([]);
      setActiveIndex(-1);
      onSelect(suggestion);
    },
    [cancelPendingLookup, setDropdownOpen, onSelect],
  );

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value;
    onInputChange(nextValue);
    cancelPendingLookup();

    const trimmed = nextValue.trim();
    if (trimmed.length < MIN_GEOCODE_QUERY_LENGTH || trimmed.length > MAX_GEOCODE_QUERY_LENGTH) {
      setDropdownOpen(false);
      setStatus("idle");
      setSuggestions([]);
      setActiveIndex(-1);
      return;
    }

    if (selectedSuggestion !== null && trimmed === selectedSuggestion.label.trim()) {
      setDropdownOpen(false);
      setStatus("idle");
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

      setStatus("loading");
      setSuggestions([]);
      setActiveIndex(-1);
      setDropdownOpen(true);

      void fetchPlaceSuggestions(trimmed, localeRef.current, controller.signal)
        .then((results) => {
          if (activeSeq !== requestSeqRef.current || controller.signal.aborted) {
            return;
          }
          abortControllerRef.current = null;
          if (results.length === 0) {
            setStatus("empty");
            setSuggestions([]);
            setActiveIndex(-1);
            return;
          }
          setStatus("results");
          setSuggestions(results);
          setActiveIndex(-1);
        })
        .catch(() => {
          if (activeSeq !== requestSeqRef.current || controller.signal.aborted) {
            return;
          }
          abortControllerRef.current = null;
          setStatus("error");
          setSuggestions([]);
          setActiveIndex(-1);
        });
    }, debounceMs);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    switch (event.key) {
      case "ArrowDown": {
        if (suggestions.length === 0) {
          return;
        }
        event.preventDefault();
        if (!isOpen) {
          setDropdownOpen(true);
          setActiveIndex(0);
        } else {
          setActiveIndex((prev) => (prev + 1) % suggestions.length);
        }
        break;
      }
      case "ArrowUp": {
        if (suggestions.length === 0) {
          return;
        }
        event.preventDefault();
        if (!isOpen) {
          setDropdownOpen(true);
          setActiveIndex(suggestions.length - 1);
        } else {
          setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
        }
        break;
      }
      case "Enter": {
        if (isOpen && activeIndex >= 0 && activeIndex < suggestions.length) {
          const target = suggestions[activeIndex];
          if (target) {
            event.preventDefault();
            handleSelectSuggestion(target);
          }
        }
        break;
      }
      case "Escape": {
        if (isOpen) {
          event.preventDefault();
          cancelPendingLookup();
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
    cancelPendingLookup();
    if (isOpenRef.current) {
      closeDropdown();
    }
  };

  const handleClearClick = () => {
    cancelPendingLookup();
    setDropdownOpen(false);
    setStatus("idle");
    setSuggestions([]);
    setActiveIndex(-1);
    onClear();
    inputRef.current?.focus();
  };

  const isDropdownVisible = isOpen && status !== "idle";
  const activeOptionId =
    isDropdownVisible && status === "results" && activeIndex >= 0
      ? `${listboxId}-option-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative w-full">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>

      <div className="flex min-h-[44px] w-full items-center rounded-input bg-surface-subtle transition-shadow focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-uber-black">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={isDropdownVisible}
          aria-controls={listboxId}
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
          id={listboxId}
          role="listbox"
          aria-label={label}
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-card border border-surface-pressed bg-canvas py-1 shadow-card"
        >
          {status === "loading" ? (
            <div role="status" aria-live="polite" className="px-4 py-3 text-sm text-ink-body">
              {t("tripForm.autocompleteLoading")}
            </div>
          ) : null}

          {status === "empty" ? (
            <div role="status" aria-live="polite" className="px-4 py-3 text-sm text-ink-body">
              {t("tripForm.autocompleteEmpty")}
            </div>
          ) : null}

          {status === "error" ? (
            <div role="alert" className="px-4 py-3 text-sm font-medium text-ink">
              {t("tripForm.autocompleteError")}
            </div>
          ) : null}

          {status === "results"
            ? suggestions.map((suggestion, index) => {
                const isActive = index === activeIndex;
                const optionId = `${listboxId}-option-${index}`;
                const optionKey = `${suggestion.label}-${suggestion.point.lat}-${suggestion.point.lon}-${index}`;

                return (
                  <div
                    key={optionKey}
                    id={optionId}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(index)}
                    onPointerDown={(event) => {
                      event.preventDefault();
                      handleSelectSuggestion(suggestion);
                    }}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelectSuggestion(suggestion);
                    }}
                    onClick={() => handleSelectSuggestion(suggestion)}
                    className={`flex min-h-[44px] cursor-pointer items-center px-4 py-2.5 text-sm transition-colors ${
                      isActive ? "bg-surface-soft font-medium text-ink" : "bg-canvas text-ink"
                    }`}
                  >
                    <span className="truncate">{suggestion.label}</span>
                  </div>
                );
              })
            : null}
        </div>
      ) : null}
    </div>
  );
}
