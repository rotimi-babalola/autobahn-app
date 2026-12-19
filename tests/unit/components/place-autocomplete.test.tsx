// @vitest-environment happy-dom
import { act, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { PlaceAutocomplete } from "@/components/PlaceAutocomplete";
import { isSameSuggestionLabel } from "@/lib/trip-api";
import type { PlaceSuggestion } from "@/modules/route-engine/types";
import { getRequestUrl, jsonResponse } from "../helpers/http";
import {
  BERLIN_SUGGESTION,
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
  getInputByLabel,
  HAMBURG_SUGGESTION,
  MUNICH_SUGGESTION,
  setNativeInputValue,
} from "./test-helpers";

describe("PlaceAutocomplete combobox (#70)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("debounces geocode lookups, enforces WAI-ARIA 1.2 listbox boundaries for loading/results/empty/error states, and skips invalid/unchanged queries", async () => {
    vi.useFakeTimers();

    const pendingGeocode = createDeferred<Response>();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        const q = url.searchParams.get("q");
        if (q === "Mün") {
          return pendingGeocode.promise;
        }
        if (q === "Zzz") {
          return jsonResponse([]);
        }
        if (q === "Err") {
          return jsonResponse(
            { error: { code: "UPSTREAM_UNAVAILABLE", message: "Upstream down" } },
            { status: 503 },
          );
        }
        if (q === "Net") {
          throw new TypeError("Failed to fetch");
        }
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);

    const originInput = getInputByLabel(harness.container, "Origin");
    expect(originInput).not.toBeNull();
    expect(originInput?.getAttribute("role")).toBe("combobox");
    expect(originInput?.getAttribute("aria-label")).toBeNull();
    expect(originInput?.getAttribute("aria-autocomplete")).toBe("list");
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");
    expect(originInput?.getAttribute("aria-controls")).toBeNull();

    // 1-character query is skipped
    act(() => {
      setNativeInputValue(originInput!, "M");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // >200-character query is skipped
    act(() => {
      setNativeInputValue(originInput!, "a".repeat(201));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Rapid typing debounces into a single geocode request and displays loading status OUTSIDE role="listbox"
    act(() => {
      setNativeInputValue(originInput!, "Mü");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    act(() => {
      setNativeInputValue(originInput!, "Mün");
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(getRequestUrl(fetchMock.mock.calls[0]![0]), "http://localhost");
    expect(calledUrl.pathname).toBe("/api/geocode");
    expect(calledUrl.searchParams.get("q")).toBe("Mün");
    expect(calledUrl.searchParams.get("lang")).toBe("en");
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");
    expect(originInput?.getAttribute("aria-controls")).toBeNull();
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();
    expect(harness.container.querySelector('[role="status"]')?.textContent).toContain(
      "Searching places in Germany…",
    );

    // Resolve results -> listbox renders ONLY role="option" children with aria-expanded="true"
    await act(async () => {
      pendingGeocode.resolve(jsonResponse([MUNICH_SUGGESTION, HAMBURG_SUGGESTION]));
      await Promise.resolve();
    });

    expect(originInput?.getAttribute("aria-expanded")).toBe("true");
    const listboxId = originInput?.getAttribute("aria-controls");
    expect(listboxId).toBeTruthy();
    const listbox = harness.container.querySelector(`#${CSS.escape(listboxId!)}`);
    expect(listbox?.getAttribute("role")).toBe("listbox");
    const directChildren = Array.from(listbox?.children ?? []);
    expect(directChildren).toHaveLength(2);
    expect(directChildren.every((el) => el.getAttribute("role") === "option")).toBe(true);
    expect(directChildren[0]?.textContent).toContain("München, Bayern");

    // Select first suggestion -> firing exact identical input value skips geocode
    act(() => {
      directChildren[0]?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
      );
    });
    expect(originInput?.value).toBe("München, Bayern");
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");
    expect(originInput?.getAttribute("aria-controls")).toBeNull();

    act(() => {
      setNativeInputValue(originInput!, "München, Bayern");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Empty 200 [] state renders role="status" outside role="listbox"
    act(() => {
      setNativeInputValue(originInput!, "Zzz");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");
    expect(originInput?.getAttribute("aria-controls")).toBeNull();
    expect(harness.container.querySelector('[role="status"]')?.textContent).toContain(
      "No matching places found in Germany.",
    );

    // Non-2xx error state renders role="alert" outside role="listbox"
    act(() => {
      setNativeInputValue(originInput!, "Err");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();
    expect(originInput?.getAttribute("aria-expanded")).toBe("false");
    expect(originInput?.getAttribute("aria-controls")).toBeNull();
    expect(harness.container.querySelector('[role="alert"]')?.textContent).toContain(
      "Place lookup failed. Try again shortly.",
    );

    // Network error state
    act(() => {
      setNativeInputValue(originInput!, "Net");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(harness.container.querySelector('[role="alert"]')?.textContent).toContain(
      "Place lookup failed. Try again shortly.",
    );

    // Switching to DE queries /api/geocode with lang=de and localizes empty state
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deOriginInput = getInputByLabel(harness.container, "Start")!;
    act(() => {
      setNativeInputValue(deOriginInput, "Zzz");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    const lastUrl = new URL(
      getRequestUrl(fetchMock.mock.calls[fetchMock.mock.calls.length - 1]![0]),
      "http://localhost",
    );
    expect(lastUrl.searchParams.get("lang")).toBe("de");
    expect(harness.container.textContent).toContain(
      "Keine passenden Orte in Deutschland gefunden.",
    );

    // Blurring before debounce expires cancels the pending geocode lookup
    const callsBeforeBlur = fetchMock.mock.calls.length;
    act(() => {
      deOriginInput.focus();
      setNativeInputValue(deOriginInput, "Frank");
      deOriginInput.blur();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeBlur);
  });

  it("cancels stale autocomplete requests via AbortController and ignores out-of-order responses", async () => {
    vi.useFakeTimers();

    const firstResponse = createDeferred<Response>();
    const secondResponse = createDeferred<Response>();
    const signals: Array<AbortSignal | undefined> = [];

    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      signals.push(init?.signal ?? undefined);
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.searchParams.get("q") === "Mün") {
        return firstResponse.promise;
      }
      return secondResponse.promise;
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);
    const originInput = getInputByLabel(harness.container, "Origin")!;

    act(() => {
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);

    act(() => {
      setNativeInputValue(originInput, "Ber");
    });
    expect(signals[0]?.aborted).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      secondResponse.resolve(jsonResponse([BERLIN_SUGGESTION]));
      await Promise.resolve();
    });

    const listboxId = originInput.getAttribute("aria-controls")!;
    expect(harness.container.querySelector(`#${CSS.escape(listboxId)}`)?.textContent).toContain(
      "Berlin",
    );

    await act(async () => {
      firstResponse.resolve(jsonResponse([MUNICH_SUGGESTION]));
      await Promise.resolve();
    });

    const listboxText =
      harness.container.querySelector(`#${CSS.escape(listboxId)}`)?.textContent ?? "";
    expect(listboxText).toContain("Berlin");
    expect(listboxText).not.toContain("München");
  });

  it("supports keyboard navigation (ArrowDown, ArrowUp, Enter, Escape), pointer-down selection prior to blur, deduplicated click selection, and outside-pointer dismissal", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        return jsonResponse([MUNICH_SUGGESTION, HAMBURG_SUGGESTION, BERLIN_SUGGESTION]);
      }
      return jsonResponse(createSampleTripResponse());
    });
    vi.stubGlobal("fetch", fetchMock);

    const onSelectSpy = vi.fn<(suggestion: PlaceSuggestion) => void>();

    function ControlledAutocomplete() {
      const [text, setText] = useState("");
      const [selected, setSelected] = useState<PlaceSuggestion | null>(null);
      return (
        <PlaceAutocomplete
          id="test-place"
          label="Origin"
          placeholder="Search"
          value={text}
          selectedSuggestion={selected}
          onInputChange={(next) => {
            setText(next);
            setSelected((prev) => (isSameSuggestionLabel(next, prev) ? prev : null));
          }}
          onSelect={(suggestion) => {
            setText(suggestion.label);
            setSelected(suggestion);
            onSelectSpy(suggestion);
          }}
          onClear={() => {
            setText("");
            setSelected(null);
          }}
        />
      );
    }

    harness.render(<ControlledAutocomplete />);
    const input = getInputByLabel(harness.container, "Origin")!;

    // Open suggestions
    act(() => {
      input.focus();
      setNativeInputValue(input, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    const listboxId = input.getAttribute("aria-controls")!;
    const getOptions = () =>
      Array.from(
        harness.container.querySelectorAll<HTMLElement>(
          `#${CSS.escape(listboxId)} [role="option"]`,
        ),
      );

    expect(getOptions()).toHaveLength(3);
    expect(input.getAttribute("aria-activedescendant")).toBeNull();

    // ArrowDown -> index 0 -> index 1, ArrowUp -> index 0
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(input.getAttribute("aria-activedescendant")).toBe(`${listboxId}-option-0`);
    expect(getOptions()[0]?.getAttribute("aria-selected")).toBe("true");

    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(input.getAttribute("aria-activedescendant")).toBe(`${listboxId}-option-1`);

    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(input.getAttribute("aria-activedescendant")).toBe(`${listboxId}-option-0`);

    // Escape closes without selecting
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(input.value).toBe("Mün");

    // ArrowUp reopens at last option (Berlin), Enter selects it once
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(input.getAttribute("aria-expanded")).toBe("true");
    expect(input.getAttribute("aria-activedescendant")).toBe(`${listboxId}-option-2`);

    act(() => {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    expect(input.value).toBe("Berlin");
    expect(onSelectSpy).toHaveBeenCalledTimes(1);

    // Outside-pointer dismissal
    act(() => {
      input.focus();
      setNativeInputValue(input, "Ham");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(input.getAttribute("aria-expanded")).toBe("true");

    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(input.getAttribute("aria-expanded")).toBe("false");

    // Reopen via ArrowDown and fire synchronous pointerdown + mousedown + click + blur -> selects once
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    const option = getOptions()[1]!;
    const pointerDownEvent = new Event("pointerdown", { bubbles: true, cancelable: true });
    act(() => {
      option.dispatchEvent(pointerDownEvent);
      option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      option.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      input.dispatchEvent(new FocusEvent("blur"));
    });
    expect(pointerDownEvent.defaultPrevented).toBe(true);
    expect(input.value).toBe("Hamburg");
    expect(onSelectSpy).toHaveBeenCalledTimes(2);
  });

  it("triggers a fresh geocode lookup when appending trailing whitespace after selecting a suggestion", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        return jsonResponse([MUNICH_SUGGESTION]);
      }
      return jsonResponse(createSampleTripResponse());
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);
    const originInput = getInputByLabel(harness.container, "Origin")!;

    // Select Munich
    act(() => {
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    const listboxId = originInput.getAttribute("aria-controls")!;
    const option = harness.container.querySelector<HTMLElement>(
      `#${CSS.escape(listboxId)} [role="option"]`,
    )!;
    act(() => {
      option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(originInput.value).toBe("München, Bayern");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Append trailing space -> bound coordinates clear AND fresh geocode lookup fires
    act(() => {
      setNativeInputValue(originInput, "München, Bayern ");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(originInput.getAttribute("aria-expanded")).toBe("true");
    const refreshedListboxId = originInput.getAttribute("aria-controls")!;
    expect(
      harness.container.querySelector(`#${CSS.escape(refreshedListboxId)}`)?.textContent,
    ).toContain("München, Bayern");
  });

  it("clears cached suggestions when value changes externally via Swap between unselected inputs", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        const q = url.searchParams.get("q");
        if (q === "Mün") {
          return jsonResponse([MUNICH_SUGGESTION]);
        }
        if (q === "Ber") {
          return jsonResponse([BERLIN_SUGGESTION]);
        }
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);
    const originInput = getInputByLabel(harness.container, "Origin")!;
    const destinationInput = getInputByLabel(harness.container, "Destination")!;

    // Fetch suggestions for Origin ("Mün" -> [Munich]) without selecting
    act(() => {
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("true");

    // Fetch suggestions for Destination ("Ber" -> [Berlin]) without selecting
    act(() => {
      setNativeInputValue(destinationInput, "Ber");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(destinationInput.getAttribute("aria-expanded")).toBe("true");

    // Click Swap -> Origin now holds "Ber", Destination now holds "Mün"
    const swapBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Swap origin and destination"]',
    )!;
    act(() => {
      swapBtn.click();
    });
    expect(originInput.value).toBe("Ber");
    expect(destinationInput.value).toBe("Mün");
    expect(originInput.getAttribute("aria-expanded")).toBe("false");
    expect(destinationInput.getAttribute("aria-expanded")).toBe("false");

    // Focusing Origin ("Ber") and pressing ArrowDown must NOT reopen stale [Munich] suggestions
    act(() => {
      originInput.focus();
      originInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("false");
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();

    // Same for Destination ("Mün") -> must NOT reopen stale [Berlin] suggestions
    act(() => {
      destinationInput.focus();
      destinationInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
    });
    expect(destinationInput.getAttribute("aria-expanded")).toBe("false");
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();
  });

  it("invalidates cached suggestions on EN/DE locale switch and ignores secondary mouse clicks while preventing scrollbar blur", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.pathname === "/api/geocode") {
        return jsonResponse([MUNICH_SUGGESTION, HAMBURG_SUGGESTION]);
      }
      return jsonResponse([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);
    const originInput = getInputByLabel(harness.container, "Origin")!;

    act(() => {
      originInput.focus();
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("true");

    const listboxId = originInput.getAttribute("aria-controls")!;
    const listbox = harness.container.querySelector<HTMLElement>(`#${CSS.escape(listboxId)}`)!;
    const dropdownWrapper = listbox.parentElement!;
    const firstOption = listbox.querySelector<HTMLElement>('[role="option"]')!;

    // Primary mousedown on dropdown wrapper (scrollbar/container) prevents blur dismissal
    const wrapperMouseDown = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    act(() => {
      dropdownWrapper.dispatchEvent(wrapperMouseDown);
    });
    expect(wrapperMouseDown.defaultPrevented).toBe(true);
    expect(originInput.getAttribute("aria-expanded")).toBe("true");

    // Right-click (button: 2) and middle-click (button: 1) do NOT select an option
    act(() => {
      firstOption.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 2 }),
      );
      firstOption.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 1 }),
      );
    });
    expect(originInput.value).toBe("Mün");
    expect(originInput.getAttribute("aria-expanded")).toBe("true");

    // Switching language to DE clears cached EN suggestions so ArrowDown cannot reopen them
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });
    const deOriginInput = getInputByLabel(harness.container, "Start")!;
    expect(deOriginInput.getAttribute("aria-expanded")).toBe("false");

    act(() => {
      deOriginInput.focus();
      deOriginInput.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
      );
      deOriginInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(deOriginInput.getAttribute("aria-expanded")).toBe("false");
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();
  });

  it("closes the dropdown and cancels pending or in-flight lookups when focus tabs from input through the Clear button to the next field", async () => {
    vi.useFakeTimers();

    const inFlightLookup = createDeferred<Response>();
    const signals: Array<AbortSignal | undefined> = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input, init) => {
      signals.push(init?.signal ?? undefined);
      const url = new URL(getRequestUrl(input), "http://localhost");
      if (url.searchParams.get("q") === "Mün") {
        return Promise.resolve(jsonResponse([MUNICH_SUGGESTION, HAMBURG_SUGGESTION]));
      }
      return inFlightLookup.promise;
    });
    vi.stubGlobal("fetch", fetchMock);

    harness.render(<AppShell />);
    const originInput = getInputByLabel(harness.container, "Origin")!;
    const destinationInput = getInputByLabel(harness.container, "Destination")!;

    // 1. Open results dropdown on Origin
    act(() => {
      originInput.focus();
      setNativeInputValue(originInput, "Mün");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("true");
    expect(harness.container.querySelector('[role="listbox"]')).not.toBeNull();

    const clearOriginBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Clear field"]',
    )!;
    expect(clearOriginBtn).not.toBeNull();

    // Tab 1: Origin <input> -> Clear <button> (stays inside composite widget)
    act(() => {
      clearOriginBtn.focus();
    });
    expect(document.activeElement).toBe(clearOriginBtn);
    expect(originInput.getAttribute("aria-expanded")).toBe("true");

    // Tab 2: Clear <button> -> Destination <input> (exits composite widget -> closes dropdown)
    act(() => {
      destinationInput.focus();
    });
    expect(document.activeElement).toBe(destinationInput);
    expect(originInput.getAttribute("aria-expanded")).toBe("false");
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();

    // 2. Pending debounced lookup is cancelled when tabbing past Clear
    const callsBeforeDebounceTab = fetchMock.mock.calls.length;
    act(() => {
      originInput.focus();
      setNativeInputValue(originInput, "Frank");
      clearOriginBtn.focus();
      destinationInput.focus();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeDebounceTab);

    // 3. In-flight lookup is aborted and loading banner closes when tabbing past Clear
    act(() => {
      originInput.focus();
      setNativeInputValue(originInput, "Stutt");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeDebounceTab + 1);
    const inFlightSignal = signals[signals.length - 1];
    expect(inFlightSignal?.aborted).toBe(false);
    expect(harness.container.querySelector('[role="status"]')).not.toBeNull();

    act(() => {
      clearOriginBtn.focus();
    });
    expect(inFlightSignal?.aborted).toBe(false);

    act(() => {
      destinationInput.focus();
    });
    expect(inFlightSignal?.aborted).toBe(true);
    expect(harness.container.querySelector('[role="status"]')).toBeNull();

    // Resolving the aborted request later must not reopen the dropdown
    await act(async () => {
      inFlightLookup.resolve(jsonResponse([BERLIN_SUGGESTION]));
      await Promise.resolve();
    });
    expect(originInput.getAttribute("aria-expanded")).toBe("false");
    expect(harness.container.querySelector('[role="listbox"]')).toBeNull();
  });
});
