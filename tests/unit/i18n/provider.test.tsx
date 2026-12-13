// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCALE_STORAGE_KEY, type Locale } from "@/i18n";
import { I18nProvider, useI18n } from "@/i18n/provider";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function I18nProbe() {
  const { locale, setLocale, toggleLocale, dictionary, t, format } = useI18n();

  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="risk-low">{dictionary.risk.levels.low}</span>
      <span data-testid="mode-planner">{t("modes.tripPlanner")}</span>
      <span data-testid="fuel-price">{format.fuelPrice(1.729)}</span>
      <button type="button" data-testid="toggle" onClick={toggleLocale}>
        Toggle
      </button>
      <button type="button" data-testid="set-en" onClick={() => setLocale("en")}>
        EN
      </button>
      <button type="button" data-testid="set-de" onClick={() => setLocale("de")}>
        DE
      </button>
      <button
        type="button"
        data-testid="set-invalid"
        onClick={() => setLocale("fr" as unknown as Locale)}
      >
        Invalid
      </button>
    </div>
  );
}

function OrphanConsumer(): ReactElement {
  const { locale } = useI18n();
  return <span>{locale}</span>;
}

describe("I18nProvider & useI18n() persistence and SSR hydration (#26)", () => {
  let container: HTMLDivElement;
  let activeRoot: Root | null = null;

  function mountProbe() {
    act(() => {
      activeRoot = createRoot(container);
      activeRoot.render(
        <I18nProvider>
          <I18nProbe />
        </I18nProvider>,
      );
    });
  }

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    document.documentElement.lang = "en";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (activeRoot) {
      act(() => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    container.remove();
    window.localStorage.clear();
    document.documentElement.lang = "en";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders deterministic default EN copy on SSR without reading localStorage", () => {
    const getItemSpy = vi.spyOn(window.localStorage, "getItem");
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");
    getItemSpy.mockClear();

    const html = renderToString(
      <I18nProvider>
        <I18nProbe />
      </I18nProvider>,
    );

    expect(html).toContain(">en<");
    expect(html).toContain(">Go<");
    expect(html).toContain(">Trip Planner<");
    expect(html).toContain(">1.729 €/L<");
    expect(getItemSpy).not.toHaveBeenCalled();
  });

  it("hydrates with zero mismatch errors when localStorage holds 'de', then syncs to 'de' and html lang", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "de");

    const ssrHtml = renderToString(
      <I18nProvider>
        <I18nProbe />
      </I18nProvider>,
    );
    container.innerHTML = ssrHtml;

    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    act(() => {
      activeRoot = hydrateRoot(
        container,
        <I18nProvider>
          <I18nProbe />
        </I18nProvider>,
        { onRecoverableError },
      );
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(container.querySelector('[data-testid="risk-low"]')?.textContent).toBe("Freie Fahrt");
    expect(container.querySelector('[data-testid="mode-planner"]')?.textContent).toBe(
      "Routenplaner",
    );
    expect(container.querySelector('[data-testid="fuel-price"]')?.textContent).toBe("1,729 €/L");
    expect(document.documentElement.lang).toBe("de");
  });

  it("switches copy and formatted figures instantaneously via toggleLocale and setLocale and persists to localStorage", () => {
    mountProbe();

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");
    expect(container.querySelector('[data-testid="fuel-price"]')?.textContent).toBe("1.729 €/L");
    expect(document.documentElement.lang).toBe("en");

    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-testid="toggle"]');
    expect(toggleBtn).not.toBeNull();

    act(() => {
      toggleBtn?.click();
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(container.querySelector('[data-testid="risk-low"]')?.textContent).toBe("Freie Fahrt");
    expect(container.querySelector('[data-testid="fuel-price"]')?.textContent).toBe("1,729 €/L");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    expect(document.documentElement.lang).toBe("de");

    const setEnBtn = container.querySelector<HTMLButtonElement>('[data-testid="set-en"]');
    act(() => {
      setEnBtn?.click();
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");
    expect(container.querySelector('[data-testid="risk-low"]')?.textContent).toBe("Go");
    expect(container.querySelector('[data-testid="fuel-price"]')?.textContent).toBe("1.729 €/L");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
    expect(document.documentElement.lang).toBe("en");

    const setItemSpy = vi.spyOn(window.localStorage, "setItem");
    const setDeBtn = container.querySelector<HTMLButtonElement>('[data-testid="set-de"]');
    act(() => {
      setDeBtn?.click();
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(setItemSpy).toHaveBeenCalledWith(LOCALE_STORAGE_KEY, "de");

    setItemSpy.mockClear();
    const setInvalidBtn = container.querySelector<HTMLButtonElement>('[data-testid="set-invalid"]');
    act(() => {
      setInvalidBtn?.click();
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it.each(["fr", ""])(
    "ignores invalid or corrupted stored locale value %j, falls back to 'en', and still allows toggling",
    (corruptedValue) => {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, corruptedValue);

      mountProbe();

      expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");
      expect(document.documentElement.lang).toBe("en");

      const toggleBtn = container.querySelector<HTMLButtonElement>('[data-testid="toggle"]');
      act(() => {
        toggleBtn?.click();
      });

      expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
      expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    },
  );

  it("degrades safely when localStorage throws on read or write while preserving in-memory switching", () => {
    const getItemSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    mountProbe();

    expect(getItemSpy).toHaveBeenCalled();
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");

    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-testid="toggle"]');
    act(() => {
      toggleBtn?.click();
    });

    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(container.querySelector('[data-testid="risk-low"]')?.textContent).toBe("Freie Fahrt");
    expect(document.documentElement.lang).toBe("de");
  });

  it("still updates in-memory locale when localStorage is readable but setItem throws", () => {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, "en");
    const setItemSpy = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    mountProbe();

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");

    const setDeBtn = container.querySelector<HTMLButtonElement>('[data-testid="set-de"]');
    act(() => {
      setDeBtn?.click();
    });

    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(document.documentElement.lang).toBe("de");
  });

  it("respects an explicit initialLocale prop on SSR and client mount when storage is empty", () => {
    const initial: Locale = "de";
    const html = renderToString(
      <I18nProvider initialLocale={initial}>
        <I18nProbe />
      </I18nProvider>,
    );

    expect(html).toContain(">de<");
    expect(html).toContain(">Freie Fahrt<");

    act(() => {
      activeRoot = createRoot(container);
      activeRoot.render(
        <I18nProvider initialLocale={initial}>
          <I18nProbe />
        </I18nProvider>,
      );
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
    expect(document.documentElement.lang).toBe("de");
  });

  it("throws a descriptive error when useI18n() is called outside I18nProvider", () => {
    expect(() => renderToString(<OrphanConsumer />)).toThrow(/I18nProvider/);
  });
});
