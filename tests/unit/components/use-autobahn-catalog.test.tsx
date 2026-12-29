// @vitest-environment happy-dom
import { act } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { I18nProvider } from "@/i18n/provider";
import { getRequestUrl, jsonResponse } from "../helpers/http";
import { createComponentTestHarness, createSampleCorridorResponse } from "./test-helpers";

function getTabPanelForTab(container: HTMLElement, tabIndex: number): HTMLElement {
  const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const panelId = tabs[tabIndex]?.getAttribute("aria-controls");
  if (!panelId) {
    throw new Error(`Missing aria-controls on tab index ${tabIndex}`);
  }
  const panel = container.querySelector<HTMLElement>(`#${CSS.escape(panelId)}`);
  if (!panel) {
    throw new Error(`Missing tabpanel #${panelId}`);
  }
  return panel;
}

function getSelectByLabel(container: HTMLElement, labelText: string): HTMLSelectElement | null {
  const labels = Array.from(container.querySelectorAll<HTMLLabelElement>("label"));
  const matchingLabel = labels.find((label) => label.textContent?.trim() === labelText);
  if (!matchingLabel?.htmlFor) {
    return null;
  }
  return container.querySelector<HTMLSelectElement>(`#${CSS.escape(matchingLabel.htmlFor)}`);
}

describe("useAutobahnCatalog preloaded initialRoads behavior (#135)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
  });

  it("hydrates directly in ready state with initialRoads and initialCorridorDraft without loading flash or redundant /api/roads fetch", async () => {
    const preloadedRoads = ["A1", "A2", "A3", "A7", "A9"];
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const element = (
      <I18nProvider initialLocale="en">
        <AppShell
          initialMode="corridor"
          initialCorridorDraft={{ roadId: "A3" }}
          initialRoads={preloadedRoads}
          initialRequestState={{ status: "ready", plan: createSampleCorridorResponse() }}
        />
      </I18nProvider>
    );

    // SSR HTML already contains the ready select options, pre-selected A3, and no loading message
    const ssrHtml = renderToString(element);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ssrHtml).toContain('value="A3"');
    expect(ssrHtml).not.toContain("Loading Autobahn list");

    harness.container.innerHTML = ssrHtml;
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    harness.hydrate(element, { onRecoverableError });
    await act(async () => {
      await Promise.resolve();
    });

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    expect(roadSelect.disabled).toBe(false);
    expect(roadSelect.value).toBe("A3");
    expect(
      Array.from(roadSelect.options)
        .map((opt) => opt.value)
        .filter((v) => v.length > 0),
    ).toEqual(preloadedRoads);
    expect(corridorPanel.querySelector('[role="status"]')).toBeNull();
    expect(corridorPanel.querySelector('a[href="/en/autobahn/a3"]')?.textContent?.trim()).toBe(
      "A3",
    );

    // Switching to Trip Planner and back to Corridor Explorer must still not fetch /api/roads
    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    await act(async () => {
      tabs[0]?.click();
      await Promise.resolve();
    });
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(roadSelect.value).toBe("A3");
  });

  it("normalizes, deduplicates, and filters invalid entries from initialRoads so pre-selection, quick-pick pills, and option keys stay canonical", () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    harness.render(
      <AppShell
        initialMode="corridor"
        initialCorridorDraft={{ roadId: " a3 " }}
        initialRoads={[" a3 ", "A1", "a3", "A 7", "invalid", "B10", "A1"]}
      />,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    expect(roadSelect.disabled).toBe(false);
    expect(roadSelect.value).toBe("A3");
    expect(
      Array.from(roadSelect.options)
        .map((opt) => opt.value)
        .filter((v) => v.length > 0),
    ).toEqual(["A3", "A1", "A7"]);
    expect(corridorPanel.querySelector('a[href="/en/autobahn/a3"]')?.textContent?.trim()).toBe(
      "A3",
    );
    expect(corridorPanel.querySelector('a[href="/en/autobahn/a1"]')?.textContent?.trim()).toBe(
      "A1",
    );
    expect(corridorPanel.querySelector('a[href="/en/autobahn/a7"]')?.textContent?.trim()).toBe(
      "A7",
    );
  });

  it("falls back to fetching /api/roads when initialRoads is empty or contains no valid Autobahn IDs", async () => {
    const requestedPaths: string[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((input) => {
      const url = new URL(getRequestUrl(input), "http://localhost");
      requestedPaths.push(url.pathname);
      if (url.pathname === "/api/roads") {
        return Promise.resolve(jsonResponse(["A1", "A3", "A9"]));
      }
      return Promise.resolve(jsonResponse([]));
    });
    vi.stubGlobal("fetch", fetchMock);

    // 1. Empty initialRoads=[] on corridor mode immediately falls back to /api/roads
    harness.render(
      <AppShell initialMode="corridor" initialCorridorDraft={{ roadId: "A3" }} initialRoads={[]} />,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(requestedPaths).toEqual(["/api/roads"]);
    const corridorPanel = getTabPanelForTab(harness.container, 1);
    const roadSelect = getSelectByLabel(corridorPanel, "Autobahn")!;
    expect(roadSelect.disabled).toBe(false);
    expect(roadSelect.value).toBe("A3");
    expect(
      Array.from(roadSelect.options)
        .map((opt) => opt.value)
        .filter((v) => v.length > 0),
    ).toEqual(["A1", "A3", "A9"]);

    // 2. Invalid-only initialRoads starting on Trip mode stays idle until user switches to Corridor
    harness.unmount();
    requestedPaths.length = 0;

    harness.render(<AppShell initialMode="trip" initialRoads={["", "B12", "not-a-road"]} />);
    expect(requestedPaths).toEqual([]);

    const tabs = Array.from(harness.container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    await act(async () => {
      tabs[1]?.click();
      await Promise.resolve();
    });

    expect(requestedPaths).toEqual(["/api/roads"]);
    const secondCorridorPanel = getTabPanelForTab(harness.container, 1);
    const secondSelect = getSelectByLabel(secondCorridorPanel, "Autobahn")!;
    expect(secondSelect.disabled).toBe(false);
    expect(
      Array.from(secondSelect.options)
        .map((opt) => opt.value)
        .filter((v) => v.length > 0),
    ).toEqual(["A1", "A3", "A9"]);
  });
});
