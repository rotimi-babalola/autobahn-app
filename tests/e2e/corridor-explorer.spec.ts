import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import { translate } from "@/i18n/translate";
import { expect, test } from "./fixtures";
import {
  expectMapReady,
  expectTouchTargetAtLeast44,
  gotoHydratedApp,
  isMobileProject,
  waitForApiResponse,
} from "./helpers";

test.describe("Corridor Explorer (A3) E2E", () => {
  test("fetches /api/roads, inspects live A3 corridor conditions and EV/fuel stops, and dismisses map details dialog via close button and Escape", async ({
    page,
    offlineApi,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await gotoHydratedApp(page);

    const modeSwitcher = page.getByRole("tablist", { name: "Planning mode" });
    const corridorTab = modeSwitcher.getByRole("tab", { name: "Corridor Explorer" });
    const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
    const controlsPanel = page.getByRole("complementary", { name: "Trip planning and results" });
    const mobileSwitcher = page.getByRole("group", { name: "View mode" });

    await test.step("Switch to Corridor Explorer mode and load Autobahn catalog from /api/roads", async () => {
      const roadsResponsePromise = waitForApiResponse(page, { path: "/api/roads" });

      await corridorTab.click();
      await roadsResponsePromise;

      expect(offlineApi.roadsRequests).toBe(1);
      await expect(corridorTab).toHaveAttribute("aria-selected", "true");
      await expect(corridorPanel).toBeVisible();

      const roadSelect = corridorPanel.getByLabel("Autobahn", { exact: true });
      await expect(roadSelect).toBeEnabled();
      await expect(roadSelect.locator('option[value="A3"]')).toHaveCount(1);

      const quickPicks = corridorPanel.getByRole("group", { name: "Major Autobahnen" });
      await expect(quickPicks.getByRole("link", { name: "A3", exact: true })).toHaveAttribute(
        "href",
        "/en/autobahn/a3",
      );
      await expect(
        corridorPanel.getByRole("link", { name: "Browse all Autobahnen" }),
      ).toHaveAttribute("href", "/en/autobahn");
    });

    await test.step("Select A3 and EV vehicle, then fetch /api/corridor/A3", async () => {
      const roadSelect = corridorPanel.getByLabel("Autobahn", { exact: true });
      await roadSelect.selectOption("A3");
      await expect(roadSelect).toHaveValue("A3");

      const vehicleGroup = corridorPanel.getByRole("radiogroup", {
        name: "Vehicle fuel / power",
      });
      await vehicleGroup.getByRole("radio", { name: "EV", exact: true }).click();
      await expect(vehicleGroup.getByRole("radio", { name: "EV", exact: true })).toHaveAttribute(
        "aria-checked",
        "true",
      );

      const corridorResponsePromise = waitForApiResponse(page, { path: "/api/corridor/A3" });
      await corridorPanel.getByRole("button", { name: "Inspect corridor" }).click();
      await corridorResponsePromise;

      expect(offlineApi.corridorRequests).toHaveLength(1);
      expect(offlineApi.corridorRequests[0]).toMatchObject({
        roadId: "A3",
        vehicleType: "ev",
      });
      expect(offlineApi.corridorRequests[0]?.departureIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    await test.step("Verify live A3 corridor summary metrics, events, and EV charging stops", async () => {
      const summaryBanner = page.getByRole("region", { name: "Trip risk summary" });
      await expect(summaryBanner).toBeVisible();
      await expect(summaryBanner).toHaveAttribute("data-risk-level", "moderate");
      await expect(summaryBanner.getByRole("heading", { name: "Corridor overview" })).toBeVisible();
      await expect(summaryBanner.getByText("Caution")).toBeVisible();
      await expect(summaryBanner.getByText("EV", { exact: true })).toBeVisible();
      await expect(summaryBanner.locator('[data-autobahn-pill="A3"]')).toHaveText(/A3/);
      await expect(summaryBanner.locator("dt", { hasText: "Closures" }).locator("+ dd")).toHaveText(
        "1",
      );
      await expect(
        summaryBanner.locator("dt", { hasText: "Roadworks" }).locator("+ dd"),
      ).toHaveText("1");
      await expect(summaryBanner.locator("dt", { hasText: "Warnings" }).locator("+ dd")).toHaveText(
        "1",
      );
      await expect(
        summaryBanner.getByText("Active Autobahn closure along your route"),
      ).toBeVisible();
      await expect(
        summaryBanner.getByText("Multiple roadworks reported along your route"),
      ).toBeVisible();
      await expect(
        summaryBanner.getByText("Live traffic warnings active on traversed Autobahnen"),
      ).toBeVisible();

      const timelineSection = page.getByRole("region", { name: "Route events & conditions" });
      const timelineTabs = timelineSection.getByRole("tablist", {
        name: "Route events & conditions",
      });

      await expect(timelineTabs.getByRole("tab", { name: /Closures\s+1/ })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(
        timelineSection.getByRole("heading", {
          name: "A3 Köln -> Frankfurt: Exit ramp closed at Bad Honnef",
        }),
      ).toBeVisible();

      await timelineTabs.getByRole("tab", { name: /Warnings\s+1/ }).click();
      await expect(
        timelineSection.getByRole("heading", {
          name: "A3 Limburg: Heavy congestion northbound",
        }),
      ).toBeVisible();

      await timelineTabs.getByRole("tab", { name: /Roadworks\s+1/ }).click();
      await expect(
        timelineSection.getByRole("heading", { name: "A3 Medenbach: Lane reduction" }),
      ).toBeVisible();

      await timelineTabs.getByRole("tab", { name: /Alerts\s+2/ }).click();
      await expect(
        timelineSection.getByRole("heading", { name: "Wind gusts advisory along A3" }),
      ).toBeVisible();
      await expect(
        timelineSection.getByRole("heading", { name: "NINA traffic advisory near A3 Siegburg" }),
      ).toBeVisible();

      await timelineTabs.getByRole("tab", { name: /Holidays\s+1/ }).click();
      await expect(
        timelineSection.getByRole("heading", { name: "Regional travel advisory" }),
      ).toBeVisible();

      await timelineTabs.getByRole("tab", { name: /Weather\s+1/ }).click();
      await expect(timelineSection.getByText("9 °C")).toBeVisible();
      await expect(timelineSection.getByText("18 km/h")).toBeVisible();
      await expect(timelineSection.getByText("10 km")).toBeVisible();

      const evSection = page.getByRole("region", { name: "Autobahn EV charging stops" });
      await expect(evSection).toBeVisible();
      const evCard = evSection.locator('[data-stop-id="corridor-a3-ev-1"]');
      await expect(evCard.getByRole("heading", { name: "Fastned A3 Limburg-Süd" })).toBeVisible();
      await expect(evCard.getByText("8× CCS 300 kW")).toBeVisible();
      await expect(evCard.getByText("300 kW", { exact: true })).toBeVisible();
      await expect(evCard.getByText("0.4 km off route")).toBeVisible();
    });

    await test.step("Open EV charging stop map selection details dialog and dismiss via close button", async () => {
      const evSection = page.getByRole("region", { name: "Autobahn EV charging stops" });
      const evCard = evSection.locator('[data-stop-id="corridor-a3-ev-1"]');
      await evCard.getByRole("button", { name: "Show on map: Fastned A3 Limburg-Süd" }).click();

      if (isMobile) {
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");
      }

      const mapRegion = await expectMapReady(page, offlineApi);
      await expect(mapRegion.getByRole("status")).toHaveText(
        "Live corridor conditions loaded for A3",
      );

      const evDialog = page.getByRole("dialog", {
        name: "Selected map item: Fastned A3 Limburg-Süd",
      });
      await expect(evDialog).toBeVisible();
      await expect(evDialog.getByText("300 kW", { exact: true })).toBeVisible();
      await expect(evDialog.getByText("8× CCS 300 kW")).toBeVisible();
      await expect(evDialog.getByText("Covered drive-through ultra-fast chargers.")).toBeVisible();

      const googleMapsLink = evDialog.getByRole("link", {
        name: "Navigate to Fastned A3 Limburg-Süd with Google Maps",
      });
      await expect(googleMapsLink).toHaveAttribute(
        "href",
        "https://www.google.com/maps/dir/?api=1&destination=50.376,8.081",
      );
      await expect(googleMapsLink).toHaveAttribute("target", "_blank");
      await expect(googleMapsLink).toHaveAttribute("rel", "noopener noreferrer");

      const appleMapsLink = evDialog.getByRole("link", {
        name: "Navigate to Fastned A3 Limburg-Süd with Apple Maps",
      });
      await expect(appleMapsLink).toHaveAttribute(
        "href",
        "https://maps.apple.com/?daddr=50.376,8.081&dirflg=d",
      );

      await evDialog.getByRole("button", { name: "Close details" }).click();
      await expect(evDialog).toHaveCount(0);
    });

    await test.step("Open A3 road closure details dialog and dismiss cleanly via Escape", async () => {
      if (isMobile) {
        await mobileSwitcher.getByRole("button", { name: "List", exact: true }).click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
      }

      const timelineSection = page.getByRole("region", { name: "Route events & conditions" });
      await timelineSection
        .getByRole("tablist", { name: "Route events & conditions" })
        .getByRole("tab", { name: /Closures\s+1/ })
        .click();

      await timelineSection
        .getByRole("button", {
          name: "Show on map: A3 Köln -> Frankfurt: Exit ramp closed at Bad Honnef",
        })
        .click();

      if (isMobile) {
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");
      }

      const closureDialog = page.getByRole("dialog", {
        name: "Selected map item: A3 Köln -> Frankfurt: Exit ramp closed at Bad Honnef",
      });
      await expect(closureDialog).toBeVisible();
      await expect(closureDialog.getByText("Closure", { exact: true })).toBeVisible();
      await expect(closureDialog.getByText("Blocked", { exact: true })).toBeVisible();
      await expect(closureDialog.getByText("1.2 km")).toBeVisible();
      await expect(closureDialog.getByText("Resurfacing works in progress.")).toBeVisible();
      await expect(closureDialog.getByRole("link")).toHaveCount(0);

      await page.keyboard.press("Escape");
      await expect(closureDialog).toHaveCount(0);
    });

    await test.step("Switch A3 corridor to E10 fuel stops and verify fuel stop card & details dialog", async () => {
      if (isMobile) {
        await mobileSwitcher.getByRole("button", { name: "List", exact: true }).click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
      }

      const vehicleGroup = corridorPanel.getByRole("radiogroup", {
        name: "Vehicle fuel / power",
      });
      await vehicleGroup.getByRole("radio", { name: "E10", exact: true }).click();

      const fuelCorridorPromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "e10" },
      });
      await corridorPanel.getByRole("button", { name: "Inspect corridor" }).click();
      await fuelCorridorPromise;

      expect(offlineApi.corridorRequests).toHaveLength(2);
      expect(offlineApi.corridorRequests[1]).toMatchObject({
        roadId: "A3",
        vehicleType: "e10",
      });

      const fuelSection = page.getByRole("region", { name: "Off-exit fuel stops" });
      await expect(fuelSection).toBeVisible();
      const fuelCard = fuelSection.locator('[data-stop-id="corridor-a3-fuel-1"]');
      await expect(fuelCard.getByRole("heading", { name: "Rasthof A3 Limburg" })).toBeVisible();
      await expect(fuelCard.locator('[data-stop-brand="true"]')).toHaveText("JET");
      await expect(fuelCard.getByText("1.689 €/L")).toBeVisible();
      await expect(fuelCard.getByText("-6 ct/L vs avg")).toBeVisible();
      await expect(fuelCard.getByText("0.8 km off route")).toBeVisible();

      await fuelCard.getByRole("button", { name: "Show on map: Rasthof A3 Limburg" }).click();

      const fuelDialog = page.getByRole("dialog", {
        name: "Selected map item: Rasthof A3 Limburg",
      });
      await expect(fuelDialog).toBeVisible();
      await expect(fuelDialog.getByText("1.689 €/L")).toBeVisible();
      await expect(fuelDialog.locator('[data-popup-demo-prices="true"]')).toBeVisible();
      await expect(
        fuelDialog.getByRole("link", { name: "Navigate to Rasthof A3 Limburg with Google Maps" }),
      ).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=50.381,8.075");

      await page.keyboard.press("Escape");
      await expect(fuelDialog).toHaveCount(0);
    });
  });

  test("preserves active Corridor Explorer selection, mode, loaded conditions, query string, and hash across EN <-> DE switching with zero redundant /api/corridor/* requests", async ({
    page,
    offlineApi,
    runtimeHealth,
  }) => {
    const queryAndHash = "?utm_source=corridor-e2e&tag=1&tag=2#corridor-a3";
    await gotoHydratedApp(page, `/en${queryAndHash}`);
    await expect(page).toHaveURL(/\/en\?utm_source=corridor-e2e&tag=1&tag=2#corridor-a3$/);

    await test.step("Load A3 EV corridor in Corridor Explorer", async () => {
      const roadsResponsePromise = waitForApiResponse(page, { path: "/api/roads" });
      await page
        .getByRole("tablist", { name: "Planning mode" })
        .getByRole("tab", { name: "Corridor Explorer" })
        .click();
      await roadsResponsePromise;

      const corridorPanelEn = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      await corridorPanelEn.getByLabel("Autobahn", { exact: true }).selectOption("A3");
      await corridorPanelEn
        .getByRole("radiogroup", { name: "Vehicle fuel / power" })
        .getByRole("radio", { name: "EV", exact: true })
        .click();

      const corridorResponsePromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "ev" },
      });
      await corridorPanelEn.getByRole("button", { name: "Inspect corridor" }).click();
      await corridorResponsePromise;

      expect(offlineApi.corridorRequests).toHaveLength(1);
      await expect(page.getByRole("heading", { name: "Corridor overview" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Autobahn EV charging stops" })).toBeVisible();
    });

    await test.step("Switch EN -> DE and verify corridor state, translated conditions, query/hash preservation, and zero extra /api/corridor/* fetches", async () => {
      await page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" })
        .click();

      await expect(page).toHaveURL(
        /\/de\?utm_source=corridor-e2e&tag=1&tag=2&mode=corridor#corridor-a3$/,
      );
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(de.seo.title);

      await expect(
        page
          .getByRole("tablist", { name: "Planungsmodus" })
          .getByRole("tab", { name: "Korridor-Explorer" }),
      ).toHaveAttribute("aria-selected", "true");

      const corridorPanelDe = page.getByRole("tabpanel", { name: "Korridor-Explorer" });
      await expect(corridorPanelDe.getByLabel("Autobahn", { exact: true })).toHaveValue("A3");
      await expect(
        corridorPanelDe
          .getByRole("radiogroup", { name: "Antrieb / Kraftstoff" })
          .getByRole("radio", { name: "Elektro (EV)", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      const summaryDe = page.getByRole("region", { name: "Risikobewertung der Fahrt" });
      await expect(summaryDe.getByRole("heading", { name: "Korridorübersicht" })).toBeVisible();
      await expect(summaryDe.getByText("Vorsicht")).toBeVisible();
      await expect(summaryDe.locator('[data-autobahn-pill="A3"]')).toHaveText(/A3/);

      const timelineDe = page.getByRole("region", {
        name: "Meldungen & Bedingungen auf der Route",
      });
      await expect(timelineDe.getByRole("tab", { name: /Sperrungen\s+1/ })).toBeVisible();

      const evSectionDe = page.getByRole("region", { name: "Schnellladestopps an der Autobahn" });
      await expect(evSectionDe).toBeVisible();
      await expect(
        evSectionDe.getByRole("heading", { name: "Fastned A3 Limburg-Süd" }),
      ).toBeVisible();

      expect(offlineApi.corridorRequests).toHaveLength(1);
    });

    await test.step("Switch DE -> EN and verify corridor state and query/hash remain intact with zero extra /api/corridor/* fetches", async () => {
      await page
        .getByRole("group", { name: "Sprache" })
        .getByRole("button", { name: "Sprache auf Englisch umstellen" })
        .click();

      await expect(page).toHaveURL(
        /\/en\?utm_source=corridor-e2e&tag=1&tag=2&mode=corridor#corridor-a3$/,
      );
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page).toHaveTitle(en.seo.title);

      await expect(
        page
          .getByRole("tablist", { name: "Planning mode" })
          .getByRole("tab", { name: "Corridor Explorer" }),
      ).toHaveAttribute("aria-selected", "true");

      const corridorPanelEn = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      await expect(corridorPanelEn.getByLabel("Autobahn", { exact: true })).toHaveValue("A3");
      await expect(
        corridorPanelEn
          .getByRole("radiogroup", { name: "Vehicle fuel / power" })
          .getByRole("radio", { name: "EV", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      await expect(page.getByRole("heading", { name: "Corridor overview" })).toBeVisible();
      await expect(page.getByRole("region", { name: "Autobahn EV charging stops" })).toBeVisible();
      expect(offlineApi.corridorRequests).toHaveLength(1);
      runtimeHealth.assertClean();
    });
  });

  test("hydrates SSR corridor page /en/autobahn/a3 with preloaded road catalog, supports EV/Diesel re-submit, preserves state across EN <-> DE, resets on sibling corridor navigation, and meets mobile touch targets", async ({
    page,
    offlineApi,
    runtimeHealth,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await test.step("Hydrate /en/autobahn/a3 with A3 pre-selected and zero /api/roads fetch on mount", async () => {
      await gotoHydratedApp(page, "/en/autobahn/a3");

      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page).toHaveTitle(
        `${translate("en", "seo.corridorTitle", { roadId: "A3" })} | Bahnblick`,
      );
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "corridorPage.heading", { roadId: "A3" }),
      );

      expect(offlineApi.roadsRequests).toBe(0);
      expect(offlineApi.corridorRequests).toHaveLength(0);

      await expect(
        page
          .getByRole("tablist", { name: "Planning mode" })
          .getByRole("tab", { name: "Corridor Explorer" }),
      ).toHaveAttribute("aria-selected", "true");

      const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      const roadSelect = corridorPanel.getByLabel("Autobahn", { exact: true });
      await expect(roadSelect).toBeEnabled();
      await expect(roadSelect).toHaveValue("A3");
      await expect(roadSelect.locator('option[value="A7"]')).toHaveCount(1);
      await expect(
        corridorPanel
          .getByRole("group", { name: "Major Autobahnen" })
          .getByRole("link", { name: "A3", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await expect(
        page
          .getByRole("navigation", { name: "Breadcrumb" })
          .getByRole("link", { name: "All Autobahnen" }),
      ).toHaveAttribute("href", "/en/autobahn");

      await expect(page.getByRole("heading", { name: "Corridor overview" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "A3 | AS Aschaffenburg-West" })).toBeVisible();
      await expect(
        page
          .getByRole("region", { name: "Off-exit fuel stops" })
          .getByRole("heading", { name: "JET OFFENBACH SÜDRING" }),
      ).toBeVisible();
    });

    await test.step("Re-submit preloaded A3 corridor with EV, Diesel, and updated departure time", async () => {
      const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      const vehicleGroup = corridorPanel.getByRole("radiogroup", {
        name: "Vehicle fuel / power",
      });

      await vehicleGroup.getByRole("radio", { name: "EV", exact: true }).click();
      const evResponsePromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "ev" },
      });
      await corridorPanel.getByRole("button", { name: "Inspect corridor" }).click();
      await evResponsePromise;

      await expect(
        page
          .getByRole("region", { name: "Autobahn EV charging stops" })
          .getByRole("heading", { name: "Fastned A3 Limburg-Süd" }),
      ).toBeVisible();

      const departureInput = corridorPanel.getByLabel("Departure", { exact: true });
      await departureInput.fill("2026-11-16T12:30");
      await vehicleGroup.getByRole("radio", { name: "Diesel", exact: true }).click();
      const dieselResponsePromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "diesel" },
      });
      await corridorPanel.getByRole("button", { name: "Inspect corridor" }).click();
      await dieselResponsePromise;

      expect(offlineApi.corridorRequests).toHaveLength(2);
      expect(offlineApi.corridorRequests[1]).toMatchObject({
        roadId: "A3",
        vehicleType: "diesel",
      });
      expect(Date.parse(offlineApi.corridorRequests[1]?.departureIso ?? "")).toBe(
        Date.parse("2026-11-16T12:30"),
      );
      expect(offlineApi.corridorRequests[1]?.departureIso).not.toBe(
        offlineApi.corridorRequests[0]?.departureIso,
      );
      expect(offlineApi.roadsRequests).toBe(0);
    });

    await test.step("Switch EN -> DE preserving /de/autobahn/a3 path, active Diesel state, and zero extra API calls", async () => {
      await page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" })
        .click();

      await expect(page).toHaveURL(/\/de\/autobahn\/a3$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(
        `${translate("de", "seo.corridorTitle", { roadId: "A3" })} | Bahnblick`,
      );
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("de", "corridorPage.heading", { roadId: "A3" }),
      );

      const corridorPanelDe = page.getByRole("tabpanel", { name: "Korridor-Explorer" });
      await expect(corridorPanelDe.getByLabel("Autobahn", { exact: true })).toHaveValue("A3");
      await expect(
        corridorPanelDe
          .getByRole("radiogroup", { name: "Antrieb / Kraftstoff" })
          .getByRole("radio", { name: "Diesel", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      expect(offlineApi.roadsRequests).toBe(0);
      expect(offlineApi.corridorRequests).toHaveLength(2);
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
        const submitButton = page
          .getByRole("tabpanel", { name: "Korridor-Explorer" })
          .getByRole("button", { name: "Korridor prüfen" });

        await expectTouchTargetAtLeast44(brandLink, "Mobile brand home link");
        await expectTouchTargetAtLeast44(directoryNavLink, "Mobile header directory link");
        await expectTouchTargetAtLeast44(breadcrumbLink, "Mobile corridor breadcrumb link");
        await expectTouchTargetAtLeast44(mapButton, "Mobile Map switcher button");
        await expectTouchTargetAtLeast44(listButton, "Mobile List switcher button");
        await expectTouchTargetAtLeast44(submitButton, "Corridor submit button");

        await mapButton.click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "map");

        await listButton.click();
        await expect(controlsPanel).toHaveAttribute("data-mobile-view", "list");
      });
    }

    await test.step("Navigate to sibling corridor /de/autobahn/a7 and verify clean state reset with A7 live data", async () => {
      await gotoHydratedApp(page, "/de/autobahn/a7");

      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("de", "corridorPage.heading", { roadId: "A7" }),
      );

      const corridorPanelA7 = page.getByRole("tabpanel", { name: "Korridor-Explorer" });
      await expect(corridorPanelA7.getByLabel("Autobahn", { exact: true })).toHaveValue("A7");
      await expect(
        corridorPanelA7
          .getByRole("radiogroup", { name: "Antrieb / Kraftstoff" })
          .getByRole("radio", { name: "E10", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      await expect(page.getByRole("heading", { name: "A7 | AS Fulda-Mitte" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "A3 | AS Aschaffenburg-West" })).toHaveCount(
        0,
      );
      expect(offlineApi.roadsRequests).toBe(0);
      runtimeHealth.assertClean();
    });
  });

  test("navigates cleanly across header directory link, EN <-> DE switching on /autobahn, major motorway links, subpage breadcrumb, and brand home link with zero hydration errors", async ({
    page,
    runtimeHealth,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await gotoHydratedApp(page, "/en");

    await test.step("Open /en/autobahn via the visible header directory link", async () => {
      const headerDirLink = page
        .locator("header")
        .getByRole("navigation", { name: "Primary navigation" })
        .getByRole("link", { name: /Autobahnen/ });
      await expect(headerDirLink).toHaveAttribute("href", "/en/autobahn");
      await headerDirLink.click();

      await expect(page).toHaveURL(/\/en\/autobahn$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "directoryPage.heading"),
      );
      await expect(headerDirLink).toHaveAttribute("aria-current", "page");
    });

    await test.step("Toggle EN -> DE -> EN on the directory page preserving /autobahn", async () => {
      await page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" })
        .click();

      await expect(page).toHaveURL(/\/de\/autobahn$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(`${translate("de", "seo.directoryTitle")} | Bahnblick`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("de", "directoryPage.heading"),
      );

      if (isMobile) {
        const majorA3 = page.locator('[data-directory-section="major"] a[href="/de/autobahn/a3"]');
        await expectTouchTargetAtLeast44(majorA3, "Mobile directory major A3 link");
        const headerBox = await page.locator("header").boundingBox();
        const headingBox = await page.getByRole("heading", { level: 1 }).boundingBox();
        expect(headerBox).not.toBeNull();
        expect(headingBox).not.toBeNull();
        expect((headerBox?.y ?? 0) + (headerBox?.height ?? 0)).toBeLessThanOrEqual(
          headingBox?.y ?? 0,
        );
      }

      await page
        .getByRole("group", { name: "Sprache" })
        .getByRole("button", { name: "Sprache auf Englisch umstellen" })
        .click();

      await expect(page).toHaveURL(/\/en\/autobahn$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "directoryPage.heading"),
      );
    });

    await test.step("Click major A3 link on /en/autobahn, follow breadcrumb back to /en/autobahn, and return home via brand link", async () => {
      await page.locator('[data-directory-section="major"] a[href="/en/autobahn/a3"]').click();

      await expect(page).toHaveURL(/\/en\/autobahn\/a3$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "corridorPage.heading", { roadId: "A3" }),
      );
      await expect(
        page
          .getByRole("tabpanel", { name: "Corridor Explorer" })
          .getByRole("group", { name: "Major Autobahnen" })
          .getByRole("link", { name: "A3", exact: true }),
      ).toHaveAttribute("aria-current", "page");

      await page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "All Autobahnen" })
        .click();

      await expect(page).toHaveURL(/\/en\/autobahn$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        translate("en", "directoryPage.heading"),
      );

      await page.locator("header").getByRole("link", { name: "Bahnblick" }).click();
      await expect(page).toHaveURL(/\/en$/);
      await expect(page.getByRole("heading", { level: 1, name: "Bahnblick" })).toBeVisible();
      runtimeHealth.assertClean();
    });
  });
});
