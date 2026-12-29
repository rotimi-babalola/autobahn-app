// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/provider";

const useLinkStatusMock = vi.fn<() => { pending: boolean }>(() => ({ pending: false }));

vi.mock("next/link", () => ({
  default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
  useLinkStatus: () => useLinkStatusMock(),
}));

import { LinkPendingIndicator } from "@/components/LinkPendingIndicator";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

describe("LinkPendingIndicator (src/components/LinkPendingIndicator.tsx)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    useLinkStatusMock.mockReset().mockReturnValue({ pending: false });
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
  });

  it("renders nothing when the enclosing link is not pending", () => {
    useLinkStatusMock.mockReturnValue({ pending: false });

    act(() => {
      root = createRoot(container);
      root.render(
        <I18nProvider initialLocale="en">
          <LinkPendingIndicator />
        </I18nProvider>,
      );
    });

    expect(container.innerHTML).toBe("");
  });

  it("renders a live status spinner with localized loading copy in EN and DE when pending", () => {
    useLinkStatusMock.mockReturnValue({ pending: true });

    act(() => {
      root = createRoot(container);
      root.render(
        <I18nProvider initialLocale="en">
          <LinkPendingIndicator className="ml-1" />
        </I18nProvider>,
      );
    });

    const indicatorEn = container.querySelector('[data-link-pending="true"]');
    expect(indicatorEn).not.toBeNull();
    expect(indicatorEn?.getAttribute("role")).toBe("status");
    expect(indicatorEn?.getAttribute("aria-live")).toBe("polite");
    expect(indicatorEn?.className).toContain("ml-1");
    expect(indicatorEn?.querySelector('[aria-hidden="true"]')?.className).toContain("animate-spin");
    expect(indicatorEn?.textContent).toBe("Loading…");

    act(() => {
      root?.render(
        <I18nProvider initialLocale="de">
          <LinkPendingIndicator />
        </I18nProvider>,
      );
    });

    const indicatorDe = container.querySelector('[data-link-pending="true"]');
    expect(indicatorDe).not.toBeNull();
    expect(indicatorDe?.getAttribute("role")).toBe("status");
    expect(indicatorDe?.getAttribute("aria-live")).toBe("polite");
    expect(indicatorDe?.querySelector('[aria-hidden="true"]')?.className).toContain("animate-spin");
    expect(indicatorDe?.textContent).toBe("Wird geladen…");
  });
});
