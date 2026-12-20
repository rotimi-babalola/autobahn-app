import { LOCALE_STORAGE_KEY } from "@/i18n/types";
import { SAVED_TRIPS_STORAGE_KEY } from "@/lib/saved-trips";
import { expect, test } from "./fixtures";
import { isMobileProject, planStandardTrip } from "./helpers";

test.describe("Bilingual EN <-> DE live translation & reload persistence", () => {
  test("translates UI chrome, risk labels, timeline tabs, stops, demo-price guidance, and <html lang> live and persists across reloads with zero hydration mismatches", async ({
    page,
    runtimeHealth,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await planStandardTrip(page, {
      vehicleLabel: "Diesel",
      departureLocal: "2026-11-15T10:30",
    });

    await test.step("Confirm initial English UI and results", async () => {
      await expect(page.getByRole("tab", { name: "Trip Planner" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Corridor Explorer" })).toBeVisible();

      const summaryEn = page.getByRole("region", { name: "Trip risk summary" });
      await expect(summaryEn.getByText("Expect Delays")).toBeVisible();
      await expect(summaryEn.getByText("1 h 35 min")).toBeVisible();
      await expect(summaryEn.getByText("Hesse, Bavaria")).toBeVisible();
      await expect(summaryEn.getByRole("heading", { name: "Key factors" })).toBeVisible();

      const timelineEn = page.getByRole("region", { name: "Route events & conditions" });
      await expect(timelineEn.getByRole("tab", { name: /Closures\s+1/ })).toBeVisible();
      await expect(timelineEn.getByRole("tab", { name: /Roadworks\s+2/ })).toBeVisible();

      const stopsEn = page.getByRole("region", { name: "Off-exit fuel stops" });
      await expect(stopsEn.getByText("Route avg 1.759 €/L")).toBeVisible();
      await expect(stopsEn.getByText("1.699 €/L")).toBeVisible();
      await expect(
        stopsEn.getByRole("note", { name: "Tankerkönig demo prices active" }),
      ).toBeVisible();
    });

    await test.step("Switch live from EN to DE and verify complete translation with no stale English chrome", async () => {
      const enLanguageGroup = page.getByRole("group", { name: "Language" });
      await enLanguageGroup.getByRole("button", { name: "Switch language to German" }).click();

      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      const storedLocaleDe = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        LOCALE_STORAGE_KEY,
      );
      expect(storedLocaleDe).toBe("de");

      const deLanguageGroup = page.getByRole("group", { name: "Sprache" });
      await expect(
        deLanguageGroup.getByRole("button", { name: "Sprache auf Deutsch umstellen" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        deLanguageGroup.getByRole("button", { name: "Sprache auf Englisch umstellen" }),
      ).toHaveAttribute("aria-pressed", "false");

      // Mode switcher & Trip Planner form
      const modeSwitcherDe = page.getByRole("tablist", { name: "Planungsmodus" });
      await expect(modeSwitcherDe.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
      await expect(modeSwitcherDe.getByRole("tab", { name: "Korridor-Explorer" })).toBeVisible();

      const tripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
      await expect(tripPanelDe.getByRole("combobox", { name: "Start" })).toBeVisible();
      await expect(tripPanelDe.getByRole("combobox", { name: "Ziel" })).toBeVisible();
      await expect(tripPanelDe.getByLabel("Abfahrt")).toBeVisible();
      await expect(tripPanelDe.getByRole("button", { name: "Jetzt", exact: true })).toBeVisible();
      await expect(tripPanelDe.getByRole("button", { name: "Route planen" })).toBeVisible();
      await expect(tripPanelDe.getByText("Beliebte Strecken")).toBeVisible();

      // Saved trips bar
      await expect(page.getByRole("heading", { name: "Gespeicherte Routen" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Route speichern" })).toBeVisible();

      // Risk summary banner
      const summaryDe = page.getByRole("region", { name: "Risikobewertung der Fahrt" });
      await expect(summaryDe).toBeVisible();
      await expect(summaryDe.getByRole("heading", { name: "Routenübersicht" })).toBeVisible();
      await expect(summaryDe.getByText("Verzögerungen erwarten")).toBeVisible();
      await expect(summaryDe.getByText("1 Std. 35 Min.")).toBeVisible();
      await expect(summaryDe.getByText("Hessen, Bayern")).toBeVisible();
      await expect(summaryDe.getByRole("heading", { name: "Wichtige Hinweise" })).toBeVisible();
      await expect(
        summaryDe.getByText("Aktive Autobahnsperrung entlang deiner Route"),
      ).toBeVisible();

      // Timeline tabs & active card badges
      const timelineDe = page.getByRole("region", {
        name: "Meldungen & Bedingungen auf der Route",
      });
      const timelineTabsDe = timelineDe.getByRole("tablist", {
        name: "Meldungen & Bedingungen auf der Route",
      });
      await expect(timelineTabsDe.getByRole("tab", { name: /Sperrungen\s+1/ })).toBeVisible();
      await expect(timelineTabsDe.getByRole("tab", { name: /Warnungen\s+1/ })).toBeVisible();
      await expect(timelineTabsDe.getByRole("tab", { name: /Baustellen\s+2/ })).toBeVisible();
      await expect(timelineTabsDe.getByRole("tab", { name: /Warnmeldungen\s+2/ })).toBeVisible();
      await expect(timelineTabsDe.getByRole("tab", { name: /Ferien\s+1/ })).toBeVisible();
      await expect(timelineTabsDe.getByRole("tab", { name: /Wetter\s+2/ })).toBeVisible();
      await expect(timelineDe.locator('[data-blocked-badge="true"]')).toHaveText("Gesperrt");

      // Stop headings, localized numeric formatting, and demo-price guidance
      const stopsDe = page.getByRole("region", {
        name: "Günstige Tankstopps abseits der Autobahn",
      });
      await expect(stopsDe).toBeVisible();
      await expect(stopsDe.getByText("Routen-Ø 1,759 €/L")).toBeVisible();
      await expect(stopsDe.getByText("1,699 €/L")).toBeVisible();
      await expect(stopsDe.getByText("-6 ct/L vs. Routen-Ø")).toBeVisible();
      await expect(stopsDe.getByText("1,4 km abseits der Route")).toBeVisible();
      await expect(stopsDe.getByText("Bei 82 km")).toBeVisible();
      await expect(stopsDe.getByText("Geöffnet", { exact: true })).toBeVisible();
      await expect(stopsDe.getByText("Geschlossen", { exact: true })).toBeVisible();

      const demoNoticeDe = stopsDe.getByRole("note", { name: "Tankerkönig-Demopreise aktiv" });
      await expect(demoNoticeDe).toBeVisible();
      await expect(demoNoticeDe.getByText("Demopreise", { exact: true })).toBeVisible();
      await expect(demoNoticeDe.getByText(/keine Echtzeitpreise/)).toBeVisible();
      await expect(demoNoticeDe.getByText(/TANKERKOENIG_API_KEY/)).toBeVisible();

      // Map layer toggle pills & mobile switcher
      if (isMobile) {
        const mobileSwitcherDe = page.getByRole("group", { name: "Ansicht wechseln" });
        await expect(
          mobileSwitcherDe.getByRole("button", { name: "Liste", exact: true }),
        ).toBeVisible();
        await mobileSwitcherDe.getByRole("button", { name: "Karte", exact: true }).click();
      }
      const mapLayersDe = page.getByRole("group", { name: "Kartenebenen" });
      await expect(
        mapLayersDe.getByRole("button", { name: "Sperrungen auf der Karte ausblenden" }),
      ).toBeVisible();
      await expect(
        mapLayersDe.getByRole("button", { name: "Tanken & Laden auf der Karte ausblenden" }),
      ).toBeVisible();
      await expect(
        mapLayersDe.getByRole("button", { name: "Wetter auf der Karte ausblenden" }),
      ).toBeVisible();

      // Confirm no stale English chrome copy remains
      await expect(page.getByText("Trip Planner", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Expect Delays", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Off-exit fuel stops", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Demo prices", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Saved trips", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Route events & conditions", { exact: true })).toHaveCount(0);
    });

    await test.step("Reload page and verify DE persists via localStorage with zero hydration warnings", async () => {
      await page.reload({ waitUntil: "domcontentloaded" });

      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      const deLanguageGroup = page.getByRole("group", { name: "Sprache" });
      await expect(
        deLanguageGroup.getByRole("button", { name: "Sprache auf Deutsch umstellen" }),
      ).toHaveAttribute("aria-pressed", "true");

      await expect(page.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Korridor-Explorer" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Route planen" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Gespeicherte Routen" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Bereit zur Planung" })).toBeVisible();
      await expect(page.getByText("Trip Planner", { exact: true })).toHaveCount(0);
      runtimeHealth.assertClean();
    });

    await test.step("Switch live from DE back to EN with active results, verify complete translation and reload persistence", async () => {
      // Load a trip while in DE so live DE -> EN translation is verified across risk, timeline, stops, and demo prices too.
      const deTripPromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/trip") &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
      await page.getByRole("button", { name: "München → Hamburg" }).click();
      await deTripPromise;

      await expect(
        page
          .getByRole("region", { name: "Risikobewertung der Fahrt" })
          .getByText("Verzögerungen erwarten"),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Günstige Tankstopps abseits der Autobahn" }),
      ).toBeVisible();

      const deLanguageGroup = page.getByRole("group", { name: "Sprache" });
      await deLanguageGroup.getByRole("button", { name: "Sprache auf Englisch umstellen" }).click();

      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      const storedLocaleEn = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        LOCALE_STORAGE_KEY,
      );
      expect(storedLocaleEn).toBe("en");

      await expect(page.getByRole("tab", { name: "Trip Planner" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Plan trip" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Saved trips" })).toBeVisible();

      const summaryBackEn = page.getByRole("region", { name: "Trip risk summary" });
      await expect(summaryBackEn.getByText("Expect Delays")).toBeVisible();
      await expect(summaryBackEn.getByRole("heading", { name: "Key factors" })).toBeVisible();

      const timelineBackEn = page.getByRole("region", { name: "Route events & conditions" });
      await expect(timelineBackEn.getByRole("tab", { name: /Closures\s+1/ })).toBeVisible();
      await expect(timelineBackEn.getByRole("tab", { name: /Roadworks\s+2/ })).toBeVisible();

      const stopsBackEn = page.getByRole("region", { name: "Off-exit fuel stops" });
      await expect(stopsBackEn.getByText("1.699 €/L")).toBeVisible();
      await expect(
        stopsBackEn.getByRole("note", { name: "Tankerkönig demo prices active" }),
      ).toBeVisible();

      await expect(page.getByText("Routenplaner", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Gespeicherte Routen", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Verzögerungen erwarten", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Demopreise", { exact: true })).toHaveCount(0);

      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(
        page
          .getByRole("group", { name: "Language" })
          .getByRole("button", { name: "Switch language to English" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("tab", { name: "Trip Planner" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Ready to plan" })).toBeVisible();
      runtimeHealth.assertClean();
    });
  });
});

test.describe("Saved Trips localStorage lifecycle", () => {
  test("persists saved trip and corridor across reloads, restores form state with fresh fetches, and stays removed after deletion", async ({
    page,
    offlineApi,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const savedSection = page.getByRole("region", { name: "Saved trips" });
    await expect(savedSection.getByText("No saved trips or corridors yet.")).toBeVisible();
    await expect(savedSection.getByRole("button", { name: "Save trip" })).toHaveCount(0);

    await test.step("Plan and save an A->B Diesel trip", async () => {
      await planStandardTrip(page, {
        vehicleLabel: "Diesel",
        departureLocal: "2026-11-15T10:30",
      });
      expect(offlineApi.tripRequests).toHaveLength(1);

      const saveTripButton = savedSection.getByRole("button", { name: "Save trip" });
      await expect(saveTripButton).toBeVisible();
      await saveTripButton.click();

      const savedIndicator = savedSection.getByRole("button", { name: "Saved", exact: true });
      await expect(savedIndicator).toHaveAttribute("aria-disabled", "true");

      await expect(
        savedSection.getByRole("button", {
          name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        }),
      ).toBeVisible();
    });

    await test.step("Inspect and save an A3 EV corridor", async () => {
      const roadsResponsePromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/roads") &&
          response.request().method() === "GET" &&
          response.status() === 200,
      );
      await page.getByRole("tab", { name: "Corridor Explorer" }).click();
      await roadsResponsePromise;

      const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      await corridorPanel.getByRole("button", { name: "A3", exact: true }).click();
      await corridorPanel
        .getByRole("radiogroup", { name: "Vehicle fuel / power" })
        .getByRole("radio", { name: "EV", exact: true })
        .click();

      const corridorResponsePromise = page.waitForResponse(
        (response) =>
          response.url().includes("/api/corridor/A3") &&
          response.request().method() === "GET" &&
          response.status() === 200,
      );
      await corridorPanel.getByRole("button", { name: "Inspect corridor" }).click();
      await corridorResponsePromise;
      expect(offlineApi.corridorRequests).toHaveLength(1);

      await savedSection.getByRole("button", { name: "Save corridor" }).click();
      await expect(
        savedSection.getByRole("button", { name: "Reload saved corridor: A3 (EV)" }),
      ).toBeVisible();

      const rawStorage = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        SAVED_TRIPS_STORAGE_KEY,
      );
      expect(rawStorage).not.toBeNull();
      const parsed = JSON.parse(rawStorage ?? "[]") as unknown[];
      expect(parsed).toHaveLength(2);
    });

    await test.step("Reload page and verify both saved entries persist in localStorage", async () => {
      await page.reload({ waitUntil: "domcontentloaded" });

      const reloadedTripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
      await expect(reloadedTripPanel.getByRole("combobox", { name: "Origin" })).toHaveValue("");
      await expect(reloadedTripPanel.getByRole("combobox", { name: "Destination" })).toHaveValue(
        "",
      );
      await expect(page.getByRole("heading", { name: "Ready to plan" })).toBeVisible();

      const reloadedSaved = page.getByRole("region", { name: "Saved trips" });
      await expect(
        reloadedSaved.getByRole("button", {
          name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        }),
      ).toBeVisible();
      await expect(
        reloadedSaved.getByRole("button", { name: "Reload saved corridor: A3 (EV)" }),
      ).toBeVisible();
    });

    await test.step("Click saved A->B trip entry to restore form state and trigger a fresh /api/trip fetch", async () => {
      const freshTripPromise = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/trip") &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );

      await page
        .getByRole("region", { name: "Saved trips" })
        .getByRole("button", {
          name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        })
        .click();
      await freshTripPromise;

      expect(offlineApi.tripRequests).toHaveLength(2);
      expect(offlineApi.tripRequests[1]).toMatchObject({
        origin: { lat: 50.1109, lon: 8.6821 },
        destination: { lat: 49.7913, lon: 9.9534 },
        vehicleType: "diesel",
      });

      const tripPanel = page.getByRole("tabpanel", { name: "Trip Planner" });
      await expect(page.getByRole("tab", { name: "Trip Planner" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(tripPanel.getByRole("combobox", { name: "Origin" })).toHaveValue(
        "Frankfurt am Main, Hessen",
      );
      await expect(tripPanel.getByRole("combobox", { name: "Destination" })).toHaveValue(
        "Würzburg, Bayern",
      );
      await expect(
        tripPanel
          .getByRole("radiogroup", { name: "Vehicle fuel / power" })
          .getByRole("radio", { name: "Diesel", exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      const summaryBanner = page.getByRole("region", { name: "Trip risk summary" });
      await expect(summaryBanner.getByText("Expect Delays")).toBeVisible();
      await expect(summaryBanner.getByText("118 km")).toBeVisible();
    });

    await test.step("Click saved corridor entry to restore Corridor Explorer state and trigger a fresh /api/corridor/A3 fetch", async () => {
      const freshCorridorPromise = page.waitForResponse(
        (response) =>
          response.url().includes("/api/corridor/A3") &&
          response.url().includes("vehicleType=ev") &&
          response.request().method() === "GET" &&
          response.status() === 200,
      );

      await page
        .getByRole("region", { name: "Saved trips" })
        .getByRole("button", { name: "Reload saved corridor: A3 (EV)" })
        .click();
      await freshCorridorPromise;

      expect(offlineApi.corridorRequests).toHaveLength(2);
      await expect(page.getByRole("tab", { name: "Corridor Explorer" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      await expect(corridorPanel.getByLabel("Autobahn", { exact: true })).toHaveValue("A3");
      await expect(
        corridorPanel
          .getByRole("radiogroup", { name: "Vehicle fuel / power" })
          .getByRole("radio", { name: "EV", exact: true }),
      ).toHaveAttribute("aria-checked", "true");
      await expect(page.getByRole("region", { name: "Motorway EV charging stops" })).toBeVisible();
    });

    await test.step("Remove saved entries and verify they stay removed after reload", async () => {
      const savedRegion = page.getByRole("region", { name: "Saved trips" });
      await savedRegion
        .getByRole("button", {
          name: "Remove saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        })
        .click();
      await expect(
        savedRegion.getByRole("button", {
          name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        }),
      ).toHaveCount(0);

      await savedRegion.getByRole("button", { name: "Remove saved corridor: A3 (EV)" }).click();
      await expect(savedRegion.getByText("No saved trips or corridors yet.")).toBeVisible();
      await expect(savedRegion.getByRole("button", { name: "Save corridor" })).toBeVisible();

      await page.reload({ waitUntil: "domcontentloaded" });

      const afterReloadSaved = page.getByRole("region", { name: "Saved trips" });
      await expect(afterReloadSaved.getByText("No saved trips or corridors yet.")).toBeVisible();
      const rawAfterReload = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        SAVED_TRIPS_STORAGE_KEY,
      );
      expect(JSON.parse(rawAfterReload ?? "[]")).toEqual([]);
    });
  });
});
