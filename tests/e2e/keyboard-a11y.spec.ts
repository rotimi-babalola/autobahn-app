import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectFocusVisibleOutline,
  expectMapReady,
  expectMobileMapLayeringClearance,
  expectNoPointerInterception,
  expectTouchTargetAtLeast44,
  expectWithinViewport,
  getRequiredViewport,
  gotoHydratedApp,
  isMobileProject,
  LOCAL_DATETIME_PATTERN,
  planStandardTrip,
  tabUntilFocused,
  waitForApiResponse,
} from "./helpers";

async function expectMobileListTouchTargets(page: Page): Promise<void> {
  const header = page.locator("header");
  const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
  const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
  const savedSection = page.getByRole("region", { name: "Saved trips" });
  const timelineSection = page.getByRole("region", { name: "Route events & conditions" });
  const fuelSection = page.getByRole("region", { name: "Off-exit fuel stops" });

  const listControls: ReadonlyArray<readonly [string, Locator]> = [
    ["Header Bahnblick brand link", header.getByRole("link", { name: "Bahnblick" })],
    [
      "Header Autobahnen directory link",
      header
        .getByRole("navigation", { name: "Primary navigation" })
        .getByRole("link", { name: /Autobahnen/ }),
    ],
    ["Header EN button", header.getByRole("button", { name: "Switch language to English" })],
    ["Header DE button", header.getByRole("button", { name: "Switch language to German" })],
    [
      "Bottom sheet collapse handle",
      controlsPanel.getByRole("button", { name: "Collapse planning panel" }),
    ],
    ["Mobile List button", controlsPanel.getByRole("button", { name: "List", exact: true })],
    ["Mobile Map button", controlsPanel.getByRole("button", { name: "Map", exact: true })],
    ["Trip Planner tab", page.getByRole("tab", { name: "Trip Planner" })],
    ["Corridor Explorer tab", page.getByRole("tab", { name: "Corridor Explorer" })],
    ["Origin combobox", tripPanel.getByRole("combobox", { name: "Origin" })],
    [
      "Origin clear button",
      tripPanel
        .getByRole("combobox", { name: "Origin" })
        .locator("..")
        .getByRole("button", { name: "Clear field" }),
    ],
    ["Destination combobox", tripPanel.getByRole("combobox", { name: "Destination" })],
    ["Swap button", tripPanel.getByRole("button", { name: "Swap origin and destination" })],
    ["Departure input", tripPanel.getByLabel("Departure")],
    ["Departure Now button", tripPanel.getByRole("button", { name: "Now", exact: true })],
    ["Diesel radio", tripPanel.getByRole("radio", { name: "Diesel", exact: true })],
    ["EV radio", tripPanel.getByRole("radio", { name: "EV", exact: true })],
    ["Plan trip button", tripPanel.getByRole("button", { name: "Plan trip" })],
    ["Preset route link", tripPanel.getByRole("link", { name: "München → Hamburg" })],
    [
      "Summary A3 Autobahn link",
      page.getByRole("region", { name: "Trip risk summary" }).locator('a[data-autobahn-pill="A3"]'),
    ],
    ["Saved indicator button", savedSection.getByRole("button", { name: "Saved", exact: true })],
    [
      "Saved trip reload button",
      savedSection.getByRole("button", {
        name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
      }),
    ],
    [
      "Saved trip remove button",
      savedSection.getByRole("button", {
        name: "Remove saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
      }),
    ],
    ["Closures timeline tab", timelineSection.getByRole("tab", { name: /Closures\s+1/ })],
    ["Roadworks timeline tab", timelineSection.getByRole("tab", { name: /Roadworks\s+2/ })],
    [
      "Timeline closure Show on map button",
      timelineSection.getByRole("button", {
        name: "Show on map: A3 Frankfurt -> Würzburg: Full closure at Seligenstadt",
      }),
    ],
    [
      "Stop Show on map button",
      fuelSection.getByRole("button", { name: "Show on map: Autohof Wertheim" }),
    ],
    [
      "Stop Google Maps link",
      fuelSection.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Google Maps",
      }),
    ],
    [
      "Stop Apple Maps link",
      fuelSection.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Apple Maps",
      }),
    ],
  ];

  for (const [label, locator] of listControls) {
    await expectTouchTargetAtLeast44(locator, label);
  }

  const roadsPromise = waitForApiResponse(page, { path: "/api/roads" });
  await page.getByRole("tab", { name: "Corridor Explorer" }).click();
  await roadsPromise;

  const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
  const corridorControls: ReadonlyArray<readonly [string, Locator]> = [
    ["Corridor Autobahn select", corridorPanel.getByLabel("Autobahn", { exact: true })],
    [
      "Corridor A3 quick-pick link",
      corridorPanel
        .getByRole("group", { name: "Major Autobahnen" })
        .getByRole("link", { name: "A3", exact: true }),
    ],
    [
      "Browse all Autobahnen link",
      corridorPanel.getByRole("link", { name: "Browse all Autobahnen" }),
    ],
    ["Inspect corridor button", corridorPanel.getByRole("button", { name: "Inspect corridor" })],
  ];

  for (const [label, locator] of corridorControls) {
    await expectTouchTargetAtLeast44(locator, label);
  }

  await page.getByRole("tab", { name: "Trip Planner" }).click();
}

async function expectMobileMapTouchTargets(page: Page, stopDialog: Locator): Promise<void> {
  const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
  const layerGroup = page.getByRole("group", { name: "Map layers" });

  const mapControls: ReadonlyArray<readonly [string, Locator]> = [
    [
      "Bottom sheet expand handle",
      controlsPanel.getByRole("button", { name: "Expand planning panel" }),
    ],
    ["Closures map layer pill", layerGroup.getByRole("button", { name: "Hide Closures on map" })],
    ["Warnings map layer pill", layerGroup.getByRole("button", { name: "Hide Warnings on map" })],
    ["Roadworks map layer pill", layerGroup.getByRole("button", { name: "Hide Roadworks on map" })],
    ["Fuel / EV map layer pill", layerGroup.getByRole("button", { name: "Hide Fuel / EV on map" })],
    ["Weather map layer pill", layerGroup.getByRole("button", { name: "Hide Weather on map" })],
    ["Dialog Close details button", stopDialog.getByRole("button", { name: "Close details" })],
    [
      "Dialog Google Maps link",
      stopDialog.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Google Maps",
      }),
    ],
    [
      "Dialog Apple Maps link",
      stopDialog.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Apple Maps",
      }),
    ],
    ["MapLibre Zoom In button", page.getByRole("button", { name: "Zoom in" })],
    ["MapLibre Zoom Out button", page.getByRole("button", { name: "Zoom out" })],
  ];

  for (const [label, locator] of mapControls) {
    await expectTouchTargetAtLeast44(locator, label);
  }
}

async function expectDesktopMapLayeringClearance(page: Page, stopDialog: Locator): Promise<void> {
  const viewport = getRequiredViewport(page);
  const headerBox = await expectWithinViewport(page.locator("header"), viewport, "Header");
  const layerBox = await expectWithinViewport(
    page.getByRole("group", { name: "Map layers" }),
    viewport,
    "Map layer toggles",
  );
  const dialogBox = await expectWithinViewport(stopDialog, viewport, "Map selection dialog");
  const panelBox = await expectWithinViewport(
    page.getByRole("complementary", { name: "Trip planning and results" }),
    viewport,
    "Controls panel",
  );

  expect(headerBox.y + headerBox.height).toBeLessThanOrEqual(layerBox.y);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(layerBox.x + 1);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(dialogBox.x + 1);
  expect(layerBox.y + layerBox.height).toBeLessThanOrEqual(dialogBox.y);
}

test.describe("Keyboard navigation, focus continuity, touch targets, and 390px layering E2E", () => {
  test("navigates header, mobile view switcher, mode tabs, Trip Planner form, and saved trips via keyboard alone", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await gotoHydratedApp(page);

    const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
    const mapRegion = page.getByRole("region", { name: "Interactive Autobahn map" });
    const modeSwitcher = page.getByRole("tablist", { name: "Planning mode" });
    const tripTab = modeSwitcher.getByRole("tab", { name: "Trip Planner" });
    const corridorTab = modeSwitcher.getByRole("tab", { name: "Corridor Explorer" });
    const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });

    await test.step("Header language toggle via keyboard", async () => {
      const switchToDeButton = page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" });
      await tabUntilFocused(page, switchToDeButton, { label: "DE language button" });
      await expectFocusVisibleOutline(switchToDeButton, "DE language button");

      await page.keyboard.press("Space");
      await expect(page).toHaveURL(/\/de$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");

      const switchToEnButton = page
        .getByRole("group", { name: "Sprache" })
        .getByRole("button", { name: "Sprache auf Englisch umstellen" });
      await tabUntilFocused(page, switchToEnButton, {
        direction: "backward",
        label: "EN language button",
      });
      await expectFocusVisibleOutline(switchToEnButton, "EN language button");

      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/en$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
    });

    if (isMobile) {
      await test.step("Mobile bottom-sheet handle and Map/List switcher via keyboard", async () => {
        const collapseHandle = controlsPanel.getByRole("button", {
          name: "Collapse planning panel",
        });
        await tabUntilFocused(page, collapseHandle, { label: "mobile collapse handle" });
        await expectFocusVisibleOutline(collapseHandle, "mobile collapse handle");

        const mobileSwitcher = page.getByRole("group", { name: "View mode" });
        const mapViewButton = mobileSwitcher.getByRole("button", { name: "Map", exact: true });
        await tabUntilFocused(page, mapViewButton, { label: "mobile Map view button" });
        await expectFocusVisibleOutline(mapViewButton, "mobile Map view button");

        await page.keyboard.press("Space");
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");
        await expect(mapRegion).not.toHaveAttribute("inert", "");

        const listViewButton = mobileSwitcher.getByRole("button", { name: "List", exact: true });
        await tabUntilFocused(page, listViewButton, {
          direction: "backward",
          label: "mobile List view button",
        });
        await expectFocusVisibleOutline(listViewButton, "mobile List view button");

        await page.keyboard.press("Enter");
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
        await expect(mapRegion).toHaveAttribute("inert", "");
      });
    }

    await test.step("Mode switcher tablist via keyboard arrows", async () => {
      await tabUntilFocused(page, tripTab, { label: "Trip Planner tab" });
      await expectFocusVisibleOutline(tripTab, "Trip Planner tab");

      const roadsResponsePromise = waitForApiResponse(page, { path: "/api/roads" });
      await page.keyboard.press("ArrowRight");
      await roadsResponsePromise;

      await expect(corridorTab).toHaveAttribute("aria-selected", "true");
      await expectFocusVisibleOutline(corridorTab, "Corridor Explorer tab");

      await page.keyboard.press("ArrowLeft");
      await expect(tripTab).toHaveAttribute("aria-selected", "true");
      await expectFocusVisibleOutline(tripTab, "Trip Planner tab after ArrowLeft");
    });

    await test.step("Origin/Destination comboboxes, Clear button, and Swap button via keyboard", async () => {
      const originInput = tripPanel.getByRole("combobox", { name: "Origin" });
      await tabUntilFocused(page, originInput, { label: "Origin combobox" });
      await expectFocusVisibleOutline(originInput, "Origin combobox");

      await page.keyboard.type("Frankfurt");
      const originListbox = tripPanel.getByRole("listbox", { name: "Origin" });
      await expect(originListbox).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("Frankfurt am Main, Hessen");

      const clearOriginButton = originInput
        .locator("..")
        .getByRole("button", { name: "Clear field" });
      await tabUntilFocused(page, clearOriginButton, { label: "Origin Clear button" });
      await expectFocusVisibleOutline(clearOriginButton, "Origin Clear button");
      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("");
      await expect(originInput).toBeFocused();

      await page.keyboard.type("Frankfurt");
      await expect(originListbox).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("Frankfurt am Main, Hessen");

      const destinationInput = tripPanel.getByRole("combobox", { name: "Destination" });
      await tabUntilFocused(page, destinationInput, { label: "Destination combobox" });
      await expectFocusVisibleOutline(destinationInput, "Destination combobox");

      await page.keyboard.type("Würzburg");
      const destinationListbox = tripPanel.getByRole("listbox", { name: "Destination" });
      await expect(destinationListbox).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(destinationInput).toHaveValue("Würzburg, Bayern");

      const swapButton = tripPanel.getByRole("button", { name: "Swap origin and destination" });
      await tabUntilFocused(page, swapButton, { label: "Swap button" });
      await expectFocusVisibleOutline(swapButton, "Swap button");
      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("Würzburg, Bayern");
      await expect(destinationInput).toHaveValue("Frankfurt am Main, Hessen");

      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("Frankfurt am Main, Hessen");
      await expect(destinationInput).toHaveValue("Würzburg, Bayern");
    });

    await test.step("Departure picker, Vehicle radiogroup, and trip submission via keyboard", async () => {
      const departureInput = tripPanel.getByLabel("Departure");
      const initialDeparture = await departureInput.inputValue();
      await tabUntilFocused(page, departureInput, { label: "Departure input" });
      await expectFocusVisibleOutline(departureInput, "Departure input");
      await page.keyboard.press("ArrowUp");
      await expect(departureInput).not.toHaveValue(initialDeparture);
      const modifiedDeparture = await departureInput.inputValue();

      const nowButton = tripPanel.getByRole("button", { name: "Now", exact: true });
      await tabUntilFocused(page, nowButton, { label: "Departure Now button" });
      await expectFocusVisibleOutline(nowButton, "Departure Now button");
      await page.keyboard.press("Enter");
      await expect(departureInput).toHaveValue(LOCAL_DATETIME_PATTERN);
      await expect(departureInput).not.toHaveValue(modifiedDeparture);

      const vehicleGroup = tripPanel.getByRole("radiogroup", { name: "Vehicle fuel / power" });
      const e10Radio = vehicleGroup.getByRole("radio", { name: "E10", exact: true });
      const dieselRadio = vehicleGroup.getByRole("radio", { name: "Diesel", exact: true });
      await tabUntilFocused(page, e10Radio, { label: "E10 radio" });
      await expectFocusVisibleOutline(e10Radio, "E10 radio");

      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await expect(dieselRadio).toHaveAttribute("aria-checked", "true");
      await expectFocusVisibleOutline(dieselRadio, "Diesel radio");

      const submitButton = tripPanel.getByRole("button", { name: "Plan trip" });
      await tabUntilFocused(page, submitButton, { label: "Plan trip button" });
      await expectFocusVisibleOutline(submitButton, "Plan trip button");

      const tripResponsePromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
      await page.keyboard.press("Enter");
      await tripResponsePromise;
      expect(offlineApi.tripRequests).toHaveLength(1);
    });

    await test.step("Saved trips bar save, reload, and remove via keyboard", async () => {
      const savedSection = page.getByRole("region", { name: "Saved trips" });
      const saveTripButton = savedSection.getByRole("button", { name: "Save trip" });
      await tabUntilFocused(page, saveTripButton, { label: "Save trip button" });
      await expectFocusVisibleOutline(saveTripButton, "Save trip button");

      await page.keyboard.press("Enter");
      await expect(
        savedSection.getByRole("button", { name: "Saved", exact: true }),
      ).toHaveAttribute("aria-disabled", "true");

      const reloadSavedButton = savedSection.getByRole("button", {
        name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
      });
      await tabUntilFocused(page, reloadSavedButton, { label: "Reload saved trip button" });
      await expectFocusVisibleOutline(reloadSavedButton, "Reload saved trip button");

      const reloadTripPromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
      await page.keyboard.press("Enter");
      await reloadTripPromise;
      expect(offlineApi.tripRequests).toHaveLength(2);

      const removeSavedButton = savedSection.getByRole("button", {
        name: "Remove saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
      });
      await tabUntilFocused(page, removeSavedButton, { label: "Remove saved trip button" });
      await expectFocusVisibleOutline(removeSavedButton, "Remove saved trip button");

      await page.keyboard.press("Enter");
      await expect(savedSection.getByText("No saved trips or corridors yet.")).toBeVisible();
    });
  });

  test("navigates results timeline, stop details dialog Escape focus restoration, and map layer pills via keyboard alone", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await gotoHydratedApp(page);
    await planStandardTrip(page, {
      vehicleLabel: "Diesel",
      departureLocal: "2026-11-15T10:30",
    });

    const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });

    await test.step("Results timeline tabs via keyboard arrows, Home, and End", async () => {
      const timelineSection = page.getByRole("region", { name: "Route events & conditions" });
      const timelineTabs = timelineSection.getByRole("tablist", {
        name: "Route events & conditions",
      });
      const closuresTab = timelineTabs.getByRole("tab", { name: /Closures\s+1/ });
      const warningsTab = timelineTabs.getByRole("tab", { name: /Warnings\s+1/ });
      const roadworksTab = timelineTabs.getByRole("tab", { name: /Roadworks\s+2/ });
      const weatherTab = timelineTabs.getByRole("tab", { name: /Weather\s+2/ });

      await tabUntilFocused(page, closuresTab, { label: "Closures timeline tab" });
      await expectFocusVisibleOutline(closuresTab, "Closures timeline tab");

      await page.keyboard.press("ArrowRight");
      await expect(warningsTab).toHaveAttribute("aria-selected", "true");
      await expectFocusVisibleOutline(warningsTab, "Warnings timeline tab");

      await page.keyboard.press("ArrowRight");
      await expect(roadworksTab).toHaveAttribute("aria-selected", "true");

      await page.keyboard.press("End");
      await expect(weatherTab).toHaveAttribute("aria-selected", "true");
      await expect(timelineSection.getByText("7.5 °C")).toBeVisible();

      await page.keyboard.press("Home");
      await expect(closuresTab).toHaveAttribute("aria-selected", "true");
      await expectFocusVisibleOutline(closuresTab, "Closures timeline tab after Home");
    });

    await test.step("Stop cards, map selection details dialog, Escape focus continuity, and map layer pills via keyboard", async () => {
      const fuelSection = page.getByRole("region", { name: "Off-exit fuel stops" });
      const wertheimCard = fuelSection.locator('[data-stop-id="fuel-a3-wertheim"]');
      const showOnMapButton = wertheimCard.getByRole("button", {
        name: "Show on map: Autohof Wertheim",
      });

      await tabUntilFocused(page, showOnMapButton, { label: "Stop Show on map button" });
      await expectFocusVisibleOutline(showOnMapButton, "Stop Show on map button");
      await page.keyboard.press("Enter");

      if (isMobile) {
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");
      }

      await expectMapReady(page, offlineApi);

      const stopDialog = page.getByRole("dialog", {
        name: "Selected map item: Autohof Wertheim",
      });
      await expect(stopDialog).toBeVisible();

      const focusInsideDialog = await stopDialog.evaluate(
        (el) => el === document.activeElement || el.contains(document.activeElement),
      );
      expect(focusInsideDialog, "Opening map details dialog should move focus inside dialog").toBe(
        true,
      );

      const dialogGoogleLink = stopDialog.getByRole("link", {
        name: "Navigate to Autohof Wertheim with Google Maps",
      });
      await tabUntilFocused(page, dialogGoogleLink, { label: "Dialog Google Maps link" });
      await expectFocusVisibleOutline(dialogGoogleLink, "Dialog Google Maps link");

      const closeDialogButton = stopDialog.getByRole("button", { name: "Close details" });
      await tabUntilFocused(page, closeDialogButton, { label: "Dialog Close details button" });
      await expectFocusVisibleOutline(closeDialogButton, "Dialog Close details button");

      await page.keyboard.press("Escape");
      await expect(stopDialog).toHaveCount(0);

      const layerGroup = page.getByRole("group", { name: "Map layers" });
      if (isMobile) {
        const firstLayerToggle = layerGroup.getByRole("button", { name: "Hide Closures on map" });
        await expect(firstLayerToggle).toBeFocused();
        await expectFocusVisibleOutline(
          firstLayerToggle,
          "Fallback visible map layer toggle after mobile Escape",
        );
      } else {
        await expect(showOnMapButton).toBeFocused();
        await expectFocusVisibleOutline(
          showOnMapButton,
          "Originating Show on map button after desktop Escape",
        );
      }

      const roadworksLayerButton = layerGroup.getByRole("button", {
        name: "Hide Roadworks on map",
      });
      await tabUntilFocused(page, roadworksLayerButton, { label: "Roadworks map layer pill" });
      await expectFocusVisibleOutline(roadworksLayerButton, "Roadworks map layer pill");

      await page.keyboard.press("Space");
      const showRoadworksButton = layerGroup.getByRole("button", {
        name: "Show Roadworks on map",
      });
      await expect(showRoadworksButton).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("Space");
      await expect(
        layerGroup.getByRole("button", { name: "Hide Roadworks on map" }),
      ).toHaveAttribute("aria-pressed", "true");
    });
  });

  test("navigates Corridor Explorer picker and submits A3 inspection via keyboard alone", async ({
    page,
  }) => {
    await gotoHydratedApp(page);

    const modeSwitcher = page.getByRole("tablist", { name: "Planning mode" });
    const tripTab = modeSwitcher.getByRole("tab", { name: "Trip Planner" });
    const corridorTab = modeSwitcher.getByRole("tab", { name: "Corridor Explorer" });
    const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });

    await tabUntilFocused(page, tripTab, { label: "Trip Planner tab" });
    await expectFocusVisibleOutline(tripTab, "Trip Planner tab");

    const roadsResponsePromise = waitForApiResponse(page, { path: "/api/roads" });
    await page.keyboard.press("ArrowRight");
    await roadsResponsePromise;
    await expect(corridorTab).toHaveAttribute("aria-selected", "true");
    await expectFocusVisibleOutline(corridorTab, "Corridor Explorer tab");

    const roadSelect = corridorPanel.getByLabel("Autobahn", { exact: true });
    await tabUntilFocused(page, roadSelect, { label: "Corridor Autobahn select" });
    await expectFocusVisibleOutline(roadSelect, "Corridor Autobahn select");
    // Exercise native keyboard selection on the Autobahn <select> to pick A3.
    await roadSelect.selectOption("A3");
    await expect(roadSelect).toHaveValue("A3");

    const a3QuickPick = corridorPanel
      .getByRole("group", { name: "Major Autobahnen" })
      .getByRole("link", { name: "A3", exact: true });
    await tabUntilFocused(page, a3QuickPick, { label: "A3 quick-pick link" });
    await expectFocusVisibleOutline(a3QuickPick, "A3 quick-pick link");

    const browseAllLink = corridorPanel.getByRole("link", { name: "Browse all Autobahnen" });
    await tabUntilFocused(page, browseAllLink, { label: "Browse all Autobahnen link" });
    await expectFocusVisibleOutline(browseAllLink, "Browse all Autobahnen link");

    const inspectButton = corridorPanel.getByRole("button", { name: "Inspect corridor" });
    await tabUntilFocused(page, inspectButton, { label: "Inspect corridor button" });
    await expectFocusVisibleOutline(inspectButton, "Inspect corridor button");

    const corridorPromise = waitForApiResponse(page, { path: "/api/corridor/A3" });
    await page.keyboard.press("Enter");
    await corridorPromise;

    await expect(page.getByRole("heading", { name: "Corridor overview" })).toBeVisible();
  });

  test("enforces >=44x44px hit areas on mobile controls and zero overlap or pointer interception across viewport layers", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await gotoHydratedApp(page);
    await planStandardTrip(page, {
      vehicleLabel: "Diesel",
      departureLocal: "2026-11-15T10:30",
    });

    const header = page.locator("header");
    const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
    const savedSection = page.getByRole("region", { name: "Saved trips" });
    const fuelSection = page.getByRole("region", { name: "Off-exit fuel stops" });
    const layerGroup = page.getByRole("group", { name: "Map layers" });

    // Save the planned trip so saved-entry buttons are also measured.
    await savedSection.getByRole("button", { name: "Save trip" }).click();

    if (isMobile) {
      await test.step("Verify >=44x44px touch targets and non-overlap in mobile List view", async () => {
        const viewport = getRequiredViewport(page);
        expect(viewport).toEqual({ width: 390, height: 844 });

        const headerBox = await expectWithinViewport(header, viewport, "Mobile header");
        const expandedSheetBox = await expectWithinViewport(
          controlsPanel,
          viewport,
          "Expanded mobile bottom sheet",
        );
        expect(
          headerBox.y + headerBox.height,
          "Mobile header should not overlap expanded bottom sheet",
        ).toBeLessThanOrEqual(expandedSheetBox.y);

        await expectNoPointerInterception(
          header.getByRole("button", { name: "Switch language to German" }),
          "Mobile header DE toggle (List view)",
        );
        await expectNoPointerInterception(
          controlsPanel.getByRole("button", { name: "Map", exact: true }),
          "Mobile bottom-sheet Map switcher (List view)",
        );

        await expectMobileListTouchTargets(page);
      });
    }

    await test.step("Open map selection details dialog and verify non-overlap, pointer hit-testing, and map control touch targets", async () => {
      await fuelSection.getByRole("button", { name: "Show on map: Autohof Wertheim" }).click();

      await expectMapReady(page, offlineApi);

      const stopDialog = page.getByRole("dialog", {
        name: "Selected map item: Autohof Wertheim",
      });
      await expect(stopDialog).toBeVisible();

      if (isMobile) {
        await expectMobileMapLayeringClearance(page, stopDialog);

        // Run pointer hit-testing on the untouched post-dialog-open viewport before scrolling through touch-target checks.
        await expectNoPointerInterception(
          header.getByRole("button", { name: "Switch language to German" }),
          "Mobile header DE toggle (Map view)",
        );
        await expectNoPointerInterception(
          layerGroup.getByRole("button", { name: "Hide Closures on map" }),
          "Floating Closures map layer pill (Map view)",
        );
        await expectNoPointerInterception(
          stopDialog.getByRole("button", { name: "Close details" }),
          "Map selection details dialog Close button (Map view)",
        );
        await expectNoPointerInterception(
          controlsPanel.getByRole("button", { name: "List", exact: true }),
          "Mobile bottom-sheet List switcher (Map view)",
        );

        await expectMobileMapTouchTargets(page, stopDialog);
      } else {
        await expectDesktopMapLayeringClearance(page, stopDialog);

        await expectNoPointerInterception(
          header.getByRole("button", { name: "Switch language to German" }),
          "Desktop header DE toggle",
        );
        await expectNoPointerInterception(
          layerGroup.getByRole("button", { name: "Hide Closures on map" }),
          "Desktop Closures map layer pill",
        );
        await expectNoPointerInterception(
          stopDialog.getByRole("button", { name: "Close details" }),
          "Desktop Map selection dialog Close button",
        );
      }
    });
  });

  test("preserves active mobile 390px List/Map sheet view and >=44x44px unintercepted header touch targets across EN <-> DE switching", async ({
    page,
    runtimeHealth,
  }, testInfo) => {
    test.skip(
      !isMobileProject(testInfo),
      "Mobile 390px bottom-sheet List/Map preservation only applies to mobile-chromium",
    );

    await gotoHydratedApp(page, "/en");

    const viewport = getRequiredViewport(page);
    expect(viewport).toEqual({ width: 390, height: 844 });

    const header = page.locator("header");
    const controlsPanelEn = page.getByRole("complementary", { name: "Trip planning and results" });
    const controlsPanelDe = page.getByRole("complementary", {
      name: "Routenplanung und Ergebnisse",
    });
    const mapRegionEn = page.getByRole("region", { name: "Interactive Autobahn map" });
    const mapRegionDe = page.getByRole("region", { name: "Interaktive Autobahnkarte" });

    await test.step("Switch EN -> DE while in List view and verify expanded sheet + German header touch targets", async () => {
      await expect(controlsPanelEn).toHaveAttribute("data-mobile-view", "list");
      await expect(mapRegionEn).toHaveAttribute("inert", "");

      const enButton = header.getByRole("button", { name: "Switch language to English" });
      const deButton = header.getByRole("button", { name: "Switch language to German" });
      await expectTouchTargetAtLeast44(enButton, "Mobile EN header button (List view)");
      await expectTouchTargetAtLeast44(deButton, "Mobile DE header button (List view)");
      await expectNoPointerInterception(deButton, "Mobile DE header button (List view)");

      await deButton.click();

      await expect(page).toHaveURL(/\/de$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(controlsPanelDe).toHaveAttribute("data-mobile-view", "list");
      await expect(
        controlsPanelDe.getByRole("button", { name: "Planungsbereich einklappen" }),
      ).toHaveAttribute("aria-expanded", "true");
      await expect(mapRegionDe).toHaveAttribute("inert", "");

      const headerBoxDe = await expectWithinViewport(header, viewport, "Mobile header (DE List)");
      const sheetBoxDe = await expectWithinViewport(
        controlsPanelDe,
        viewport,
        "Mobile expanded sheet (DE List)",
      );
      expect(headerBoxDe.y + headerBoxDe.height).toBeLessThanOrEqual(sheetBoxDe.y);

      const deToEnButton = header.getByRole("button", { name: "Sprache auf Englisch umstellen" });
      const deToDeButton = header.getByRole("button", { name: "Sprache auf Deutsch umstellen" });
      await expectTouchTargetAtLeast44(deToEnButton, "Mobile DE->EN header button (List view)");
      await expectTouchTargetAtLeast44(deToDeButton, "Mobile DE->DE header button (List view)");
      await expectNoPointerInterception(deToEnButton, "Mobile DE->EN header button (List view)");
    });

    await test.step("Switch to Map view, then switch DE -> EN -> DE and verify collapsed sheet + header touch targets", async () => {
      await page
        .getByRole("group", { name: "Ansicht wechseln" })
        .getByRole("button", { name: "Karte", exact: true })
        .click();

      await expect(controlsPanelDe).toHaveAttribute("data-mobile-view", "map");
      await expect(
        controlsPanelDe.getByRole("button", { name: "Planungsbereich ausklappen" }),
      ).toHaveAttribute("aria-expanded", "false");
      await expect(mapRegionDe).not.toHaveAttribute("inert", "");

      const deToEnButton = header.getByRole("button", { name: "Sprache auf Englisch umstellen" });
      await expectTouchTargetAtLeast44(deToEnButton, "Mobile DE->EN header button (Map view)");
      await expectNoPointerInterception(deToEnButton, "Mobile DE->EN header button (Map view)");

      await deToEnButton.click();

      await expect(page).toHaveURL(/\/en$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(controlsPanelEn).toHaveAttribute("data-mobile-view", "map");
      await expect(
        controlsPanelEn.getByRole("button", { name: "Expand planning panel" }),
      ).toHaveAttribute("aria-expanded", "false");
      await expect(mapRegionEn).not.toHaveAttribute("inert", "");

      const enButton = header.getByRole("button", { name: "Switch language to English" });
      const deButton = header.getByRole("button", { name: "Switch language to German" });
      await expectTouchTargetAtLeast44(enButton, "Mobile EN header button (Map view)");
      await expectTouchTargetAtLeast44(deButton, "Mobile DE header button (Map view)");
      await expectNoPointerInterception(deButton, "Mobile DE header button (Map view)");

      await deButton.click();

      await expect(page).toHaveURL(/\/de$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(controlsPanelDe).toHaveAttribute("data-mobile-view", "map");
      await expect(mapRegionDe).not.toHaveAttribute("inert", "");
      runtimeHealth.assertClean();
    });
  });
});
