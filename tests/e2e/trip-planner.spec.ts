import type { Locator } from "@playwright/test";
import { OPENFREEMAP_POSITRON_STYLE_URL } from "@/components/map-geometry";
import { expect, test } from "./fixtures";

interface ViewportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function selectAutocompletePlace(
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

async function expectWithinViewport(
  locator: Locator,
  viewport: { readonly width: number; readonly height: number },
  label: string,
): Promise<ViewportRect> {
  const box = await locator.boundingBox();
  expect(box, `${label} should have a visible bounding box`).not.toBeNull();
  if (box === null) {
    throw new Error(`${label} did not produce a bounding box.`);
  }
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

test.describe("Core A->B Trip Planner E2E", () => {
  test("renders interactive shell within 1.5s and initializes real MapLibre canvas offline", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const mapStyleResponsePromise = page.waitForResponse(
      (response) => response.url() === OPENFREEMAP_POSITRON_STYLE_URL && response.status() === 200,
    );

    const startMs = Date.now();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const heading = page.getByRole("heading", { level: 1, name: "Autobahn Co-Pilot" });
    const modeSwitcher = page.getByRole("tablist", { name: "Planning mode" });
    const tripTab = modeSwitcher.getByRole("tab", { name: "Trip Planner" });
    const corridorTab = modeSwitcher.getByRole("tab", { name: "Corridor Explorer" });
    const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
    const departureInput = tripPanel.getByLabel("Departure");

    await Promise.all([
      expect(heading).toBeVisible(),
      expect(modeSwitcher).toBeVisible(),
      expect(tripTab).toBeEnabled(),
      expect(corridorTab).toBeEnabled(),
      expect(tripTab).toHaveAttribute("aria-selected", "true"),
      expect(corridorTab).toHaveAttribute("aria-selected", "false"),
      expect(departureInput).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    ]);

    const readyElapsedMs = Date.now() - startMs;
    expect(readyElapsedMs, "Initial local shell should be interactive under 1.5s").toBeLessThan(
      1500,
    );

    if (testInfo.project.name === "mobile-chromium") {
      const mobileSwitcher = page.getByRole("group", { name: "View mode" });
      await mobileSwitcher.getByRole("button", { name: "Map", exact: true }).click();
    }

    await mapStyleResponsePromise;
    expect(offlineApi.mapStyleRequests).toContain(OPENFREEMAP_POSITRON_STYLE_URL);

    const mapRegion = page.getByRole("region", { name: "Interactive Autobahn map" });
    const mapContainer = mapRegion.locator('[data-map-canvas="true"]');
    await expect(mapContainer).toHaveAttribute("data-map-style-ready", "true");
    const mapCanvas = mapContainer.locator("canvas.maplibregl-canvas");
    await expect(mapCanvas).toBeVisible();
    await expect(mapRegion.locator("[data-map-fallback]")).toHaveCount(0);

    const canvasBox = await mapCanvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    if (canvasBox !== null) {
      expect(canvasBox.width).toBeGreaterThan(200);
      expect(canvasBox.height).toBeGreaterThan(200);
    }
  });

  test("plans an A->B trip end-to-end across summary, timeline, fuel stops, map layers, and selection dialog", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = testInfo.project.name === "mobile-chromium";
    const mapStyleResponsePromise = page.waitForResponse(
      (response) => response.url() === OPENFREEMAP_POSITRON_STYLE_URL && response.status() === 200,
    );

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
    const departureInput = tripPanel.getByLabel("Departure");
    await expect(departureInput).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    const fuelSection = page.getByRole("region", { name: "Off-exit fuel stops" });
    const wertheimCard = fuelSection.locator('[data-stop-id="fuel-a3-wertheim"]');
    const timelineSection = page.getByRole("region", { name: "Route events & conditions" });
    const timelineTabs = timelineSection.getByRole("tablist", {
      name: "Route events & conditions",
    });
    const closuresTab = timelineTabs.getByRole("tab", { name: /Closures\s+1/ });
    const controlsPanel = page.getByRole("complementary", {
      name: "Trip planning and results",
    });
    const stopDialog = page.getByRole("dialog", { name: "Selected map item: Autohof Wertheim" });

    await test.step("Select origin, destination, departure, and diesel vehicle, then submit trip", async () => {
      await selectAutocompletePlace(tripPanel, "Origin", "Frankfurt", "Frankfurt am Main, Hessen");
      await selectAutocompletePlace(tripPanel, "Destination", "Würzburg", "Würzburg, Bayern");

      await departureInput.fill("2026-11-15T10:30");

      const vehicleGroup = tripPanel.getByRole("radiogroup", { name: "Vehicle fuel / power" });
      await vehicleGroup.getByRole("radio", { name: "Diesel" }).click();
      await expect(vehicleGroup.getByRole("radio", { name: "Diesel" })).toHaveAttribute(
        "aria-checked",
        "true",
      );

      const tripResponsePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/trip") &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
      await tripPanel.getByRole("button", { name: "Plan trip" }).click();
      await tripResponsePromise;

      expect(offlineApi.geocodeRequests.length).toBeGreaterThanOrEqual(2);
      expect(offlineApi.tripRequests).toHaveLength(1);
      expect(offlineApi.tripRequests[0]).toMatchObject({
        origin: { lat: 50.1109, lon: 8.6821 },
        destination: { lat: 49.7913, lon: 9.9534 },
        vehicleType: "diesel",
      });
      expect(offlineApi.tripRequests[0]?.departureIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    await test.step("Verify trip risk summary banner", async () => {
      const summaryBanner = page.getByRole("region", { name: "Trip risk summary" });
      await expect(summaryBanner).toBeVisible();
      await expect(summaryBanner).toHaveAttribute("data-risk-level", "high");
      await expect(summaryBanner.getByText("Expect Delays")).toBeVisible();
      await expect(summaryBanner.getByText("Diesel")).toBeVisible();
      await expect(summaryBanner.getByText("118 km")).toBeVisible();
      await expect(summaryBanner.getByText("1 h 35 min")).toBeVisible();
      await expect(summaryBanner.locator('[data-autobahn-pill="A3"]')).toHaveText(/A3/);
      await expect(summaryBanner.locator('[data-autobahn-pill="A66"]')).toHaveText(/A66/);
      await expect(summaryBanner.getByText("Hesse, Bavaria")).toBeVisible();
      await expect(summaryBanner.getByRole("heading", { name: "Key factors" })).toBeVisible();
      await expect(
        summaryBanner.getByText("Active Autobahn closure along your route"),
      ).toBeVisible();
      await expect(
        summaryBanner.getByText("Severe official civil or weather warning active"),
      ).toBeVisible();
      await expect(
        summaryBanner.getByText("Heavy rain forecasted near your arrival window"),
      ).toBeVisible();
      await expect(
        summaryBanner.getByText("School holidays active in one or more crossed states"),
      ).toBeVisible();
    });

    await test.step("Verify fuel stop cards and demo prices notice", async () => {
      await expect(fuelSection).toBeVisible();
      await expect(fuelSection.getByText("Route avg 1.759 €/L")).toBeVisible();

      const demoPricesNotice = fuelSection.getByRole("note", {
        name: "Tankerkönig demo prices active",
      });
      await expect(demoPricesNotice).toBeVisible();
      await expect(demoPricesNotice.getByText("Demo prices", { exact: true })).toBeVisible();
      await expect(demoPricesNotice.getByText(/TANKERKOENIG_API_KEY/)).toBeVisible();

      await expect(wertheimCard).toBeVisible();
      await expect(wertheimCard.getByRole("heading", { name: "Autohof Wertheim" })).toBeVisible();
      await expect(wertheimCard.locator('[data-stop-brand="true"]')).toHaveText("ARAL");
      await expect(wertheimCard.getByText("1.699 €/L")).toBeVisible();
      await expect(wertheimCard.getByText("-6 ct/L vs avg")).toBeVisible();
      await expect(wertheimCard.getByText("1.4 km off route")).toBeVisible();
      await expect(wertheimCard.getByText("At 82 km")).toBeVisible();
      await expect(wertheimCard.getByText("Open", { exact: true })).toBeVisible();

      const googleMapsLink = wertheimCard.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Google Maps",
      });
      await expect(googleMapsLink).toHaveAttribute(
        "href",
        "https://www.google.com/maps/dir/?api=1&destination=49.776,9.575",
      );
      await expect(googleMapsLink).toHaveAttribute("target", "_blank");
      await expect(googleMapsLink).toHaveAttribute("rel", "noopener noreferrer");

      const appleMapsLink = wertheimCard.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Apple Maps",
      });
      await expect(appleMapsLink).toHaveAttribute(
        "href",
        "https://maps.apple.com/?daddr=49.776,9.575&dirflg=d",
      );
      await expect(appleMapsLink).toHaveAttribute("target", "_blank");
      await expect(appleMapsLink).toHaveAttribute("rel", "noopener noreferrer");

      const closedCard = fuelSection.locator('[data-stop-id="fuel-a3-aschaffenburg"]');
      await expect(closedCard).toBeVisible();
      await expect(closedCard.locator('[data-stop-brand="true"]')).toHaveText("Shell");
      await expect(closedCard.getByText("1.789 €/L")).toBeVisible();
      await expect(closedCard.getByText("2.1 km off route")).toBeVisible();
      await expect(closedCard.getByText("Closed", { exact: true })).toBeVisible();
    });

    await test.step("Verify route events timeline across all six category tabs", async () => {
      await expect(timelineTabs).toBeVisible();

      // Closures tab is active by default when closures are present.
      await expect(closuresTab).toHaveAttribute("aria-selected", "true");
      await expect(
        timelineSection.getByRole("heading", {
          name: "A3 Frankfurt -> Würzburg: Full closure at Seligenstadt",
        }),
      ).toBeVisible();
      await expect(timelineSection.locator('[data-blocked-badge="true"]')).toHaveText("Blocked");

      // Warnings tab
      await timelineTabs.getByRole("tab", { name: /Warnings\s+1/ }).click();
      await expect(
        timelineSection.getByRole("heading", { name: "A3 Spessart: Slow-moving traffic" }),
      ).toBeVisible();

      // Roadworks tab
      await timelineTabs.getByRole("tab", { name: /Roadworks\s+2/ }).click();
      await expect(
        timelineSection.getByRole("heading", {
          name: "A3 Aschaffenburg-Ost: Bridge rehabilitation",
        }),
      ).toBeVisible();
      await expect(
        timelineSection.getByRole("heading", { name: "A3 Marktheidenfeld: Surface renewal" }),
      ).toBeVisible();

      // Official NINA/DWD Alerts tab
      await timelineTabs.getByRole("tab", { name: /Alerts\s+2/ }).click();
      await expect(
        timelineSection.getByRole("heading", {
          name: "Official DWD warning of heavy rainfall in Lower Franconia",
        }),
      ).toBeVisible();
      await expect(timelineSection.getByText("DWD Weather")).toBeVisible();
      await expect(
        timelineSection.getByRole("heading", {
          name: "NINA smoke advisory near Hanau industrial park",
        }),
      ).toBeVisible();
      await expect(timelineSection.getByText("NINA Civil Protection")).toBeVisible();

      // Holidays tab
      await timelineTabs.getByRole("tab", { name: /Holidays\s+1/ }).click();
      await expect(
        timelineSection.getByRole("heading", { name: "Herbstferien Bayern" }),
      ).toBeVisible();
      await expect(timelineSection.getByText("School holidays")).toBeVisible();
      await expect(timelineSection.getByText("Congestion risk: Caution")).toBeVisible();

      // Weather tab
      await timelineTabs.getByRole("tab", { name: /Weather\s+2/ }).click();
      await expect(timelineSection.getByText("7.5 °C")).toBeVisible();
      await expect(timelineSection.getByText("6.2 mm")).toBeVisible();
      await expect(timelineSection.getByText("42 km/h")).toBeVisible();
      await expect(timelineSection.getByText("3.5 km")).toBeVisible();
      await expect(timelineSection.getByText("Heavy rain")).toBeVisible();
      await expect(timelineSection.getByText("6 °C")).toBeVisible();
    });

    await test.step("Show fuel stop on map and verify selection dialog", async () => {
      await wertheimCard.getByRole("button", { name: "Show on map: Autohof Wertheim" }).click();

      if (isMobile) {
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");
        await expect(
          controlsPanel.getByRole("button", { name: "Expand planning panel" }),
        ).toHaveAttribute("aria-expanded", "false");
        const mobileSwitcher = page.getByRole("group", { name: "View mode" });
        await expect(
          mobileSwitcher.getByRole("button", { name: "Map", exact: true }),
        ).toHaveAttribute("aria-pressed", "true");
        await expect(
          mobileSwitcher.getByRole("button", { name: "List", exact: true }),
        ).toHaveAttribute("aria-pressed", "false");
      }

      await mapStyleResponsePromise;

      const mapRegion = page.getByRole("region", { name: "Interactive Autobahn map" });
      const mapCanvas = mapRegion.locator('[data-map-canvas="true"] canvas.maplibregl-canvas');
      await expect(mapCanvas).toBeVisible();
      await expect(mapRegion.locator("[data-map-fallback]")).toHaveCount(0);
      await expect(mapRegion.getByRole("status")).toHaveText(
        "Active route loaded: 118 km, 1 h 35 min",
      );

      await expect(stopDialog).toBeVisible();
      await expect(stopDialog.getByText("1.699 €/L")).toBeVisible();
      await expect(stopDialog.locator('[data-popup-demo-prices="true"]')).toBeVisible();
      await expect(
        stopDialog.getByRole("link", { name: "Navigate to Autohof Wertheim with Google Maps" }),
      ).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=49.776,9.575");
      await expect(
        stopDialog.getByRole("link", { name: "Navigate to Autohof Wertheim with Apple Maps" }),
      ).toHaveAttribute("href", "https://maps.apple.com/?daddr=49.776,9.575&dirflg=d");
    });

    await test.step("Verify map layer counts, mobile non-overlap, and layer toggles", async () => {
      const layerGroup = page.getByRole("group", { name: "Map layers" });
      await expect(layerGroup).toBeVisible();

      const closuresLayerButton = layerGroup.getByRole("button", { name: "Hide Closures on map" });
      const warningsLayerButton = layerGroup.getByRole("button", { name: "Hide Warnings on map" });
      const roadworksLayerButton = layerGroup.getByRole("button", {
        name: "Hide Roadworks on map",
      });
      const stopsLayerButton = layerGroup.getByRole("button", { name: "Hide Fuel / EV on map" });
      const weatherLayerButton = layerGroup.getByRole("button", { name: "Hide Weather on map" });

      await expect(closuresLayerButton).toHaveText(/Closures\s*1/);
      await expect(warningsLayerButton).toHaveText(/Warnings\s*1/);
      await expect(roadworksLayerButton).toHaveText(/Roadworks\s*2/);
      await expect(stopsLayerButton).toHaveText(/Fuel \/ EV\s*2/);
      await expect(weatherLayerButton).toHaveText(/Weather\s*2/);

      await expect(roadworksLayerButton).toHaveAttribute("aria-pressed", "true");

      if (isMobile) {
        const viewport = page.viewportSize();
        expect(viewport).not.toBeNull();
        if (viewport !== null) {
          const headerBox = await expectWithinViewport(
            page.locator("header"),
            viewport,
            "Mobile header",
          );
          const layerBox = await expectWithinViewport(layerGroup, viewport, "Map layer toggles");
          const dialogBox = await expectWithinViewport(
            stopDialog,
            viewport,
            "Map selection dialog",
          );
          const sheetBox = await expectWithinViewport(
            controlsPanel,
            viewport,
            "Mobile bottom sheet",
          );

          expect(
            headerBox.y + headerBox.height,
            "Mobile header should sit above map layer toggles without overlap",
          ).toBeLessThanOrEqual(layerBox.y);
          expect(
            layerBox.y + layerBox.height,
            "Map layer toggles should sit above map selection dialog without overlap",
          ).toBeLessThanOrEqual(dialogBox.y);
          expect(
            dialogBox.y + dialogBox.height,
            "Map selection dialog should sit above collapsed mobile bottom sheet without overlap",
          ).toBeLessThanOrEqual(sheetBox.y);
        }
      }

      await roadworksLayerButton.click();
      const showRoadworksButton = layerGroup.getByRole("button", { name: "Show Roadworks on map" });
      await expect(showRoadworksButton).toHaveAttribute("aria-pressed", "false");
      await showRoadworksButton.click();
      await expect(
        layerGroup.getByRole("button", { name: "Hide Roadworks on map" }),
      ).toHaveAttribute("aria-pressed", "true");

      // Dismiss the fuel stop details dialog via its close button.
      await stopDialog.getByRole("button", { name: "Close details" }).click();
      await expect(stopDialog).toHaveCount(0);
    });

    await test.step("Show road closure on map and verify mobile List/Map round-trip", async () => {
      if (isMobile) {
        const mobileSwitcher = page.getByRole("group", { name: "View mode" });
        await mobileSwitcher.getByRole("button", { name: "List", exact: true }).click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
        await expect(
          controlsPanel.getByRole("button", { name: "Collapse planning panel" }),
        ).toHaveAttribute("aria-expanded", "true");
        await expect(timelineSection).toBeVisible();
      }

      await closuresTab.click();
      await timelineSection
        .getByRole("button", {
          name: "Show on map: A3 Frankfurt -> Würzburg: Full closure at Seligenstadt",
        })
        .click();

      if (isMobile) {
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");
      }

      const closureDialog = page.getByRole("dialog", {
        name: "Selected map item: A3 Frankfurt -> Würzburg: Full closure at Seligenstadt",
      });
      await expect(closureDialog).toBeVisible();
      await expect(closureDialog.getByText("Closure", { exact: true })).toBeVisible();
      await expect(closureDialog.getByText("Blocked", { exact: true })).toBeVisible();
      await expect(closureDialog.getByText("km 186 - km 189")).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(closureDialog).toHaveCount(0);
    });
  });
});
