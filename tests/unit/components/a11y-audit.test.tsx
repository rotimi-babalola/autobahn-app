// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubpageBreadcrumb } from "@/components/SubpageBreadcrumb";
import { MAP_LAYER_IDS } from "@/components/map-markers";
import { createMapLibreMockState } from "./maplibre-mock";
import {
  clickMapMarker,
  createMapLibreModuleMock,
  createRichTripPlan,
  mountReadyAppShell,
  stubResizeObserver,
} from "./map-test-helpers";
import { createComponentTestHarness } from "./test-helpers";
import { getTimelineTabs } from "./timeline-test-fixtures";

const maplibreMockState = vi.hoisted(() => ({
  state: null as ReturnType<typeof createMapLibreMockState> | null,
}));

function getMapLibreMockState() {
  if (!maplibreMockState.state) {
    maplibreMockState.state = createMapLibreMockState();
  }
  return maplibreMockState.state;
}

vi.mock("maplibre-gl", () => createMapLibreModuleMock(getMapLibreMockState));

describe("WCAG AA contrast, focus, mobile layering, and touch-target audit (#103)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
    getMapLibreMockState().reset();
    stubResizeObserver();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ roads: ["A1", "A3", "A7"] }),
      }),
    );
  });

  afterEach(() => {
    harness.teardown();
  });

  it("uses AA-compliant (>= 3:1) UI indicator tokens for roadwork/moderate dots, borders, inactive layer pills, and the mobile sheet grab handle", async () => {
    const basePlan = createRichTripPlan("e10");
    const moderatePlan = {
      ...basePlan,
      intelligence: {
        ...basePlan.intelligence,
        summary: {
          overallRisk: "moderate" as const,
          reasons: ["roadworks_active" as const],
        },
        holidayAdvisories: [
          {
            state: "BY" as const,
            kind: "school_vacation" as const,
            name: "Sommerferien Bayern",
            startDate: "2026-08-01",
            endDate: "2026-09-14",
            congestionRisk: "moderate" as const,
          },
        ],
      },
    };

    await mountReadyAppShell(harness, getMapLibreMockState(), moderatePlan);

    // 1. Moderate summary banner uses dark amber indicator/border on light #fffbeb/#ffffff surfaces (6.84:1 / 7.09:1 >= 3:1)
    const banner = harness.container.querySelector<HTMLElement>('[data-risk-level="moderate"]');
    expect(banner).not.toBeNull();
    expect(banner?.className).toContain("border-status-roadwork-text");

    const riskPill = banner?.querySelector<HTMLElement>('[data-risk-pill="moderate"]');
    expect(riskPill?.className).toContain("border-status-roadwork-text");
    const riskDot = riskPill?.querySelector<HTMLElement>('span[aria-hidden="true"]');
    expect(riskDot?.className).toContain("bg-status-roadwork-text");

    // 2. Roadwork category badge dot (in the map selection popup where mixed marker types open) uses dark amber on light #fffbeb tint (>= 3:1)
    act(() => {
      getTimelineTabs(harness.container)[2]?.click();
    });
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show on map: Bridge work Würzburg"]')
        ?.click();
    });
    const roadworkBadge = harness.container.querySelector<HTMLElement>(
      '[data-map-popup="roadwork"] [data-category-badge="roadwork"]',
    );
    const roadworkDot = roadworkBadge?.querySelector<HTMLElement>('span[aria-hidden="true"]');
    expect(roadworkDot?.className).toContain("bg-status-roadwork-text");

    // 3. Inactive Roadworks map layer pill switches its dot from #f59e0b (2.15:1 on white) to #92400e (7.09:1 on white)
    const hideRoadworksBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide Roadworks on map"]',
    );
    expect(hideRoadworksBtn).not.toBeNull();
    expect(hideRoadworksBtn?.querySelector('span[aria-hidden="true"]')?.className).toContain(
      "bg-status-roadwork",
    );

    act(() => {
      hideRoadworksBtn?.click();
    });

    const showRoadworksBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show Roadworks on map"]',
    );
    expect(showRoadworksBtn).not.toBeNull();
    expect(showRoadworksBtn?.querySelector('span[aria-hidden="true"]')?.className).toContain(
      "bg-status-roadwork-text",
    );

    // 4. Mobile sheet grab handle uses >= 3:1 monochrome ink-hairline (#4b4b4b, 8.72:1 on white) instead of 1.30:1 surface-pressed
    const sheetToggleBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand planning panel"]',
    );
    const grabHandle = sheetToggleBtn?.querySelector<HTMLElement>('span[aria-hidden="true"]');
    expect(grabHandle?.className).toContain("bg-ink-hairline");
    expect(grabHandle?.className).not.toContain("bg-surface-pressed");

    // 5. No component renders low-contrast ink-muted (#afafaf, 2.19:1 on white)
    expect(harness.container.innerHTML).not.toContain("text-ink-muted");
    expect(harness.container.innerHTML).not.toContain("bg-ink-muted");
  });

  it("positions the floating map layer toggle bar below the fixed mobile header and bounds the map selection dialog cleanly between layer toggles and bottom sheet", async () => {
    await mountReadyAppShell(harness, getMapLibreMockState(), createRichTripPlan("e10"));

    // Fixed mobile header sits at top-3 z-30 (~70px tall -> bottom ~82px)
    const header = harness.container.querySelector("header");
    expect(header?.className).toContain("fixed");
    expect(header?.className).toContain("top-3");
    expect(header?.className).toContain("z-30");

    // Floating map layer overlay wrapper clears the fixed mobile header (top-24 = 96px on < lg, lg:top-4 on desktop)
    const layerGroup = harness.container.querySelector<HTMLElement>(
      '[role="group"][aria-label="Map layers"]',
    );
    const layerOverlay = layerGroup?.parentElement;
    expect(layerOverlay).not.toBeNull();
    expect(layerOverlay?.className).toContain("top-24");
    expect(layerOverlay?.className).toContain("lg:top-4");
    expect(layerOverlay?.className).not.toContain("top-3");
    expect(layerOverlay?.className).not.toContain("sm:top-4");

    // Open map selection details dialog and verify mobile bottom clearance & max-height stay between bottom sheet and top layer bar
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Show on map: Aral Autohof"]')
        ?.click();
    });
    const dialog = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="fuel_stop"]',
    );
    expect(dialog).not.toBeNull();
    expect(dialog?.parentElement?.className).toContain("bottom-[128px]");
    expect(dialog?.parentElement?.className).toContain("lg:bottom-4");
    expect(dialog?.className).toContain("max-h-[calc(100dvh-19rem)]");
  });

  it("preserves crisp unclipped focus-visible outlines on inputs, selects, and scroll containers, and enforces >=44x44px hit areas on every interactive control", async () => {
    await mountReadyAppShell(harness, getMapLibreMockState(), createRichTripPlan("e10"));

    // 1. Horizontal & vertical scroll containers include padding so 2px + 2px offset outlines are never clipped
    const layerGroup = harness.container.querySelector<HTMLElement>(
      '[role="group"][aria-label="Map layers"]',
    );
    expect(layerGroup?.className).toContain("px-2");
    expect(layerGroup?.className).toContain("py-2");

    const sheetToggleBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse planning panel"]',
    );
    expect(sheetToggleBtn?.parentElement?.className).toContain("px-2");
    expect(sheetToggleBtn?.parentElement?.className).toContain("pt-1");

    const sheetBodyId = sheetToggleBtn?.getAttribute("aria-controls");
    const sheetBody = sheetBodyId ? document.getElementById(sheetBodyId) : null;
    expect(sheetBody?.className).toContain("pt-2");

    // 2. Inputs and selects do NOT suppress their own focus outlines via focus:outline-none
    const formInputs = Array.from(
      harness.container.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select"),
    );
    expect(formInputs.length).toBeGreaterThanOrEqual(3);
    for (const control of formInputs) {
      expect(control.className).not.toContain("focus:outline-none");
    }

    // Also verify CorridorPicker <select> once switched to Corridor Explorer mode
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[role="tab"]:nth-of-type(2)')
        ?.click();
    });
    const corridorSelect = harness.container.querySelector<HTMLSelectElement>("select");
    expect(corridorSelect).not.toBeNull();
    expect(corridorSelect?.className).not.toContain("focus:outline-none");

    // Switch back to Trip Planner mode
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[role="tab"]:nth-of-type(1)')
        ?.click();
    });

    // 3. Every interactive button, link, input, and select meets >= 44x44px hit-area classes
    // including crawlable navigation links in AppHeader, TripPlannerForm, CorridorPicker, and TripSummaryBanner
    expect(
      harness.container.querySelector(
        'header nav[aria-label="Primary navigation"] a[href="/en/autobahn"]',
      ),
    ).not.toBeNull();
    expect(harness.container.querySelector('a[href="/en/route/munich-hamburg"]')).not.toBeNull();
    expect(harness.container.querySelector('a[href="/en/autobahn/a3"]')).not.toBeNull();
    expect(harness.container.querySelector('a[data-autobahn-pill="A3"]')).not.toBeNull();

    const interactiveControls = Array.from(
      harness.container.querySelectorAll<HTMLElement>("button, a, input, select"),
    );
    expect(interactiveControls.length).toBeGreaterThan(25);
    for (const control of interactiveControls) {
      const cls = control.className;
      expect(cls, `Control ${control.tagName} "${control.textContent?.trim()}" min-h`).toContain(
        "min-h-[44px]",
      );
      const hasMinWidth =
        cls.includes("min-w-[44px]") ||
        cls.includes("min-w-[76px]") ||
        cls.includes("w-full") ||
        cls.includes("flex-1");
      expect(
        hasMinWidth,
        `Control ${control.tagName} "${control.textContent?.trim() || control.getAttribute("aria-label")}" width`,
      ).toBe(true);
    }

    // 4. SubpageBreadcrumb renders accessible nav landmark, aria-current="page", and >=44x44px link
    harness.unmount();
    harness.render(<SubpageBreadcrumb locale="de" currentLabel="A3" />);
    const breadcrumbNav = harness.container.querySelector<HTMLElement>(
      'nav[aria-label="Brotkrümelnavigation"]',
    );
    expect(breadcrumbNav).not.toBeNull();
    const backLink = breadcrumbNav?.querySelector<HTMLAnchorElement>('a[href="/de/autobahn"]');
    expect(backLink?.textContent?.trim()).toBe("Alle Autobahnen");
    expect(backLink?.className).toContain("min-h-[44px]");
    expect(backLink?.className).toContain("min-w-[44px]");
    expect(breadcrumbNav?.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe("A3");
  });

  it("maintains visible keyboard focus continuity when opening and dismissing the map selection details dialog via Escape and Close button on desktop and mobile", async () => {
    const map = await mountReadyAppShell(
      harness,
      getMapLibreMockState(),
      createRichTripPlan("e10"),
    );

    const showOnMapBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: Aral Autohof"]',
    );
    expect(showOnMapBtn).not.toBeNull();

    // 1. Desktop: trigger stays visible -> opening moves focus into dialog; Escape restores focus to trigger
    act(() => {
      showOnMapBtn!.focus();
      showOnMapBtn!.click();
    });
    const dialog = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="fuel_stop"]',
    );
    expect(dialog).not.toBeNull();
    expect(dialog?.contains(document.activeElement)).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(document.activeElement).toBe(showOnMapBtn);

    // 2. Desktop: dismissing via Close button restores focus to trigger
    act(() => {
      showOnMapBtn!.focus();
      showOnMapBtn!.click();
    });
    const closeBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close details"]',
    );
    expect(closeBtn).not.toBeNull();
    act(() => {
      closeBtn!.focus();
      closeBtn!.click();
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(document.activeElement).toBe(showOnMapBtn);

    // 3. Mobile (collapsed sheet hides trigger -> checkVisibility() returns false):
    // dismissing via Escape falls back to a clear visible map layer toggle instead of document.body
    const firstLayerToggle = harness.container.querySelector<HTMLButtonElement>(
      '[role="group"][aria-label="Map layers"] button',
    );
    expect(firstLayerToggle).not.toBeNull();

    const originalCheckVisibility = showOnMapBtn!.checkVisibility;
    Object.defineProperty(showOnMapBtn!, "checkVisibility", {
      configurable: true,
      value: () => false,
    });
    try {
      act(() => {
        showOnMapBtn!.focus();
        showOnMapBtn!.click();
      });
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
      expect(document.activeElement).toBe(firstLayerToggle);
      expect(document.activeElement).not.toBe(document.body);
    } finally {
      if (originalCheckVisibility === undefined) {
        delete (showOnMapBtn as { checkVisibility?: unknown }).checkVisibility;
      } else {
        Object.defineProperty(showOnMapBtn!, "checkVisibility", {
          configurable: true,
          value: originalCheckVisibility,
        });
      }
    }

    // 4. Opened via map marker click (no button trigger) -> Close button falls back to visible map control
    (document.activeElement as HTMLElement | null)?.blur?.();
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]);
    const markerCloseBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close details"]',
    );
    act(() => {
      markerCloseBtn!.focus();
      markerCloseBtn!.click();
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(document.activeElement).toBe(firstLayerToggle);

    // 5. Switching EN -> DE while popup is open preserves focus on the language toggle button
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]);
    const deLangBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Switch language to German"]',
    );
    expect(deLangBtn).not.toBeNull();
    act(() => {
      deLangBtn!.focus();
      deLangBtn!.click();
    });
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();
    expect(document.activeElement).toBe(deLangBtn);

    // Switch back to EN before testing layer hide
    const enLangBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sprache auf Englisch umstellen"]',
    );
    act(() => {
      enLangBtn?.click();
    });

    // 6. Direct A -> B switch while dialog is already open updates the restore target to B
    // (even when switching across timeline tabs so A's trigger is unmounted)
    act(() => {
      showOnMapBtn!.focus();
      showOnMapBtn!.click();
    });
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();

    act(() => {
      getTimelineTabs(harness.container)[2]?.click();
    });
    const roadworkShowBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: Bridge work Würzburg"]',
    );
    expect(roadworkShowBtn).not.toBeNull();
    act(() => {
      roadworkShowBtn!.focus();
      roadworkShowBtn!.click();
    });
    const switchedDialog = harness.container.querySelector<HTMLElement>(
      '[role="dialog"][data-map-popup="roadwork"]',
    );
    expect(switchedDialog).not.toBeNull();
    expect(switchedDialog?.contains(document.activeElement)).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(document.activeElement).toBe(roadworkShowBtn);

    // 7. Disabled fieldset ancestor on trigger falls back to visible map layer control
    const fieldset = document.createElement("fieldset");
    fieldset.disabled = true;
    roadworkShowBtn!.parentElement!.insertBefore(fieldset, roadworkShowBtn!);
    fieldset.appendChild(roadworkShowBtn!);
    try {
      // Simulate opening while enabled, then becoming disabled via fieldset before Escape
      fieldset.disabled = false;
      act(() => {
        roadworkShowBtn!.focus();
        roadworkShowBtn!.click();
      });
      fieldset.disabled = true;
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
      expect(document.activeElement).toBe(firstLayerToggle);
    } finally {
      fieldset.disabled = false;
      fieldset.parentElement?.insertBefore(roadworkShowBtn!, fieldset);
      fieldset.remove();
    }

    // 8. Hiding the focused layer via its toggle button keeps focus on that toggle button
    clickMapMarker(map, MAP_LAYER_IDS.stops.points, "fuel_stop", "fuel-1", [10.47, 49.77]);
    const hideStopsBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide Fuel / EV on map"]',
    );
    expect(hideStopsBtn).not.toBeNull();
    act(() => {
      hideStopsBtn!.focus();
      hideStopsBtn!.click();
    });
    expect(harness.container.querySelector("[data-map-popup]")).toBeNull();
    expect(document.activeElement).toBe(hideStopsBtn);
  });

  it("marks the map region inert when the mobile List sheet covers it and prevents Escape from moving focus behind the sheet", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    await mountReadyAppShell(harness, getMapLibreMockState(), createRichTripPlan("e10"));

    const mapSection = harness.container.querySelector<HTMLElement>(
      'section[aria-label="Interactive Autobahn map"]',
    );
    expect(mapSection).not.toBeNull();
    // Mobile opens in List view, so the obscured map section is inert
    expect(mapSection?.hasAttribute("inert")).toBe(true);

    // Activating "Show on map" collapses the mobile sheet to Map view and removes inert
    const showOnMapBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Show on map: Aral Autohof"]',
    );
    act(() => {
      showOnMapBtn!.focus();
      showOnMapBtn!.click();
    });
    expect(mapSection?.hasAttribute("inert")).toBe(false);
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();

    // Expanding the mobile List sheet covers the map again and marks it inert
    const expandSheetBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Expand planning panel"]',
    );
    expect(expandSheetBtn).not.toBeNull();
    act(() => {
      expandSheetBtn!.focus();
      expandSheetBtn!.click();
    });
    expect(mapSection?.hasAttribute("inert")).toBe(true);

    // Pressing Escape while using the expanded mobile List sheet must NOT steal focus onto hidden map controls
    const collapseSheetBtn = harness.container.querySelector<HTMLButtonElement>(
      'button[aria-label="Collapse planning panel"]',
    );
    act(() => {
      collapseSheetBtn!.focus();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(harness.container.querySelector('[data-map-popup="fuel_stop"]')).not.toBeNull();
    expect(document.activeElement).toBe(collapseSheetBtn);
  });
});
