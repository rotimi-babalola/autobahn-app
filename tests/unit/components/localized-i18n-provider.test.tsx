// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOCALE_COOKIE_NAME, LOCALE_STORAGE_KEY } from "@/i18n";
import { useI18n } from "@/i18n/provider";

const pushMock = vi.fn();
const usePathnameMock = vi.fn<() => string | null>(() => "/en");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
  usePathname: () => usePathnameMock(),
}));

import { LocalizedI18nProvider } from "@/components/LocalizedI18nProvider";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

function RouterLocaleProbe() {
  const { locale, setLocale } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <button type="button" data-testid="to-de" onClick={() => setLocale("de")}>
        DE
      </button>
      <button type="button" data-testid="to-en" onClick={() => setLocale("en")}>
        EN
      </button>
    </div>
  );
}

describe("LocalizedI18nProvider client router bridge (src/components/LocalizedI18nProvider.tsx)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let originalUrl: string;

  const setBrowserUrl = (url: string) => {
    const happyDomWindow = window as unknown as {
      happyDOM?: { setURL: (nextUrl: string) => void };
    };
    happyDomWindow.happyDOM?.setURL(url);
  };

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    originalUrl = window.location.href;
    pushMock.mockReset();
    usePathnameMock.mockReset().mockReturnValue("/en");
    window.localStorage.clear();
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    document.documentElement.lang = "en";
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    setBrowserUrl(originalUrl);
    window.localStorage.clear();
    document.cookie = `${LOCALE_COOKIE_NAME}=; Path=/; Max-Age=0`;
    document.documentElement.lang = "en";
  });

  it("navigates between /en and /de via router.push while persisting cookie and localStorage", () => {
    setBrowserUrl("http://localhost:3000/en");

    act(() => {
      root = createRoot(container);
      root.render(
        <LocalizedI18nProvider initialLocale="en">
          <RouterLocaleProbe />
        </LocalizedI18nProvider>,
      );
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("en");

    // Selecting already-active locale is a no-op
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="to-en"]')?.click();
    });
    expect(pushMock).not.toHaveBeenCalled();

    // Switching EN -> DE persists preference and navigates to /de
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="to-de"]')?.click();
    });

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("de");
    expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=de`);
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith("/de", { scroll: false });
  });

  it("replaces only the leading locale segment while preserving nested sub-paths, query strings, and hash fragments", () => {
    usePathnameMock.mockReturnValue("/de/autobahn/a3");
    setBrowserUrl("http://localhost:3000/de/autobahn/a3?utm_source=share&mode=corridor#timeline");

    act(() => {
      root = createRoot(container);
      root.render(
        <LocalizedI18nProvider initialLocale="de">
          <RouterLocaleProbe />
        </LocalizedI18nProvider>,
      );
    });

    expect(container.querySelector('[data-testid="locale"]')?.textContent).toBe("de");

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="to-en"]')?.click();
    });

    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("en");
    expect(document.cookie).toContain(`${LOCALE_COOKIE_NAME}=en`);
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith(
      "/en/autobahn/a3?utm_source=share&mode=corridor#timeline",
      { scroll: false },
    );
  });

  it("falls back to window.location.pathname when usePathname returns null", () => {
    usePathnameMock.mockReturnValue(null);
    setBrowserUrl("http://localhost:3000/en/autobahn/a7?ref=fallback#section");

    act(() => {
      root = createRoot(container);
      root.render(
        <LocalizedI18nProvider initialLocale="en">
          <RouterLocaleProbe />
        </LocalizedI18nProvider>,
      );
    });

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="to-de"]')?.click();
    });

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith("/de/autobahn/a7?ref=fallback#section", {
      scroll: false,
    });
  });
});
