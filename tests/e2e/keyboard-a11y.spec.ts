import type { Locator } from "@playwright/test";
import { OPENFREEMAP_POSITRON_STYLE_URL } from "@/components/map-geometry";
import { expect, test } from "./fixtures";
import {
  expectFocusVisibleOutline,
  expectNoPointerInterception,
  expectTouchTargetAtLeast44,
  expectWithinViewport,
  isMobileProject,
  planStandardTrip,
  tabUntilFocused,
} from "./helpers";

test.describe("Keyboard navigation, focus continuity, touch targets, and 390px layering E2E", () => {
  test("exercises all V1 controls via keyboard alone with visible focus continuity and unclipped 2px #000000 outlines", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await page.goto("/", { waitUntil: "domcontentloaded" });

    const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
    const mapRegion = page.getByRole("region", { name: "Interactive Autobahn map" });
    const modeSwitcher = page.getByRole("tablist", { name: "Planning mode" });
    const tripTab = modeSwitcher.getByRole("tab", { name: "Trip Planner" });
    const corridorTab = modeSwitcher.getByRole("tab", { name: "Corridor Explorer" });
    const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
    const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });

    await expect(tripPanel.getByLabel("Departure")).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    await test.step("Header language toggle via keyboard", async () => {
      const switchToDeButton = page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" });
      await tabUntilFocused(page, switchToDeButton, { label: "DE language button" });
      await expectFocusVisibleOutline(switchToDeButton, "DE language button");

      await page.keyboard.press("Space");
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

      const roadsResponsePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/roads") &&
          response.request().method() === "GET" &&
          response.status() === 200,
      );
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

      // Clear button clears the field and restores keyboard focus to the Origin combobox.
      const clearOriginButton = originInput
        .locator("..")
        .getByRole("button", { name: "Clear field" });
      await tabUntilFocused(page, clearOriginButton, { label: "Origin Clear button" });
      await expectFocusVisibleOutline(clearOriginButton, "Origin Clear button");
      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("");
      await expect(originInput).toBeFocused();

      // Re-select Origin via keyboard
      await page.keyboard.type("Frankfurt");
      await expect(originListbox).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(originInput).toHaveValue("Frankfurt am Main, Hessen");

      // Select Destination via keyboard
      const destinationInput = tripPanel.getByRole("combobox", { name: "Destination" });
      await tabUntilFocused(page, destinationInput, { label: "Destination combobox" });
      await expectFocusVisibleOutline(destinationInput, "Destination combobox");

      await page.keyboard.type("Würzburg");
      const destinationListbox = tripPanel.getByRole("listbox", { name: "Destination" });
      await expect(destinationListbox).toBeVisible();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(destinationInput).toHaveValue("Würzburg, Bayern");

      // Swap button swaps and restores via Enter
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
      // Modify the departure timestamp via keyboard, then confirm the Now button resets it.
      await page.keyboard.press("ArrowUp");
      await expect(departureInput).not.toHaveValue(initialDeparture);
      const modifiedDeparture = await departureInput.inputValue();

      const nowButton = tripPanel.getByRole("button", { name: "Now", exact: true });
      await tabUntilFocused(page, nowButton, { label: "Departure Now button" });
      await expectFocusVisibleOutline(nowButton, "Departure Now button");
      await page.keyboard.press("Enter");
      await expect(departureInput).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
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

      const tripResponsePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/trip") &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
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

      const reloadTripPromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/trip") &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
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

    await test.step("Stop cards, map selection details dialog, Escape focus continuity, and map layer toggle pills via keyboard", async () => {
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

      await expect(mapRegion.locator('[data-map-canvas="true"]')).toHaveAttribute(
        "data-map-style-ready",
        "true",
      );
      expect(offlineApi.mapStyleRequests).toContain(OPENFREEMAP_POSITRON_STYLE_URL);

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

      // Dismiss dialog via Escape and verify clear, visible focus afterward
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

    await test.step("Corridor picker via keyboard", async () => {
      if (isMobile) {
        const listButton = page
          .getByRole("group", { name: "View mode" })
          .getByRole("button", { name: "List", exact: true });
        await tabUntilFocused(page, listButton, {
          direction: "backward",
          label: "mobile List view button",
        });
        await page.keyboard.press("Enter");
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
      }

      await tabUntilFocused(page, tripTab, {
        direction: "backward",
        label: "Trip Planner tab",
      });
      await page.keyboard.press("ArrowRight");
      await expect(corridorTab).toHaveAttribute("aria-selected", "true");

      const roadSelect = corridorPanel.getByLabel("Autobahn", { exact: true });
      await tabUntilFocused(page, roadSelect, { label: "Corridor Autobahn select" });
      await expectFocusVisibleOutline(roadSelect, "Corridor Autobahn select");
      // Exercise native keyboard type-ahead selection on the Autobahn <select> before quick-picking A3.
      await page.keyboard.type("A1");
      await expect(roadSelect).toHaveValue("A1");

      const a3QuickPick = corridorPanel
        .getByRole("group", { name: "Major Autobahnen" })
        .getByRole("button", { name: "A3", exact: true });
      await tabUntilFocused(page, a3QuickPick, { label: "A3 quick-pick button" });
      await expectFocusVisibleOutline(a3QuickPick, "A3 quick-pick button");
      await page.keyboard.press("Enter");
      await expect(a3QuickPick).toHaveAttribute("aria-pressed", "true");
      await expect(roadSelect).toHaveValue("A3");

      const inspectButton = corridorPanel.getByRole("button", { name: "Inspect corridor" });
      await tabUntilFocused(page, inspectButton, { label: "Inspect corridor button" });
      await expectFocusVisibleOutline(inspectButton, "Inspect corridor button");

      const corridorPromise = page.waitForResponse(
        (response) =>
          response.url().includes("/api/corridor/A3") &&
          response.request().method() === "GET" &&
          response.status() === 200,
      );
      await page.keyboard.press("Enter");
      await corridorPromise;

      await expect(page.getByRole("heading", { name: "Corridor overview" })).toBeVisible();
    });
  });

  test("enforces >=44x44px hit areas on mobile controls and zero overlap or pointer interception across viewport layers", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await planStandardTrip(page, {
      vehicleLabel: "Diesel",
      departureLocal: "2026-11-15T10:30",
    });

    const header = page.locator("header");
    const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
    const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
    const savedSection = page.getByRole("region", { name: "Saved trips" });
    const timelineSection = page.getByRole("region", { name: "Route events & conditions" });
    const fuelSection = page.getByRole("region", { name: "Off-exit fuel stops" });
    const layerGroup = page.getByRole("group", { name: "Map layers" });

    // Save the planned trip so saved-entry buttons are also measured.
    await savedSection.getByRole("button", { name: "Save trip" }).click();

    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    if (viewport === null) {
      throw new Error("Playwright viewport size was unexpectedly null.");
    }

    if (isMobile) {
      await test.step("Verify >=44x44px touch targets and non-overlap in mobile List view", async () => {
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

        const listControls: ReadonlyArray<readonly [string, Locator]> = [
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
          ["Preset route button", tripPanel.getByRole("button", { name: "München → Hamburg" })],
          [
            "Saved indicator button",
            savedSection.getByRole("button", { name: "Saved", exact: true }),
          ],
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

        // Also check Corridor Explorer mobile controls' touch targets
        const roadsPromise = page.waitForResponse(
          (response) =>
            response.url().endsWith("/api/roads") &&
            response.request().method() === "GET" &&
            response.status() === 200,
        );
        await page.getByRole("tab", { name: "Corridor Explorer" }).click();
        await roadsPromise;
        const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
        await expectTouchTargetAtLeast44(
          corridorPanel.getByLabel("Autobahn", { exact: true }),
          "Corridor Autobahn select",
        );
        await expectTouchTargetAtLeast44(
          corridorPanel
            .getByRole("group", { name: "Major Autobahnen" })
            .getByRole("button", { name: "A3", exact: true }),
          "Corridor A3 quick-pick button",
        );
        await expectTouchTargetAtLeast44(
          corridorPanel.getByRole("button", { name: "Inspect corridor" }),
          "Inspect corridor button",
        );
        await page.getByRole("tab", { name: "Trip Planner" }).click();
      });
    }

    await test.step("Open map selection details dialog and verify non-overlap, pointer hit-testing, and map control touch targets", async () => {
      await fuelSection.getByRole("button", { name: "Show on map: Autohof Wertheim" }).click();

      const mapRegion = page.getByRole("region", { name: "Interactive Autobahn map" });
      await expect(mapRegion.locator('[data-map-canvas="true"]')).toHaveAttribute(
        "data-map-style-ready",
        "true",
      );
      expect(offlineApi.mapStyleRequests).toContain(OPENFREEMAP_POSITRON_STYLE_URL);

      const stopDialog = page.getByRole("dialog", {
        name: "Selected map item: Autohof Wertheim",
      });
      await expect(stopDialog).toBeVisible();

      const headerBox = await expectWithinViewport(header, viewport, "Header");
      const layerBox = await expectWithinViewport(layerGroup, viewport, "Map layer toggles");
      const dialogBox = await expectWithinViewport(stopDialog, viewport, "Map selection dialog");
      const panelBox = await expectWithinViewport(controlsPanel, viewport, "Controls panel");

      if (isMobile) {
        expect(
          headerBox.y + headerBox.height,
          "Mobile header must clear map layer toggles at 390x844",
        ).toBeLessThanOrEqual(layerBox.y);
        expect(
          layerBox.y + layerBox.height,
          "Map layer toggles must clear map selection dialog at 390x844",
        ).toBeLessThanOrEqual(dialogBox.y);
        expect(
          dialogBox.y + dialogBox.height,
          "Map selection dialog must clear collapsed mobile bottom sheet at 390x844",
        ).toBeLessThanOrEqual(panelBox.y);

        // Verify >=44x44px hit areas on visible map controls, collapsed sheet handle, and dialog controls
        const mapControls: ReadonlyArray<readonly [string, Locator]> = [
          [
            "Bottom sheet expand handle",
            controlsPanel.getByRole("button", { name: "Expand planning panel" }),
          ],
          [
            "Closures map layer pill",
            layerGroup.getByRole("button", { name: "Hide Closures on map" }),
          ],
          [
            "Warnings map layer pill",
            layerGroup.getByRole("button", { name: "Hide Warnings on map" }),
          ],
          [
            "Roadworks map layer pill",
            layerGroup.getByRole("button", { name: "Hide Roadworks on map" }),
          ],
          [
            "Fuel / EV map layer pill",
            layerGroup.getByRole("button", { name: "Hide Fuel / EV on map" }),
          ],
          [
            "Weather map layer pill",
            layerGroup.getByRole("button", { name: "Hide Weather on map" }),
          ],
          [
            "Dialog Close details button",
            stopDialog.getByRole("button", { name: "Close details" }),
          ],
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

        // Scroll the horizontal layer bar back to start so Closures pill is in viewport for hit-test
        await layerGroup.evaluate((el) => {
          el.scrollLeft = 0;
        });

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
      } else {
        // Desktop non-overlap: header above sidebar & map layers; sidebar left of map layers & dialog; layers above dialog
        expect(headerBox.y + headerBox.height).toBeLessThanOrEqual(layerBox.y);
        expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(layerBox.x + 1);
        expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(dialogBox.x + 1);
        expect(layerBox.y + layerBox.height).toBeLessThanOrEqual(dialogBox.y);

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
});
