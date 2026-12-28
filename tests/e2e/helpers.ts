import type { Locator, Page, Response, TestInfo } from "@playwright/test";
import { OPENFREEMAP_POSITRON_STYLE_URL } from "@/components/map-geometry";
import { type E2EApiRecorder, expect } from "./fixtures";

export interface ViewportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WaitForApiResponseOptions {
  readonly path: string;
  readonly method?: "GET" | "POST";
  readonly query?: Readonly<Record<string, string>>;
  readonly status?: number;
}

export const LOCAL_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function isMobileProject(testInfo: TestInfo): boolean {
  return testInfo.project.name === "mobile-chromium";
}

export function getRequiredViewport(page: Page): {
  readonly width: number;
  readonly height: number;
} {
  const viewport = page.viewportSize();
  expect(viewport, "Playwright viewport size should be defined").not.toBeNull();
  if (viewport === null) {
    throw new Error("Playwright viewport size was unexpectedly null.");
  }
  return viewport;
}

/**
 * Waits for client hydration by checking the departure datetime-local input, which
 * AppShell populates exclusively inside a client-only useEffect (locale-independent).
 */
export async function waitForHydratedApp(page: Page): Promise<void> {
  await expect(page.locator('input[type="datetime-local"]').first()).toHaveValue(
    LOCAL_DATETIME_PATTERN,
  );
}

export async function gotoHydratedApp(page: Page, path = "/en"): Promise<void> {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await waitForHydratedApp(page);
}

export async function reloadHydratedApp(page: Page): Promise<void> {
  await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHydratedApp(page);
}

export function waitForApiResponse(
  page: Page,
  { path, method = "GET", query, status = 200 }: WaitForApiResponseOptions,
): Promise<Response> {
  return page.waitForResponse((response) => {
    if (response.request().method() !== method || response.status() !== status) {
      return false;
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(response.url());
    } catch {
      return false;
    }
    if (parsedUrl.pathname !== path) {
      return false;
    }
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (parsedUrl.searchParams.get(key) !== value) {
          return false;
        }
      }
    }
    return true;
  });
}

export function waitForMapStyleResponse(page: Page): Promise<Response> {
  return page.waitForResponse(
    (response) => response.url() === OPENFREEMAP_POSITRON_STYLE_URL && response.status() === 200,
  );
}

export async function expectMapReady(page: Page, offlineApi: E2EApiRecorder): Promise<Locator> {
  const mapRegion = page.getByRole("region", { name: "Interactive Autobahn map" });
  await expect(mapRegion.locator('[data-map-canvas="true"]')).toHaveAttribute(
    "data-map-style-ready",
    "true",
  );
  expect(offlineApi.mapStyleRequests).toContain(OPENFREEMAP_POSITRON_STYLE_URL);
  return mapRegion;
}

async function getRequiredBoundingBox(locator: Locator, label: string): Promise<ViewportRect> {
  const box = await locator.boundingBox();
  expect(box, `${label} should have a visible bounding box`).not.toBeNull();
  if (box === null) {
    throw new Error(`${label} did not produce a bounding box.`);
  }
  return box;
}

export async function selectAutocompletePlace(
  panel: Locator,
  fieldLabel: "Origin" | "Destination",
  query: string,
  optionLabel: string,
): Promise<void> {
  const input = panel.getByRole("combobox", { name: fieldLabel });
  await input.click();
  await input.fill(query);

  const listbox = panel.getByRole("listbox", { name: fieldLabel });
  await expect(listbox).toBeVisible();
  await listbox.getByRole("option", { name: optionLabel }).click();
  await expect(input).toHaveValue(optionLabel);
}

export async function expectWithinViewport(
  locator: Locator,
  viewport: { readonly width: number; readonly height: number },
  label: string,
): Promise<ViewportRect> {
  const box = await getRequiredBoundingBox(locator, label);
  expect(box.width, `${label} width should be positive`).toBeGreaterThan(0);
  expect(box.height, `${label} height should be positive`).toBeGreaterThan(0);
  expect(box.x, `${label} left edge should not clip off-screen`).toBeGreaterThanOrEqual(0);
  expect(box.y, `${label} top edge should not clip off-screen`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${label} right edge should stay within viewport`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(
    box.y + box.height,
    `${label} bottom edge should stay within viewport`,
  ).toBeLessThanOrEqual(viewport.height + 1);
  return box;
}

export async function expectMobileMapLayeringClearance(
  page: Page,
  stopDialog: Locator,
): Promise<void> {
  const viewport = getRequiredViewport(page);
  const headerBox = await expectWithinViewport(page.locator("header"), viewport, "Mobile header");
  const layerBox = await expectWithinViewport(
    page.getByRole("group", { name: "Map layers" }),
    viewport,
    "Map layer toggles",
  );
  const dialogBox = await expectWithinViewport(stopDialog, viewport, "Map selection dialog");
  const sheetBox = await expectWithinViewport(
    page.getByRole("complementary", { name: "Trip planning and results" }),
    viewport,
    "Mobile bottom sheet",
  );

  expect(
    headerBox.y + headerBox.height,
    "Mobile header must clear map layer toggles without overlap",
  ).toBeLessThanOrEqual(layerBox.y);
  expect(
    layerBox.y + layerBox.height,
    "Map layer toggles must clear map selection dialog without overlap",
  ).toBeLessThanOrEqual(dialogBox.y);
  expect(
    dialogBox.y + dialogBox.height,
    "Map selection dialog must clear collapsed mobile bottom sheet without overlap",
  ).toBeLessThanOrEqual(sheetBox.y);
}

export async function planStandardTrip(
  page: Page,
  options?: {
    readonly vehicleLabel?: "E10" | "E5" | "Diesel" | "EV";
    readonly departureLocal?: string;
  },
): Promise<void> {
  const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
  const departureInput = tripPanel.getByLabel("Departure");
  await expect(departureInput).toHaveValue(LOCAL_DATETIME_PATTERN);

  await selectAutocompletePlace(tripPanel, "Origin", "Frankfurt", "Frankfurt am Main, Hessen");
  await selectAutocompletePlace(tripPanel, "Destination", "Würzburg", "Würzburg, Bayern");

  if (options?.departureLocal) {
    await departureInput.fill(options.departureLocal);
  }

  if (options?.vehicleLabel) {
    const vehicleGroup = tripPanel.getByRole("radiogroup", { name: "Vehicle fuel / power" });
    const radio = vehicleGroup.getByRole("radio", { name: options.vehicleLabel, exact: true });
    await radio.click();
    await expect(radio).toHaveAttribute("aria-checked", "true");
  }

  const tripResponsePromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
  await tripPanel.getByRole("button", { name: "Plan trip" }).click();
  await tripResponsePromise;
}

export async function tabUntilFocused(
  page: Page,
  target: Locator,
  options?: {
    readonly direction?: "forward" | "backward";
    readonly maxTabs?: number;
    readonly label?: string;
  },
): Promise<void> {
  const direction = options?.direction ?? "forward";
  const maxTabs = options?.maxTabs ?? 90;
  const key = direction === "forward" ? "Tab" : "Shift+Tab";
  const label = options?.label ?? "target control";

  await expect(target, `${label} should match exactly one attached element`).toHaveCount(1);

  for (let step = 0; step <= maxTabs; step += 1) {
    const isFocused = await target.evaluate((el) => el === document.activeElement);
    if (isFocused) {
      return;
    }
    if (step === maxTabs) {
      break;
    }
    await page.keyboard.press(key);
  }

  const activeDescription = await page.evaluate(() => {
    const active = document.activeElement;
    if (!active) {
      return "null";
    }
    const tag = active.tagName.toLowerCase();
    const role = active.getAttribute("role");
    const ariaLabel = active.getAttribute("aria-label");
    const text = active.textContent?.trim().slice(0, 60) ?? "";
    return `<${tag} role=${JSON.stringify(role)} aria-label=${JSON.stringify(ariaLabel)} text=${JSON.stringify(text)}>`;
  });

  throw new Error(
    `Failed to reach ${label} via ${key} within ${maxTabs} presses. Last activeElement: ${activeDescription}`,
  );
}

export async function expectFocusVisibleOutline(locator: Locator, label: string): Promise<void> {
  await expect(locator, `${label} should be focused`).toBeFocused();
  await expect(locator, `${label} should render a solid focus outline`).toHaveCSS(
    "outline-style",
    "solid",
  );
  await expect(locator, `${label} should render a 2px focus outline`).toHaveCSS(
    "outline-width",
    "2px",
  );
  await expect(locator, `${label} should render a #000000 focus outline`).toHaveCSS(
    "outline-color",
    "rgb(0, 0, 0)",
  );

  const inspection = await locator.evaluate((el) => {
    const matchesFocusVisible = el.matches(":focus-visible");
    const style = window.getComputedStyle(el);
    const outlineWidthPx = Number.parseFloat(style.outlineWidth) || 0;
    const outlineOffsetPx = Number.parseFloat(style.outlineOffset) || 0;
    const outwardPx = Math.max(0, outlineWidthPx + outlineOffsetPx);

    const rect = el.getBoundingClientRect();
    const outlineLeft = rect.left - outwardPx;
    const outlineRight = rect.right + outwardPx;
    const outlineTop = rect.top - outwardPx;
    const outlineBottom = rect.bottom + outwardPx;

    const clippedBy: string[] = [];
    const tolerance = 0.5;

    if (
      outlineLeft < -tolerance ||
      outlineTop < -tolerance ||
      outlineRight > window.innerWidth + tolerance ||
      outlineBottom > window.innerHeight + tolerance
    ) {
      clippedBy.push(
        `viewport(${window.innerWidth}x${window.innerHeight}) vs outline(${outlineLeft.toFixed(1)},${outlineTop.toFixed(1)},${outlineRight.toFixed(1)},${outlineBottom.toFixed(1)})`,
      );
    }

    const clippingValues = new Set(["hidden", "clip", "auto", "scroll"]);
    let parent = style.position === "fixed" ? null : el.parentElement;
    while (parent && parent !== document.documentElement) {
      const parentStyle = window.getComputedStyle(parent);
      const clipsX = clippingValues.has(parentStyle.overflowX);
      const clipsY = clippingValues.has(parentStyle.overflowY);
      if (clipsX || clipsY) {
        const parentRect = parent.getBoundingClientRect();
        if (
          clipsX &&
          (outlineLeft < parentRect.left - tolerance || outlineRight > parentRect.right + tolerance)
        ) {
          clippedBy.push(
            `${parent.tagName.toLowerCase()}[overflow-x:${parentStyle.overflowX}](${parentRect.left.toFixed(1)}..${parentRect.right.toFixed(1)} vs ${outlineLeft.toFixed(1)}..${outlineRight.toFixed(1)})`,
          );
        }
        if (
          clipsY &&
          (outlineTop < parentRect.top - tolerance || outlineBottom > parentRect.bottom + tolerance)
        ) {
          clippedBy.push(
            `${parent.tagName.toLowerCase()}[overflow-y:${parentStyle.overflowY}](${parentRect.top.toFixed(1)}..${parentRect.bottom.toFixed(1)} vs ${outlineTop.toFixed(1)}..${outlineBottom.toFixed(1)})`,
          );
        }
      }
      if (parentStyle.position === "fixed") {
        break;
      }
      parent = parent.parentElement;
    }

    return {
      matchesFocusVisible,
      clippedBy,
    };
  });

  expect(inspection.matchesFocusVisible, `${label} should match :focus-visible`).toBe(true);
  expect(inspection.clippedBy, `${label} focus outline should not be clipped`).toEqual([]);
}

export async function expectTouchTargetAtLeast44(locator: Locator, label: string): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const box = await getRequiredBoundingBox(locator, label);
  expect(box.width, `${label} touch target width should be >= 44px`).toBeGreaterThanOrEqual(44);
  expect(box.height, `${label} touch target height should be >= 44px`).toBeGreaterThanOrEqual(44);
}

export async function expectNoPointerInterception(locator: Locator, label: string): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const hitResult = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const topElement = document.elementFromPoint(cx, cy);
    const matches = topElement !== null && (el === topElement || el.contains(topElement));
    return {
      matches,
      topTag: topElement?.tagName.toLowerCase() ?? "null",
      topAriaLabel: topElement?.getAttribute("aria-label") ?? null,
      topText: topElement?.textContent?.trim().slice(0, 60) ?? null,
    };
  });

  expect(
    hitResult.matches,
    `${label} center should not be intercepted by another element (got <${hitResult.topTag} aria-label=${JSON.stringify(hitResult.topAriaLabel)} text=${JSON.stringify(hitResult.topText)}>)`,
  ).toBe(true);
}
