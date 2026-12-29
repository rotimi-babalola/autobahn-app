// @vitest-environment happy-dom
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/provider";
import { createComponentTestHarness, createSampleTripResponse } from "./test-helpers";

interface RecordedLinkCall {
  readonly href: string;
  readonly prefetch: boolean | "auto" | null | undefined;
  readonly className: string | undefined;
}

const useLinkStatusMock = vi.fn<() => { pending: boolean }>(() => ({ pending: false }));
const recordedLinks: RecordedLinkCall[] = [];

vi.mock("next/link", () => ({
  default: ({
    prefetch,
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & {
    readonly href: string;
    readonly prefetch?: boolean | "auto" | null;
  }) => {
    recordedLinks.push({
      href: props.href,
      prefetch,
      className: props.className,
    });
    return <a {...props}>{children}</a>;
  },
  useLinkStatus: () => useLinkStatusMock(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/en",
}));

import { AppShell } from "@/components/AppShell";
import { OnDemandLink } from "@/components/OnDemandLink";
import { MAJOR_AUTOBAHN_IDS } from "@/lib/domain";
import { FEATURED_ROUTE_PRESETS } from "@/lib/trip-presets";

describe("OnDemandLink (src/components/OnDemandLink.tsx)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
    recordedLinks.length = 0;
    useLinkStatusMock.mockReset().mockReturnValue({ pending: false });
  });

  afterEach(() => {
    harness.teardown();
  });

  it("forces prefetch={false}, keeps relative positioning, and renders zero status regions when idle", () => {
    harness.render(
      <OnDemandLink href="/en/autobahn/a3" className="px-3">
        A3
      </OnDemandLink>,
    );

    const anchor = harness.container.querySelector("a");
    expect(anchor).not.toBeNull();
    expect(anchor?.className).toContain("relative");
    expect(anchor?.className).toContain("px-3");
    expect(anchor?.textContent).toBe("A3");
    expect(anchor?.querySelector('[data-link-pending="true"]')).toBeNull();
    expect(anchor?.querySelector('[role="status"]')).toBeNull();
    expect(recordedLinks).toEqual([
      {
        href: "/en/autobahn/a3",
        prefetch: false,
        className: "relative px-3",
      },
    ]);
  });

  it("renders a reduced-motion-safe overlay spinner and whitespace-separated EN/DE live status copy when pending", () => {
    useLinkStatusMock.mockReturnValue({ pending: true });

    harness.render(<OnDemandLink href="/en/autobahn/a3">A3</OnDemandLink>);

    const anchorEn = harness.container.querySelector("a");
    const labelWrapper = anchorEn?.querySelector(":scope > span:not([data-link-pending])");
    expect(labelWrapper?.className).toContain("opacity-0");

    const indicatorEn = anchorEn?.querySelector('[data-link-pending="true"]');
    expect(indicatorEn).not.toBeNull();
    expect(indicatorEn?.getAttribute("role")).toBe("status");
    expect(indicatorEn?.getAttribute("aria-live")).toBe("polite");
    expect(indicatorEn?.getAttribute("aria-atomic")).toBe("true");
    expect(indicatorEn?.className).toContain("absolute");
    expect(indicatorEn?.className).toContain("inset-0");

    const spinnerClasses = (
      indicatorEn?.querySelector('[aria-hidden="true"]')?.className ?? ""
    ).split(/\s+/);
    expect(spinnerClasses).toContain("motion-safe:animate-spin");
    expect(spinnerClasses).not.toContain("animate-spin");
    expect(anchorEn?.textContent).toBe("A3 Loading…");

    harness.unmount();
    harness.render(
      <I18nProvider initialLocale="de">
        <OnDemandLink href="/de/autobahn/a3">A3</OnDemandLink>
      </I18nProvider>,
    );

    const anchorDe = harness.container.querySelector("a");
    expect(anchorDe?.textContent).toBe("A3 Wird geladen…");
    expect(anchorDe?.querySelector('[data-link-pending="true"]')?.getAttribute("role")).toBe(
      "status",
    );
  });

  it("keeps link content visible and positions the spinner in the corner when indicator='corner'", () => {
    useLinkStatusMock.mockReturnValue({ pending: true });

    harness.render(
      <OnDemandLink href="/en/route/munich-stuttgart" indicator="corner">
        <span data-testid="route-title">Munich → Stuttgart</span>
      </OnDemandLink>,
    );

    const title = harness.container.querySelector('[data-testid="route-title"]');
    expect(title).not.toBeNull();
    expect(title?.className).not.toContain("opacity-0");
    expect(harness.container.querySelector(".opacity-0")).toBeNull();

    const indicator = harness.container.querySelector('[data-link-pending="true"]');
    expect(indicator).not.toBeNull();
    expect(indicator?.className).toContain("right-4");
    expect(indicator?.className).toContain("top-3.5");
    expect(indicator?.className).not.toContain("inset-0");
  });

  it("enforces prefetch={false} and consistent pending styling across TripPlannerForm, CorridorPicker, and TripSummaryBanner while leaving directory links prefetchable", () => {
    useLinkStatusMock.mockReturnValue({ pending: false });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createSampleTripResponse() }} />,
    );

    const detailLinks = recordedLinks.filter((link) => /^\/en\/(route|autobahn)\//.test(link.href));
    expect(detailLinks.some((link) => link.href.startsWith("/en/route/"))).toBe(true);
    expect(detailLinks.some((link) => link.href.startsWith("/en/autobahn/"))).toBe(true);
    for (const link of detailLinks) {
      expect(link.prefetch, `expected prefetch={false} on ${link.href}`).toBe(false);
      expect(link.className, `expected pending surface style class on ${link.href}`).toContain(
        "has-[[data-link-pending=true]]:",
      );
    }

    const directoryLinks = recordedLinks.filter((link) => link.href === "/en/autobahn");
    expect(directoryLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of directoryLinks) {
      expect(link.prefetch, "expected directory link to keep default prefetch").not.toBe(false);
    }

    // Re-render with pending: true and confirm all 3 consumer surfaces display pending indicators
    harness.unmount();
    recordedLinks.length = 0;
    useLinkStatusMock.mockReturnValue({ pending: true });

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan: createSampleTripResponse() }} />,
    );

    const presetPending = harness.container.querySelectorAll(
      'a[href^="/en/route/"] [data-link-pending="true"]',
    );
    const corridorQuickPickPending = harness.container.querySelectorAll(
      'a[href^="/en/autobahn/"]:not([data-autobahn-pill]) [data-link-pending="true"]',
    );
    const summaryPillPending = harness.container.querySelectorAll(
      'a[data-autobahn-pill] [data-link-pending="true"]',
    );

    expect(presetPending.length).toBe(FEATURED_ROUTE_PRESETS.length);
    expect(corridorQuickPickPending.length).toBe(MAJOR_AUTOBAHN_IDS.length);
    expect(summaryPillPending.length).toBe(2);
  });
});
