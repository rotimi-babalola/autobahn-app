import { translate } from "@/i18n/translate";
import { expect, test } from "./fixtures";
import {
  expectMapReady,
  expectMobileMapLayeringClearance,
  expectTouchTargetAtLeast44,
  gotoHydratedApp,
  isMobileProject,
  LOCAL_DATETIME_PATTERN,
  selectAutocompletePlace,
  waitForApiResponse,
  waitForMapStyleResponse,
} from "./helpers";

test.describe("Core A->B Trip Planner E2E", () => {
  test("renders interactive shell within 1.5s and initializes real MapLibre canvas offline", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const mapStyleResponsePromise = waitForMapStyleResponse(page);

    const startMs = Date.now();
    await page.goto("/en", { waitUntil: "domcontentloaded" });

    const heading = page.getByRole("heading", { level: 1, name: "Bahnblick" });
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
      expect(departureInput).toHaveValue(LOCAL_DATETIME_PATTERN),
    ]);

    const readyElapsedMs = Date.now() - startMs;
    expect(readyElapsedMs, "Initial local shell should be interactive under 1.5s").toBeLessThan(
      1500,
    );

    if (isMobileProject(testInfo)) {
      const mobileSwitcher = page.getByRole("group", { name: "View mode" });
      await mobileSwitcher.getByRole("button", { name: "Map", exact: true }).click();
    }

    await mapStyleResponsePromise;

    const mapRegion = await expectMapReady(page, offlineApi);
    const mapContainer = mapRegion.locator('[data-map-canvas="true"]');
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
    const isMobile = isMobileProject(testInfo);
    const mapStyleResponsePromise = waitForMapStyleResponse(page);

    await gotoHydratedApp(page);
    const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
    const departureInput = tripPanel.getByLabel("Departure");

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

      const tripResponsePromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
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
      await expect(demoPricesNotice.getByText("Tankerkönig demo prices active")).toBeVisible();
      await expect(demoPricesNotice.getByText(/do not reflect live station rates/)).toBeVisible();
      await expect(demoPricesNotice.getByText(/TANKERKOENIG_API_KEY/)).toHaveCount(0);

      await expect(wertheimCard).toBeVisible();
      await expect(wertheimCard.getByRole("heading", { name: "Autohof Wertheim" })).toBeVisible();
      await expect(wertheimCard.locator('[data-stop-brand="true"]')).toHaveText("ARAL");
      await expect(wertheimCard.getByText("1.699 €/L")).toBeVisible();
      await expect(wertheimCard.getByText("-6 ct/L vs avg")).toBeVisible();
      await expect(wertheimCard.getByText("1.4 km off route")).toBeVisible();
      await expect(wertheimCard.getByText("At 82 km")).toBeVisible();
      await expect(wertheimCard.getByText("Open", { exact: true })).toHaveCount(0);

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
      await expect(timelineSection.getByText("Heavy rain", { exact: true })).toBeVisible();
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
        await expectMobileMapLayeringClearance(page, stopDialog);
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

  test("hydrates SSR popular route page /en/route/munich-hamburg with pre-filled inputs, supports swap/vehicle/departure re-submit, preserves state across EN <-> DE, resets on sibling route navigation, and meets mobile touch targets", async ({
    page,
    offlineApi,
    runtimeHealth,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await test.step("Hydrate /en/route/munich-hamburg with pre-populated origin/destination and zero /api/trip fetch on mount", async () => {
      await gotoHydratedApp(page, "/en/route/munich-hamburg");

      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page).toHaveTitle(
        `${translate("en", "seo.routeTitle", { origin: "Munich", destination: "Hamburg" })} | Bahnblick`,
      );
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "routePage.heading", { origin: "Munich", destination: "Hamburg" }),
      );

      expect(offlineApi.tripRequests).toHaveLength(0);

      await expect(
        page
          .getByRole("tablist", { name: "Planning mode" })
          .getByRole("tab", { name: "Trip Planner" }),
      ).toHaveAttribute("aria-selected", "true");

      const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
      await expect(tripPanel.getByRole("combobox", { name: "Origin" })).toHaveValue(
        "München, Bayern",
      );
      await expect(tripPanel.getByRole("combobox", { name: "Destination" })).toHaveValue("Hamburg");

      // Compact sidebar preserves only the 3 featured presets as crawlable links with active aria-current
      const munichHamburgLink = tripPanel.getByRole("link", { name: "München → Hamburg" });
      const frankfurtCologneLink = tripPanel.getByRole("link", { name: "Frankfurt → Köln" });
      const berlinMunichLink = tripPanel.getByRole("link", { name: "Berlin → München" });
      await expect(munichHamburgLink).toHaveAttribute("href", "/en/route/munich-hamburg");
      await expect(munichHamburgLink).toHaveAttribute("aria-current", "page");
      await expect(frankfurtCologneLink).toHaveAttribute("href", "/en/route/frankfurt-cologne");
      await expect(frankfurtCologneLink).not.toHaveAttribute("aria-current", "page");
      await expect(berlinMunichLink).toHaveAttribute("href", "/en/route/berlin-munich");

      await expect(
        page
          .getByRole("navigation", { name: "Breadcrumb" })
          .getByRole("link", { name: "All Autobahnen" }),
      ).toHaveAttribute("href", "/en/autobahn");

      const summaryBanner = page.getByRole("region", { name: "Trip risk summary" });
      await expect(summaryBanner.getByRole("heading", { name: "Route overview" })).toBeVisible();
      await expect(summaryBanner.getByText("756 km", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "A7 | AS Fulda-Mitte" })).toBeVisible();
      await expect(
        page
          .getByRole("region", { name: "Off-exit fuel stops" })
          .getByRole("heading", { name: "JET Würzburg Heidingsfeld" }),
      ).toBeVisible();
    });

    await test.step("Swap endpoints, switch vehicle to Diesel, update departure, and re-submit", async () => {
      const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });

      await tripPanel.getByRole("button", { name: "Swap origin and destination" }).click();
      await expect(tripPanel.getByRole("combobox", { name: "Origin" })).toHaveValue("Hamburg");
      await expect(tripPanel.getByRole("combobox", { name: "Destination" })).toHaveValue(
        "München, Bayern",
      );

      const departureInput = tripPanel.getByLabel("Departure", { exact: true });
      await departureInput.fill("2026-11-16T14:15");

      const vehicleGroup = tripPanel.getByRole("radiogroup", { name: "Vehicle fuel / power" });
      await vehicleGroup.getByRole("radio", { name: "Diesel", exact: true }).click();
      await expect(
        vehicleGroup.getByRole("radio", { name: "Diesel", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      const tripResponsePromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
      await tripPanel.getByRole("button", { name: "Plan trip" }).click();
      await tripResponsePromise;

      expect(offlineApi.tripRequests).toHaveLength(1);
      expect(offlineApi.tripRequests[0]).toMatchObject({
        origin: { lat: 53.5511, lon: 9.9937 },
        destination: { lat: 48.1351, lon: 11.582 },
        vehicleType: "diesel",
      });
      expect(Date.parse(offlineApi.tripRequests[0]?.departureIso ?? "")).toBe(
        Date.parse("2026-11-16T14:15"),
      );
    });

    await test.step("Switch EN -> DE preserving /de/route/munich-hamburg path, swapped endpoints, Diesel state, and zero extra API calls", async () => {
      await page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" })
        .click();

      await expect(page).toHaveURL(/\/de\/route\/munich-hamburg$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(
        `${translate("de", "seo.routeTitle", { origin: "München", destination: "Hamburg" })} | Bahnblick`,
      );
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("de", "routePage.heading", { origin: "München", destination: "Hamburg" }),
      );

      const tripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
      await expect(tripPanelDe.getByRole("combobox", { name: "Start" })).toHaveValue("Hamburg");
      await expect(tripPanelDe.getByRole("combobox", { name: "Ziel" })).toHaveValue(
        "München, Bayern",
      );
      await expect(
        tripPanelDe
          .getByRole("radiogroup", { name: "Antrieb / Kraftstoff" })
          .getByRole("radio", { name: "Diesel", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      expect(offlineApi.tripRequests).toHaveLength(1);
    });

    if (isMobile) {
      await test.step("Verify mobile bottom sheet collapse/expand, Map/List switcher, and >= 44px touch targets", async () => {
        const controlsPanel = page.getByRole("complementary", {
          name: "Routenplanung und Ergebnisse",
        });
        const mobileSwitcher = page.getByRole("group", { name: "Ansicht wechseln" });
        const mapButton = mobileSwitcher.getByRole("button", { name: "Karte", exact: true });
        const listButton = mobileSwitcher.getByRole("button", { name: "Liste", exact: true });
        const brandLink = page.locator("header").getByRole("link", { name: "Bahnblick" });
        const directoryNavLink = page
          .locator("header")
          .getByRole("navigation", { name: "Hauptnavigation" })
          .getByRole("link", { name: /Autobahnen/ });
        const breadcrumbLink = page
          .getByRole("navigation", { name: "Brotkrümelnavigation" })
          .getByRole("link", { name: "Alle Autobahnen" });
        const tripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
        const swapButton = tripPanelDe.getByRole("button", { name: "Start und Ziel tauschen" });
        const submitButton = tripPanelDe.getByRole("button", { name: "Route planen" });

        await expectTouchTargetAtLeast44(brandLink, "Mobile brand home link");
        await expectTouchTargetAtLeast44(directoryNavLink, "Mobile header directory link");
        await expectTouchTargetAtLeast44(breadcrumbLink, "Mobile route breadcrumb link");
        await expectTouchTargetAtLeast44(mapButton, "Mobile Map switcher button");
        await expectTouchTargetAtLeast44(listButton, "Mobile List switcher button");
        await expectTouchTargetAtLeast44(swapButton, "Trip swap endpoints button");
        await expectTouchTargetAtLeast44(submitButton, "Trip submit button");

        await mapButton.click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");

        await listButton.click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
      });
    }

    await test.step("Navigate to sibling route /de/route/frankfurt-cologne and verify clean state reset with Frankfurt-Cologne live data", async () => {
      await gotoHydratedApp(page, "/de/route/frankfurt-cologne");

      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("de", "routePage.heading", { origin: "Frankfurt", destination: "Köln" }),
      );

      const tripPanelFc = page.getByRole("tabpanel", { name: "Routenplaner" });
      await expect(tripPanelFc.getByRole("combobox", { name: "Start" })).toHaveValue(
        "Frankfurt am Main, Hessen",
      );
      await expect(tripPanelFc.getByRole("combobox", { name: "Ziel" })).toHaveValue(
        "Köln, Nordrhein-Westfalen",
      );
      await expect(
        tripPanelFc
          .getByRole("radiogroup", { name: "Antrieb / Kraftstoff" })
          .getByRole("radio", { name: "E10", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      const summaryDe = page.getByRole("region", { name: "Risikobewertung der Fahrt" });
      await expect(summaryDe.getByText("190 km", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "A3 | Kreuz Köln-Ost" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "A7 | AS Fulda-Mitte" })).toHaveCount(0);
      runtimeHealth.assertClean();
    });
  });

  test("navigates via featured route preset link, traversed Autobahn summary link, breadcrumb to directory, and directory route link with zero hydration errors", async ({
    page,
    runtimeHealth,
  }) => {
    await gotoHydratedApp(page, "/en");

    await test.step("Click featured preset link München → Hamburg from /en", async () => {
      const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
      const presetLink = tripPanel.getByRole("link", { name: "München → Hamburg" });
      await expect(presetLink).toHaveAttribute("href", "/en/route/munich-hamburg");
      await presetLink.click();

      await expect(page).toHaveURL(/\/en\/route\/munich-hamburg$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "routePage.heading", { origin: "Munich", destination: "Hamburg" }),
      );
      await expect(
        page
          .getByRole("tabpanel", { name: "Trip Planner" })
          .getByRole("link", { name: "München → Hamburg" }),
      ).toHaveAttribute("aria-current", "page");
    });

    await test.step("Drill from traversed Autobahn pill A7 in TripSummaryBanner into /en/autobahn/a7", async () => {
      const summaryBanner = page.getByRole("region", { name: "Trip risk summary" });
      const a7BadgeLink = summaryBanner.locator('a[data-autobahn-pill="A7"]');
      await expect(a7BadgeLink).toHaveAttribute("href", "/en/autobahn/a7");
      await a7BadgeLink.click();

      await expect(page).toHaveURL(/\/en\/autobahn\/a7$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "corridorPage.heading", { roadId: "A7" }),
      );
      await expect(page.getByRole("heading", { name: "A7 | AS Fulda-Mitte" })).toBeVisible();
    });

    await test.step("Follow breadcrumb to /en/autobahn and open Frankfurt -> Cologne route card", async () => {
      await page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "All Autobahnen" })
        .click();

      await expect(page).toHaveURL(/\/en\/autobahn$/);
      const routeCardLink = page.locator(
        '[data-directory-section="routes"] a[href="/en/route/frankfurt-cologne"]',
      );
      await expect(routeCardLink).toBeVisible();
      await routeCardLink.click();

      await expect(page).toHaveURL(/\/en\/route\/frankfurt-cologne$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "routePage.heading", { origin: "Frankfurt", destination: "Cologne" }),
      );
      runtimeHealth.assertClean();
    });
  });

  test("does not prefetch detail pages on /en/autobahn and shows a pending indicator while navigating to a popular route", async ({
    page,
    runtimeHealth,
  }) => {
    const prefetchedDetailUrls: string[] = [];
    page.on("request", (req) => {
      try {
        const parsed = new URL(req.url());
        if (/^\/en\/(autobahn|route)\//.test(parsed.pathname)) {
          prefetchedDetailUrls.push(parsed.pathname);
        }
      } catch {
        // Ignore non-HTTP URLs
      }
    });

    await page.goto("/en/autobahn", { waitUntil: "networkidle" });

    const routesSection = page.locator('[data-directory-section="routes"]');
    await expect(routesSection).toBeVisible();
    await routesSection.scrollIntoViewIfNeeded();

    const routeCardLink = routesSection.locator('a[href="/en/route/munich-stuttgart"]');
    await expect(routeCardLink).toBeVisible();
    await routeCardLink.hover();
    await page.waitForTimeout(500);
    expect(prefetchedDetailUrls).toEqual([]);

    let releaseNavigation!: () => void;
    const navigationGate = new Promise<void>((resolve) => {
      releaseNavigation = resolve;
    });

    const routePattern = "**/en/route/munich-stuttgart*";
    await page.route(routePattern, async (route) => {
      await navigationGate;
      await route.fallback();
    });

    try {
      try {
        await routeCardLink.click();
        await expect(routeCardLink.locator('[data-link-pending="true"]')).toBeVisible();
      } finally {
        releaseNavigation();
      }

      await expect(page).toHaveURL(/\/en\/route\/munich-stuttgart$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "routePage.heading", { origin: "Munich", destination: "Stuttgart" }),
      );
      await expect(
        page.locator('[data-map-canvas="true"], [data-map-fallback]').first(),
      ).toBeVisible();
    } finally {
      releaseNavigation();
      await page.unroute(routePattern);
    }
    runtimeHealth.assertClean();
  });
});
