import { de } from "@/i18n/de";
import { en } from "@/i18n/en";
import { LOCALE_COOKIE_NAME, LOCALE_STORAGE_KEY } from "@/i18n/types";
import { SAVED_TRIPS_STORAGE_KEY } from "@/lib/saved-trips";
import { expect, test } from "./fixtures";
import {
  gotoHydratedApp,
  isMobileProject,
  planStandardTrip,
  reloadHydratedApp,
  waitForApiResponse,
} from "./helpers";

test.describe("Bilingual EN <-> DE URL-backed switching & reload persistence", () => {
  test("navigates cleanly between /en and /de, translates active Trip Planner results without redundant API calls, persists cookie + localStorage, and reloads cleanly with zero hydration mismatches", async ({
    page,
    offlineApi,
    runtimeHealth,
  }, testInfo) => {
    const isMobile = isMobileProject(testInfo);

    await gotoHydratedApp(page, "/en?utm_source=e2e#timeline");
    await expect(page).toHaveURL(/\/en\?utm_source=e2e#timeline$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveTitle(en.seo.title);

    await planStandardTrip(page, {
      vehicleLabel: "Diesel",
      departureLocal: "2026-11-15T10:30",
    });
    expect(offlineApi.tripRequests).toHaveLength(1);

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

    await test.step("Switch live from EN to DE and verify URL navigation, cookie/localStorage persistence, preserved drafts/results, zero extra API calls, and complete translation", async () => {
      const enLanguageGroup = page.getByRole("group", { name: "Language" });
      await enLanguageGroup.getByRole("button", { name: "Switch language to German" }).click();

      await expect(page).toHaveURL(/\/de\?utm_source=e2e#timeline$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(de.seo.title);

      const storedLocaleDe = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        LOCALE_STORAGE_KEY,
      );
      expect(storedLocaleDe).toBe("de");
      const localeCookieDe = (await page.context().cookies()).find(
        (cookie) => cookie.name === LOCALE_COOKIE_NAME,
      );
      expect(localeCookieDe?.value).toBe("de");
      expect(offlineApi.tripRequests).toHaveLength(1);

      const deLanguageGroup = page.getByRole("group", { name: "Sprache" });
      await expect(
        deLanguageGroup.getByRole("button", { name: "Sprache auf Deutsch umstellen" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        deLanguageGroup.getByRole("button", { name: "Sprache auf Englisch umstellen" }),
      ).toHaveAttribute("aria-pressed", "false");

      // Mode switcher & Trip Planner form (with preserved drafts)
      const modeSwitcherDe = page.getByRole("tablist", { name: "Planungsmodus" });
      await expect(modeSwitcherDe.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
      await expect(modeSwitcherDe.getByRole("tab", { name: "Korridor-Explorer" })).toBeVisible();

      const tripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
      await expect(tripPanelDe.getByRole("combobox", { name: "Start" })).toHaveValue(
        "Frankfurt am Main, Hessen",
      );
      await expect(tripPanelDe.getByRole("combobox", { name: "Ziel" })).toHaveValue(
        "Würzburg, Bayern",
      );
      await expect(tripPanelDe.getByLabel("Abfahrt")).toHaveValue("2026-11-15T10:30");
      await expect(
        tripPanelDe
          .getByRole("radiogroup", { name: "Antrieb / Kraftstoff" })
          .getByRole("radio", { name: "Diesel", exact: true }),
      ).toHaveAttribute("aria-checked", "true");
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
      await expect(stopsDe.getByText("Geöffnet", { exact: true })).toHaveCount(0);
      await expect(stopsDe.getByText("Geschlossen", { exact: true })).toBeVisible();

      const demoNoticeDe = stopsDe.getByRole("note", { name: "Tankerkönig-Demopreise aktiv" });
      await expect(demoNoticeDe).toBeVisible();
      await expect(demoNoticeDe.getByText("Tankerkönig-Demopreise aktiv")).toBeVisible();
      await expect(demoNoticeDe.getByText(/keine Echtzeitpreise/)).toBeVisible();
      await expect(demoNoticeDe.getByText(/TANKERKOENIG_API_KEY/)).toHaveCount(0);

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
      await expect(page.getByText("Tankerkönig demo prices active", { exact: true })).toHaveCount(
        0,
      );
      await expect(page.getByText("Saved trips", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Route events & conditions", { exact: true })).toHaveCount(0);
    });

    await test.step("Reload page on /de and verify locale persists, drafts reset, and zero hydration warnings occur", async () => {
      await reloadHydratedApp(page);

      await expect(page).toHaveURL(/\/de\?utm_source=e2e#timeline$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(de.seo.title);
      const deLanguageGroup = page.getByRole("group", { name: "Sprache" });
      await expect(
        deLanguageGroup.getByRole("button", { name: "Sprache auf Deutsch umstellen" }),
      ).toHaveAttribute("aria-pressed", "true");

      const reloadedTripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
      await expect(reloadedTripPanelDe.getByRole("combobox", { name: "Start" })).toHaveValue("");
      await expect(reloadedTripPanelDe.getByRole("combobox", { name: "Ziel" })).toHaveValue("");
      await expect(page.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Korridor-Explorer" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Route planen" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Gespeicherte Routen" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Bereit zur Planung" })).toBeVisible();
      await expect(page.getByText("Trip Planner", { exact: true })).toHaveCount(0);
      runtimeHealth.assertClean();
    });

    await test.step("Switch live from DE back to EN with active results, verify URL navigation, zero extra API calls, and reload persistence", async () => {
      // Load a trip while in DE so live DE -> EN translation is verified across risk, timeline, stops, and demo prices too.
      const tripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
      const originInputDe = tripPanelDe.getByRole("combobox", { name: "Start" });
      await originInputDe.click();
      await originInputDe.fill("Frankfurt");
      await tripPanelDe
        .getByRole("listbox", { name: "Start" })
        .getByRole("option", { name: "Frankfurt am Main, Hessen" })
        .click();

      const destInputDe = tripPanelDe.getByRole("combobox", { name: "Ziel" });
      await destInputDe.click();
      await destInputDe.fill("Würzburg");
      await tripPanelDe
        .getByRole("listbox", { name: "Ziel" })
        .getByRole("option", { name: "Würzburg, Bayern" })
        .click();

      const deTripPromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
      await tripPanelDe.getByRole("button", { name: "Route planen" }).click();
      await deTripPromise;
      expect(offlineApi.tripRequests).toHaveLength(2);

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

      await expect(page).toHaveURL(/\/en\?utm_source=e2e#timeline$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page).toHaveTitle(en.seo.title);
      expect(offlineApi.tripRequests).toHaveLength(2);

      const storedLocaleEn = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        LOCALE_STORAGE_KEY,
      );
      expect(storedLocaleEn).toBe("en");
      const localeCookieEn = (await page.context().cookies()).find(
        (cookie) => cookie.name === LOCALE_COOKIE_NAME,
      );
      expect(localeCookieEn?.value).toBe("en");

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
      await expect(page.getByText("Tankerkönig-Demopreise aktiv", { exact: true })).toHaveCount(0);

      await reloadHydratedApp(page);
      await expect(page).toHaveURL(/\/en\?utm_source=e2e#timeline$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page).toHaveTitle(en.seo.title);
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

  test("honors direct /de URL over conflicting localStorage 'en' with zero hydration warnings, and redirects / via NEXT_LOCALE cookie over Accept-Language", async ({
    page,
    runtimeHealth,
  }) => {
    await page.setExtraHTTPHeaders({
      "Accept-Language": "en-US,en;q=0.9",
    });

    await test.step("Direct /de navigation overrides stale localStorage='en' with zero hydration flash", async () => {
      await gotoHydratedApp(page, "/en");
      await page.evaluate((key) => {
        window.localStorage.setItem(key, "en");
      }, LOCALE_STORAGE_KEY);
      await page.context().clearCookies();

      await gotoHydratedApp(page, "/de");

      await expect(page).toHaveURL(/\/de$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(de.seo.title);
      await expect(
        page
          .getByRole("group", { name: "Sprache" })
          .getByRole("button", { name: "Sprache auf Deutsch umstellen" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Korridor-Explorer" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Route planen" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Bereit zur Planung" })).toBeVisible();
      await expect(page.getByText("Trip Planner", { exact: true })).toHaveCount(0);
      runtimeHealth.assertClean();
    });

    await test.step("Visiting / after switching to DE honors persisted NEXT_LOCALE cookie even when Accept-Language prefers English", async () => {
      await gotoHydratedApp(page, "/en");
      await page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" })
        .click();

      await expect(page).toHaveURL(/\/de$/);
      const localeCookie = (await page.context().cookies()).find(
        (cookie) => cookie.name === LOCALE_COOKIE_NAME,
      );
      expect(localeCookie?.value).toBe("de");

      await gotoHydratedApp(page, "/");

      await expect(page).toHaveURL(/\/de$/);
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page).toHaveTitle(de.seo.title);
      await expect(page.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Route planen" })).toBeVisible();
      runtimeHealth.assertClean();
    });
  });

  test("switches EN <-> DE cleanly in-session when localStorage throws errors", async ({
    page,
    runtimeHealth,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException("Storage access denied", "SecurityError");
        },
      });
    });

    await gotoHydratedApp(page, "/en");
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("tab", { name: "Trip Planner" })).toBeVisible();

    await page
      .getByRole("group", { name: "Language" })
      .getByRole("button", { name: "Switch language to German" })
      .click();

    await expect(page).toHaveURL(/\/de$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page).toHaveTitle(de.seo.title);
    await expect(page.getByRole("tab", { name: "Routenplaner" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Route planen" })).toBeVisible();

    await page
      .getByRole("group", { name: "Sprache" })
      .getByRole("button", { name: "Sprache auf Englisch umstellen" })
      .click();

    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveTitle(en.seo.title);
    await expect(page.getByRole("tab", { name: "Trip Planner" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Plan trip" })).toBeVisible();
    runtimeHealth.assertClean();
  });
});

test.describe("Saved Trips localStorage lifecycle", () => {
  test("persists saved trip and corridor across reloads, restores form state with fresh fetches, and stays removed after deletion", async ({
    page,
    offlineApi,
  }) => {
    await gotoHydratedApp(page);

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
      const roadsResponsePromise = waitForApiResponse(page, { path: "/api/roads" });
      await page.getByRole("tab", { name: "Corridor Explorer" }).click();
      await roadsResponsePromise;

      const corridorPanel = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      await corridorPanel.getByLabel("Autobahn", { exact: true }).selectOption("A3");
      await corridorPanel
        .getByRole("radiogroup", { name: "Vehicle fuel / power" })
        .getByRole("radio", { name: "EV", exact: true })
        .click();

      const corridorResponsePromise = waitForApiResponse(page, { path: "/api/corridor/A3" });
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
      await reloadHydratedApp(page);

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
      const freshTripPromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });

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
      const freshCorridorPromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "ev" },
      });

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
      await expect(page.getByRole("region", { name: "Autobahn EV charging stops" })).toBeVisible();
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

      await reloadHydratedApp(page);

      const afterReloadSaved = page.getByRole("region", { name: "Saved trips" });
      await expect(afterReloadSaved.getByText("No saved trips or corridors yet.")).toBeVisible();
      const rawAfterReload = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        SAVED_TRIPS_STORAGE_KEY,
      );
      expect(JSON.parse(rawAfterReload ?? "[]")).toEqual([]);
    });
  });

  test("keeps saved A->B trips and Autobahn corridors accessible, reloadable, and removable seamlessly across /de and /en", async ({
    page,
    offlineApi,
    runtimeHealth,
  }) => {
    await gotoHydratedApp(page, "/en");

    await test.step("Save an A->B Diesel trip and an A3 EV corridor on /en", async () => {
      const savedSectionEn = page.getByRole("region", { name: "Saved trips" });
      await planStandardTrip(page, {
        vehicleLabel: "Diesel",
        departureLocal: "2026-11-15T10:30",
      });
      await savedSectionEn.getByRole("button", { name: "Save trip" }).click();
      await expect(
        savedSectionEn.getByRole("button", {
          name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        }),
      ).toBeVisible();

      const roadsPromise = waitForApiResponse(page, { path: "/api/roads" });
      await page.getByRole("tab", { name: "Corridor Explorer" }).click();
      await roadsPromise;

      const corridorPanelEn = page.getByRole("tabpanel", { name: "Corridor Explorer" });
      await corridorPanelEn.getByLabel("Autobahn", { exact: true }).selectOption("A3");
      await corridorPanelEn
        .getByRole("radiogroup", { name: "Vehicle fuel / power" })
        .getByRole("radio", { name: "EV", exact: true })
        .click();

      const corridorPromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "ev" },
      });
      await corridorPanelEn.getByRole("button", { name: "Inspect corridor" }).click();
      await corridorPromise;

      await savedSectionEn.getByRole("button", { name: "Save corridor" }).click();
      await expect(
        savedSectionEn.getByRole("button", { name: "Reload saved corridor: A3 (EV)" }),
      ).toBeVisible();
    });

    await test.step("Access, reload, and remove saved entries on /de", async () => {
      await page
        .getByRole("group", { name: "Language" })
        .getByRole("button", { name: "Switch language to German" })
        .click();
      await expect(page).toHaveURL(/\/de\?mode=corridor$/);
      await reloadHydratedApp(page);
      await expect(page).toHaveURL(/\/de\?mode=corridor$/);

      const savedSectionDe = page.getByRole("region", { name: "Gespeicherte Routen" });
      const reloadTripDe = savedSectionDe.getByRole("button", {
        name: "Gespeicherte Route laden: Frankfurt am Main, Hessen nach Würzburg, Bayern (Diesel)",
      });
      const reloadCorridorDe = savedSectionDe.getByRole("button", {
        name: "Gespeicherten Korridor laden: A3 (Elektro (EV))",
      });
      await expect(reloadTripDe).toBeVisible();
      await expect(reloadCorridorDe).toBeVisible();

      const deTripPromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
      await reloadTripDe.click();
      await deTripPromise;

      await expect(page).toHaveURL(/\/de$/);
      expect(offlineApi.tripRequests).toHaveLength(2);
      const tripPanelDe = page.getByRole("tabpanel", { name: "Routenplaner" });
      await expect(tripPanelDe.getByRole("combobox", { name: "Start" })).toHaveValue(
        "Frankfurt am Main, Hessen",
      );
      await expect(tripPanelDe.getByRole("combobox", { name: "Ziel" })).toHaveValue(
        "Würzburg, Bayern",
      );
      await expect(
        page
          .getByRole("region", { name: "Risikobewertung der Fahrt" })
          .getByText("Verzögerungen erwarten"),
      ).toBeVisible();

      const deCorridorPromise = waitForApiResponse(page, {
        path: "/api/corridor/A3",
        query: { vehicleType: "ev" },
      });
      await reloadCorridorDe.click();
      await deCorridorPromise;

      await expect(page).toHaveURL(/\/de\?mode=corridor$/);
      expect(offlineApi.corridorRequests).toHaveLength(2);
      await expect(page.getByRole("heading", { name: "Korridorübersicht" })).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Schnellladestopps an der Autobahn" }),
      ).toBeVisible();

      await savedSectionDe
        .getByRole("button", { name: "Gespeicherten Korridor entfernen: A3 (Elektro (EV))" })
        .click();
      await expect(reloadCorridorDe).toHaveCount(0);
      await expect(reloadTripDe).toBeVisible();
    });

    await test.step("Verify deletion persists and remaining saved entry reloads & removes cleanly back on /en", async () => {
      await page
        .getByRole("group", { name: "Sprache" })
        .getByRole("button", { name: "Sprache auf Englisch umstellen" })
        .click();
      await expect(page).toHaveURL(/\/en\?mode=corridor$/);
      await reloadHydratedApp(page);
      await expect(page).toHaveURL(/\/en\?mode=corridor$/);

      const savedSectionEn = page.getByRole("region", { name: "Saved trips" });
      await expect(
        savedSectionEn.getByRole("button", { name: "Reload saved corridor: A3 (EV)" }),
      ).toHaveCount(0);

      const reloadTripEn = savedSectionEn.getByRole("button", {
        name: "Reload saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
      });
      await expect(reloadTripEn).toBeVisible();

      const enTripPromise = waitForApiResponse(page, { path: "/api/trip", method: "POST" });
      await reloadTripEn.click();
      await enTripPromise;

      expect(offlineApi.tripRequests).toHaveLength(3);
      await expect(
        page.getByRole("region", { name: "Trip risk summary" }).getByText("Expect Delays"),
      ).toBeVisible();

      await savedSectionEn
        .getByRole("button", {
          name: "Remove saved trip: Frankfurt am Main, Hessen to Würzburg, Bayern (Diesel)",
        })
        .click();
      await expect(savedSectionEn.getByText("No saved trips or corridors yet.")).toBeVisible();

      await reloadHydratedApp(page);
      await expect(
        page
          .getByRole("region", { name: "Saved trips" })
          .getByText("No saved trips or corridors yet."),
      ).toBeVisible();
      runtimeHealth.assertClean();
    });
  });
});
