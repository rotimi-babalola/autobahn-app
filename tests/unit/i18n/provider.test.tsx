// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCALE_COOKIE_NAME, LOCALE_STORAGE_KEY, type Locale } from "@/i18n";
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
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    document.documentElement.lang = "en";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (activeRoot) {
      act(() => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    container.remove();
    window.localStorage.clear();
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    document.documentElement.lang = "en";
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

  it.each<{
    readonly urlLocale: Locale;
    readonly storedLocale: Locale;
    readonly expectedRisk: string;
  }>([
    { urlLocale: "de", storedLocale: "en", expectedRisk: "Freie Fahrt" },
    { urlLocale: "en", storedLocale: "de", expectedRisk: "Go" },
  ])(
    "treats explicit initialLocale=$urlLocale as strictly authoritative over conflicting localStorage=$storedLocale across SSR, hydration, and cross-tab storage events",
    ({ urlLocale, storedLocale, expectedRisk }) => {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, storedLocale);
      const getItemSpy = vi.spyOn(window.localStorage, "getItem");

      const ssrHtml = renderToString(
        <I18nProvider initialLocale={urlLocale}>
          <I18nProbe />
        </I18nProvider>,
      );
      expect(ssrHtml).toContain(`>${urlLocale}<`);
      expect(ssrHtml).toContain(`>${expectedRisk}<`);
      container.innerHTML = ssrHtml;

      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const onRecoverableError = vi.fn();

      act(() => {
        activeRoot = hydrateRoot(
          container,
          <I18nProvider initialLocale={urlLocale}>
            <I18nProbe />
          </I18nProvider>,
          { onRecoverableError },
        );
      });

      expect(consoleErrorSpy).not.toHaveBeenCalled();
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(getItemSpy).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(urlLocale);
      expect(container.querySelector('[data-testid="risk-low"]')?.textContent).toBe(expectedRisk);
      expect(document.documentElement.lang).toBe(urlLocale);

      // Cross-tab storage events must not hijack an authoritative URL locale.
      act(() => {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, storedLocale);
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: LOCALE_STORAGE_KEY,
            newValue: storedLocale,
          }),
        );
      });

      expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe(urlLocale);
      expect(document.documentElement.lang).toBe(urlLocale);
    },
  );

  it("persists NEXT_LOCALE cookie with Path, Max-Age, SameSite=Lax (and Secure on HTTPS), writes localStorage, and invokes onLocaleChange while treating same-locale and invalid targets as no-ops", () => {
    const cookieWrites: string[] = [];
    const originalCookieDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    const cookieSpy = vi.spyOn(document, "cookie", "set").mockImplementation((value: string) => {
      cookieWrites.push(value);
      originalCookieDescriptor?.set?.call(document, value);
    });
    const setItemSpy = vi.spyOn(window.localStorage, "setItem");
    const onLocaleChange = vi.fn();

    // Default happy-dom URL is non-HTTPS (about:blank / http) -> no Secure attribute
    act(() => {
      activeRoot = createRoot(container);
      activeRoot.render(
        <I18nProvider initialLocale="en" onLocaleChange={onLocaleChange}>
          <I18nProbe />
        </I18nProvider>,
      );
    });

    // Clicking already-active locale ("en") is a strict no-op
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-en"]')?.click();
    });
    expect(cookieWrites).toHaveLength(0);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(onLocaleChange).not.toHaveBeenCalled();

    // Clicking an invalid locale is a strict no-op
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-invalid"]')?.click();
    });
    expect(cookieWrites).toHaveLength(0);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(onLocaleChange).not.toHaveBeenCalled();

    // Explicit switch via setLocale("de") persists cookie + localStorage and invokes onLocaleChange
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-de"]')?.click();
    });
    expect(cookieWrites).toEqual([
      `${LOCALE_COOKIE_NAME}=de; Path=/; Max-Age=31536000; SameSite=Lax`,
    ]);
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    expect(onLocaleChange).toHaveBeenCalledTimes(1);
    expect(onLocaleChange).toHaveBeenCalledWith("de");

    // In authoritative + router-delegated mode, locale stays on initialLocale until router updates it
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");

    // Over HTTPS, appends ; Secure and toggleLocale switches cleanly
    cookieWrites.length = 0;
    onLocaleChange.mockClear();
    const happyDomWindow = window as unknown as {
      happyDOM?: { setURL: (url: string) => void };
    };
    const originalUrl = window.location.href;
    happyDomWindow.happyDOM?.setURL("https://bahnblick.de/de");

    try {
      act(() => {
        activeRoot?.render(
          <I18nProvider initialLocale="de" onLocaleChange={onLocaleChange}>
            <I18nProbe />
          </I18nProvider>,
        );
      });

      expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
      act(() => {
        container.querySelector<HTMLButtonElement>('[data-testid="toggle"]')?.click();
      });

      expect(cookieWrites).toEqual([
        `${LOCALE_COOKIE_NAME}=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
      ]);
      expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
      expect(onLocaleChange).toHaveBeenCalledTimes(1);
      expect(onLocaleChange).toHaveBeenCalledWith("en");
    } finally {
      happyDomWindow.happyDOM?.setURL(originalUrl);
      cookieSpy.mockRestore();
    }
  });

  it("degrades gracefully when both document.cookie and localStorage throw without blocking onLocaleChange or in-session switching", () => {
    vi.spyOn(document, "cookie", "set").mockImplementation(() => {
      throw new DOMException("Cookies disabled", "SecurityError");
    });
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });

    const onLocaleChange = vi.fn();

    // 1. Authoritative mode with onLocaleChange: callback still fires cleanly
    act(() => {
      activeRoot = createRoot(container);
      activeRoot.render(
        <I18nProvider initialLocale="en" onLocaleChange={onLocaleChange}>
          <I18nProbe />
        </I18nProvider>,
      );
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="set-de"]')?.click();
    });
    expect(onLocaleChange).toHaveBeenCalledTimes(1);
    expect(onLocaleChange).toHaveBeenCalledWith("de");

    // 2. Authoritative mode without onLocaleChange: in-session switching still works
    act(() => {
      activeRoot?.render(
        <I18nProvider initialLocale="de">
          <I18nProbe />
        </I18nProvider>,
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="toggle"]')?.click();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");
    expect(document.documentElement.lang).toBe("en");

    // Updating initialLocale prop resets any local override (e.g. browser back/forward)
    act(() => {
      activeRoot?.render(
        <I18nProvider initialLocale="en">
          <I18nProbe />
        </I18nProvider>,
      );
    });
    act(() => {
      activeRoot?.render(
        <I18nProvider initialLocale="de">
          <I18nProbe />
        </I18nProvider>,
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");
  });

  it("clears an uncontrolled fallback override when initialLocale later becomes authoritative", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });

    mountProbe();
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="toggle"]')?.click();
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");

    // Transitioning from uncontrolled (undefined) to authoritative ("en") must discard the fallback override
    act(() => {
      activeRoot?.render(
        <I18nProvider initialLocale="en">
          <I18nProbe />
        </I18nProvider>,
      );
    });
    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it("throws a descriptive error when useI18n() is called outside I18nProvider", () => {
    expect(() => renderToString(<OrphanConsumer />)).toThrow(/I18nProvider/);
  });
});
