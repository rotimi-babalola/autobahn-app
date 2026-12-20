// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AppShell,
  type AppShellController,
  type AppShellMapSlotProps,
} from "@/components/AppShell";
import type { AutobahnItem } from "@/modules/autobahn-feed/types";
import type { TripPlanResponse } from "@/types/trip-plan";
import {
  createComponentTestHarness,
  createDeferred,
  createSampleTripResponse,
  getButtonByText,
} from "./test-helpers";

function createWebcam(overrides: Partial<AutobahnItem> = {}): AutobahnItem {
  return {
    id: "cam-a3-1",
    roadId: "A3",
    kind: "webcam",
    title: "A3 Aschaffenburg West",
    subtitle: "Richtung Würzburg",
    description: [],
    point: { lat: 49.973, lon: 9.104 },
    isBlocked: false,
    imageUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg",
    streamUrl: "https://verkehr.autobahn.de/o/autobahn/cam-a3-1.m3u8",
    ...overrides,
  };
}

function createMapWebcamProbe(webcams: readonly AutobahnItem[]) {
  const observed: { mapSlot: AppShellMapSlotProps | null } = { mapSlot: null };
  const renderMap = (props: AppShellMapSlotProps) => {
    observed.mapSlot = props;
    return (
      <div data-testid="map-webcam-probe">
        {webcams.map((webcam, index) => (
          <button
            key={`${webcam.id}-${index}`}
            type="button"
            data-testid={`open-webcam-${webcam.id}`}
            onClick={() => props.onOpenWebcam(webcam)}
          >
            Open {webcam.title}
          </button>
        ))}
      </div>
    );
  };
  return { observed, renderMap };
}

describe("Live Webcam Preview Modal (#80)", () => {
  const harness = createComponentTestHarness();

  beforeEach(() => {
    harness.setup();
  });

  afterEach(() => {
    harness.teardown();
    document.body.style.overflow = "";
  });

  it("renders nothing when closed and opens an accessible monochrome dialog with webcam metadata and snapshot image via the App Shell map seam", () => {
    const webcamWithSubtitle = createWebcam();
    const webcamWithoutSubtitle = createWebcam({
      id: "cam-a9-2",
      roadId: "A9",
      title: "A9 Allershausen",
      subtitle: "   ",
      imageUrl: "http://verkehr.autobahn.de/o/autobahn/cam-a9-2.jpg",
      streamUrl: undefined,
    });
    const probe = createMapWebcamProbe([webcamWithSubtitle, webcamWithoutSubtitle]);
    const plan = createSampleTripResponse();

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    // Closed by default
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();

    // Open webcam with subtitle from map probe
    const triggerButton = harness.container.querySelector<HTMLButtonElement>(
      '[data-testid="open-webcam-cam-a3-1"]',
    );
    expect(triggerButton).not.toBeNull();

    act(() => {
      triggerButton?.focus();
      triggerButton?.click();
    });

    const dialog = harness.container.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("aria-modal")).toBe("true");

    const labelledById = dialog?.getAttribute("aria-labelledby");
    expect(labelledById).toBeTruthy();
    const heading = harness.container.querySelector<HTMLElement>(`#${CSS.escape(labelledById!)}`);
    expect(heading?.textContent?.trim()).toBe("A3 Aschaffenburg West");

    // Fixed full-viewport dimmed backdrop overlaying sidebar and map cleanly
    const backdrop = harness.container.querySelector<HTMLElement>("[data-webcam-backdrop]");
    expect(backdrop).not.toBeNull();
    expect(backdrop?.className).toContain("fixed");
    expect(backdrop?.className).toContain("inset-0");
    expect(backdrop?.className).toContain("z-50");
    expect(backdrop?.className).toContain("bg-uber-black/60");

    // Monochrome dialog surface with 16px card radius, Level 2 shadow, and zero horizontal overflow guards
    expect(dialog?.className).toContain("bg-canvas");
    expect(dialog?.className).toContain("rounded-card");
    expect(dialog?.className).toContain("shadow-card");
    expect(dialog?.className).toContain("w-full");
    expect(dialog?.className).toContain("max-w-2xl");
    expect(dialog?.className).toContain("min-w-0");

    // Webcam-blue road metadata badge
    const roadBadge = dialog?.querySelector<HTMLElement>("[data-webcam-road-badge]");
    expect(roadBadge).not.toBeNull();
    expect(roadBadge?.textContent).toContain("Autobahn");
    expect(roadBadge?.textContent).toContain("A3");
    expect(roadBadge?.className).toContain("bg-status-webcam-bg");
    expect(roadBadge?.className).toContain("text-status-webcam-text");

    // Optional location subtitle rendered
    expect(dialog?.textContent).toContain("Location");
    expect(dialog?.textContent).toContain("Richtung Würzburg");

    // Accessible >= 44px pill close button
    const closeButton = dialog ? getButtonByText(dialog, "Close preview") : null;
    expect(closeButton).not.toBeNull();
    expect(closeButton?.className).toContain("min-h-[44px]");
    expect(closeButton?.className).toContain("rounded-pill");

    // Live snapshot image with localized alt
    const img = dialog?.querySelector<HTMLImageElement>("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://verkehr.autobahn.de/o/autobahn/cam-a3-1.jpg");
    expect(img?.getAttribute("alt")).toBe("Live webcam snapshot: A3 Aschaffenburg West");

    // Open webcam without subtitle (whitespace-only subtitle omitted)
    act(() => {
      closeButton?.click();
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();

    const triggerWithoutSubtitle = harness.container.querySelector<HTMLButtonElement>(
      '[data-testid="open-webcam-cam-a9-2"]',
    );
    act(() => {
      triggerWithoutSubtitle?.click();
    });

    const secondDialog = harness.container.querySelector<HTMLElement>('[role="dialog"]');
    expect(secondDialog).not.toBeNull();
    expect(secondDialog?.textContent).toContain("A9");
    expect(secondDialog?.textContent).toContain("A9 Allershausen");
    expect(secondDialog?.textContent).not.toContain("Location");
    expect(secondDialog?.querySelector("img")?.getAttribute("src")).toBe(
      "http://verkehr.autobahn.de/o/autobahn/cam-a9-2.jpg",
    );
  });

  it("shows a monochrome unavailable fallback on image error or missing/unsafe imageUrl and resets error state when opening another webcam or updated URL", () => {
    const brokenCam = createWebcam({
      id: "cam-broken",
      title: "A3 Broken Cam",
      imageUrl: "https://verkehr.autobahn.de/o/autobahn/broken.jpg",
    });
    const brokenCamUpdatedUrl = createWebcam({
      id: "cam-broken",
      title: "A3 Broken Cam",
      imageUrl: "https://verkehr.autobahn.de/o/autobahn/recovered.jpg",
    });
    const workingCam = createWebcam({
      id: "cam-working",
      title: "A3 Working Cam",
      imageUrl: "https://verkehr.autobahn.de/o/autobahn/working.jpg",
    });
    const missingUrlCam = createWebcam({
      id: "cam-missing",
      title: "A3 Missing Image",
      imageUrl: "   ",
    });
    const unsafeJsUrlCam = createWebcam({
      id: "cam-unsafe-js",
      title: "A3 Unsafe JS URL",
      imageUrl: "javascript:alert(1)",
    });
    const unsafeDataUrlCam = createWebcam({
      id: "cam-unsafe-data",
      title: "A3 Unsafe Data URL",
      imageUrl: "data:image/svg+xml,<svg/>",
    });
    const unsafeCredUrlCam = createWebcam({
      id: "cam-unsafe-cred",
      title: "A3 Unsafe Credentials URL",
      imageUrl: "https://user:pass@verkehr.autobahn.de/o/autobahn/cam.jpg",
    });

    const probe = createMapWebcamProbe([
      brokenCam,
      brokenCamUpdatedUrl,
      workingCam,
      missingUrlCam,
      unsafeJsUrlCam,
      unsafeDataUrlCam,
      unsafeCredUrlCam,
    ]);
    const plan = createSampleTripResponse();

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    const openWebcam = (webcam: AutobahnItem) => {
      act(() => {
        probe.observed.mapSlot?.onOpenWebcam(webcam);
      });
    };

    const getDialog = () => harness.container.querySelector<HTMLElement>('[role="dialog"]');

    // 1. Valid imageUrl errors via onError -> transitions cleanly to monochrome fallback frame
    openWebcam(brokenCam);
    const brokenImg = getDialog()?.querySelector<HTMLImageElement>("img");
    expect(brokenImg).not.toBeNull();
    expect(getDialog()?.textContent).not.toContain(
      "Live snapshot is currently unavailable from Die Autobahn GmbH.",
    );

    act(() => {
      brokenImg?.dispatchEvent(new Event("error"));
    });

    expect(getDialog()?.querySelector("img")).toBeNull();
    const fallback = getDialog()?.querySelector<HTMLElement>("[data-webcam-fallback]");
    expect(fallback).not.toBeNull();
    expect(fallback?.className).toContain("bg-surface-soft");
    expect(fallback?.className).toContain("rounded-card-sm");
    expect(fallback?.textContent).toContain(
      "Live snapshot is currently unavailable from Die Autobahn GmbH.",
    );

    // 2. Switching directly to a working webcam while open resets image-error state
    openWebcam(workingCam);
    const workingImg = getDialog()?.querySelector<HTMLImageElement>("img");
    expect(workingImg).not.toBeNull();
    expect(workingImg?.getAttribute("src")).toBe(
      "https://verkehr.autobahn.de/o/autobahn/working.jpg",
    );
    expect(getDialog()?.querySelector("[data-webcam-fallback]")).toBeNull();

    // 3. Erroring again and updating imageUrl on the same webcam id resets error state
    openWebcam(brokenCam);
    act(() => {
      getDialog()?.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(getDialog()?.querySelector("img")).toBeNull();

    openWebcam(brokenCamUpdatedUrl);
    expect(getDialog()?.querySelector("img")?.getAttribute("src")).toBe(
      "https://verkehr.autobahn.de/o/autobahn/recovered.jpg",
    );

    // 3b. Erroring, closing, and reopening the exact same webcam resets error state too
    openWebcam(brokenCam);
    act(() => {
      getDialog()?.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(getDialog()?.querySelector("img")).toBeNull();
    act(() => {
      getDialog()?.querySelector<HTMLButtonElement>("button")?.click();
    });
    expect(getDialog()).toBeNull();

    openWebcam(brokenCam);
    expect(getDialog()?.querySelector("img")?.getAttribute("src")).toBe(
      "https://verkehr.autobahn.de/o/autobahn/broken.jpg",
    );

    // 4. Missing, javascript:, data:, and credentialed URLs immediately render fallback with no <img>
    for (const invalidCam of [missingUrlCam, unsafeJsUrlCam, unsafeDataUrlCam, unsafeCredUrlCam]) {
      openWebcam(invalidCam);
      expect(getDialog()?.querySelector("img")).toBeNull();
      expect(getDialog()?.textContent).toContain(
        "Live snapshot is currently unavailable from Die Autobahn GmbH.",
      );
    }
  });

  it("renders an accessible >= 44px pill external live-stream link only when streamUrl is a valid HTTP(S) URL", () => {
    const withHttpsStream = createWebcam({
      id: "cam-https",
      streamUrl: "https://verkehr.autobahn.de/o/autobahn/live-stream.m3u8",
    });
    const withHttpStream = createWebcam({
      id: "cam-http",
      streamUrl: "http://verkehr.autobahn.de/o/autobahn/live-stream",
    });
    const withoutStream = createWebcam({
      id: "cam-none",
      streamUrl: undefined,
    });
    const withBlankStream = createWebcam({
      id: "cam-blank",
      streamUrl: "   ",
    });
    const withUnsafeJsStream = createWebcam({
      id: "cam-js",
      streamUrl: "javascript:alert('xss')",
    });
    const withUnsafeDataStream = createWebcam({
      id: "cam-data",
      streamUrl: "data:text/html,<script>alert(1)</script>",
    });

    const probe = createMapWebcamProbe([withHttpsStream]);
    const plan = createSampleTripResponse();

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    const openWebcam = (webcam: AutobahnItem) => {
      act(() => {
        probe.observed.mapSlot?.onOpenWebcam(webcam);
      });
    };

    const getStreamLink = () =>
      harness.container.querySelector<HTMLAnchorElement>('[role="dialog"] a');

    // Valid HTTPS stream URL
    openWebcam(withHttpsStream);
    const httpsLink = getStreamLink();
    expect(httpsLink).not.toBeNull();
    expect(httpsLink?.textContent?.trim()).toBe("Open live stream");
    expect(httpsLink?.getAttribute("href")).toBe(
      "https://verkehr.autobahn.de/o/autobahn/live-stream.m3u8",
    );
    expect(httpsLink?.getAttribute("target")).toBe("_blank");
    expect(httpsLink?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(httpsLink?.className).toContain("min-h-[44px]");
    expect(httpsLink?.className).toContain("rounded-pill");

    // Valid HTTP stream URL
    openWebcam(withHttpStream);
    const httpLink = getStreamLink();
    expect(httpLink?.getAttribute("href")).toBe(
      "http://verkehr.autobahn.de/o/autobahn/live-stream",
    );

    // Absent, empty, or unsafe stream URLs omit the link completely
    for (const invalidStreamCam of [
      withoutStream,
      withBlankStream,
      withUnsafeJsStream,
      withUnsafeDataStream,
    ]) {
      openWebcam(invalidStreamCam);
      expect(getStreamLink()).toBeNull();
    }
  });

  it("manages keyboard focus (move on open, Tab/Shift+Tab trap, restore on close) and supports Escape, backdrop, and close-button dismissal while keeping card clicks open", () => {
    const camWithStream = createWebcam({
      id: "cam-focus-1",
      title: "A3 Focus Cam",
      streamUrl: "https://verkehr.autobahn.de/o/autobahn/focus-stream.m3u8",
    });
    const camSingleControl = createWebcam({
      id: "cam-focus-2",
      title: "A3 Single Control Cam",
      streamUrl: undefined,
    });
    const probe = createMapWebcamProbe([camWithStream, camSingleControl]);
    const plan = createSampleTripResponse();

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    const trigger1 = harness.container.querySelector<HTMLButtonElement>(
      '[data-testid="open-webcam-cam-focus-1"]',
    );
    const trigger2 = harness.container.querySelector<HTMLButtonElement>(
      '[data-testid="open-webcam-cam-focus-2"]',
    );
    expect(trigger1).not.toBeNull();
    expect(trigger2).not.toBeNull();

    // 1. Focus trigger1 and open modal -> focus moves into modal immediately (close button)
    act(() => {
      trigger1?.focus();
      trigger1?.click();
    });

    const dialog = harness.container.querySelector<HTMLElement>('[role="dialog"]');
    const backdrop = harness.container.querySelector<HTMLElement>("[data-webcam-backdrop]");
    const closeButton = dialog?.querySelector<HTMLButtonElement>("button");
    const streamLink = dialog?.querySelector<HTMLAnchorElement>("a");
    expect(dialog).not.toBeNull();
    expect(backdrop).not.toBeNull();
    expect(closeButton).not.toBeNull();
    expect(streamLink).not.toBeNull();
    expect(document.activeElement).toBe(closeButton);

    // 2. Clicking inside the modal card or dragging from inside onto the backdrop keeps the modal open
    act(() => {
      dialog?.querySelector("h2")?.click();
      dialog?.click();
      dialog?.querySelector("h2")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      backdrop?.click();
    });
    expect(harness.container.querySelector('[role="dialog"]')).not.toBeNull();

    // 3. Tab and Shift+Tab cycle strictly within [closeButton, streamLink]
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(streamLink);

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(closeButton);

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(document.activeElement).toBe(streamLink);

    // Modifier+Tab (e.g. Ctrl+Tab) is NOT intercepted
    const ctrlTabEvent = new KeyboardEvent("keydown", {
      key: "Tab",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      document.dispatchEvent(ctrlTabEvent);
    });
    expect(ctrlTabEvent.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(streamLink);

    // 4. Escape dismisses the modal and restores focus to trigger1
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger1);

    // 5. Open single-control modal (no stream link): Tab and Shift+Tab keep focus on closeButton
    act(() => {
      trigger2?.focus();
      trigger2?.click();
    });

    const singleCloseButton =
      harness.container.querySelector<HTMLButtonElement>('[role="dialog"] button');
    expect(document.activeElement).toBe(singleCloseButton);

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(singleCloseButton);

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(document.activeElement).toBe(singleCloseButton);

    // 6. Direct backdrop click dismisses modal and restores focus to trigger2
    const secondBackdrop = harness.container.querySelector<HTMLElement>("[data-webcam-backdrop]");
    act(() => {
      secondBackdrop?.click();
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger2);

    // 7. Close button click also restores focus to trigger1
    act(() => {
      trigger1?.focus();
      trigger1?.click();
    });
    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[role="dialog"] button')?.click();
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger1);
  });

  it("locks body overflow while open, restores it on close/unmount, and auto-dismisses when requestState leaves ready or changes to a new plan", async () => {
    const cam = createWebcam({ id: "cam-lock-1" });
    const planA = createSampleTripResponse();
    const planB = createSampleTripResponse({
      route: { ...planA.route, distanceKm: 320, autobahnIds: ["A3"] },
    });

    let pendingRequest = createDeferred<TripPlanResponse>();
    const probe = createMapWebcamProbe([cam]);

    const renderTripPanel = (controller: AppShellController) => (
      <div>
        <button
          type="button"
          data-testid="start-plan-request"
          onClick={() => {
            pendingRequest = createDeferred<TripPlanResponse>();
            void controller.runPlanRequest("trip", () => pendingRequest.promise);
          }}
        >
          Start request
        </button>
        <button
          type="button"
          data-testid="load-plan-b-now"
          onClick={() => {
            void controller.runPlanRequest("trip", () => Promise.resolve(planB));
          }}
        >
          Load plan B
        </button>
      </div>
    );

    document.body.style.overflow = "auto";

    harness.render(
      <AppShell
        initialRequestState={{ status: "ready", plan: planA }}
        renderTripPanel={renderTripPanel}
        renderMap={probe.renderMap}
      />,
    );

    expect(document.body.style.overflow).toBe("auto");

    // 1. Open modal -> body overflow locked to "hidden"
    act(() => {
      probe.observed.mapSlot?.onOpenWebcam(cam);
    });
    expect(harness.container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");

    // 2. Close modal -> body overflow restored to previous value ("auto")
    act(() => {
      harness.container.querySelector<HTMLButtonElement>('[role="dialog"] button')?.click();
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("auto");

    // 3. Open modal, then leave "ready" into loading -> auto-dismissed & overflow restored
    act(() => {
      probe.observed.mapSlot?.onOpenWebcam(cam);
    });
    expect(document.body.style.overflow).toBe("hidden");

    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="start-plan-request"]')
        ?.click();
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("auto");

    // Resolve to planA, re-open modal, then transition directly to planB -> auto-dismissed
    await act(async () => {
      pendingRequest.resolve(planA);
      await pendingRequest.promise;
    });
    act(() => {
      probe.observed.mapSlot?.onOpenWebcam(cam);
    });
    expect(harness.container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");

    await act(async () => {
      harness.container
        .querySelector<HTMLButtonElement>('[data-testid="load-plan-b-now"]')
        ?.click();
      await Promise.resolve();
    });
    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("auto");

    // 4. Open modal on planB, then unmount AppShell while open -> overflow still restored cleanly
    act(() => {
      probe.observed.mapSlot?.onOpenWebcam(cam);
    });
    expect(document.body.style.overflow).toBe("hidden");

    harness.unmount();
    expect(document.body.style.overflow).toBe("auto");
  });

  it("updates all dialog labels, snapshot alt, stream link copy, and unavailable-snapshot fallback copy immediately on EN ↔ DE switch while open", () => {
    const cam = createWebcam({
      id: "cam-i18n-1",
      roadId: "A3",
      title: "A3 Frankfurt Kreuz",
      subtitle: "Richtung Köln",
      imageUrl: "https://verkehr.autobahn.de/o/autobahn/frankfurt.jpg",
      streamUrl: "https://verkehr.autobahn.de/o/autobahn/frankfurt.m3u8",
    });
    const probe = createMapWebcamProbe([cam]);
    const plan = createSampleTripResponse();

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    act(() => {
      probe.observed.mapSlot?.onOpenWebcam(cam);
    });

    const getDialog = () => harness.container.querySelector<HTMLElement>('[role="dialog"]');

    // English copy while open
    expect(getDialog()?.textContent).toContain("Autobahn A3");
    expect(getDialog()?.textContent).toContain("Location: Richtung Köln");
    expect(getDialog()?.querySelector("button")?.textContent?.trim()).toBe("Close preview");
    expect(getDialog()?.querySelector("img")?.getAttribute("alt")).toBe(
      "Live webcam snapshot: A3 Frankfurt Kreuz",
    );
    expect(getDialog()?.querySelector("a")?.textContent?.trim()).toBe("Open live stream");

    // Switch EN -> DE while modal remains open
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Switch language to German"]')
        ?.click();
    });

    expect(getDialog()).not.toBeNull();
    expect(getDialog()?.textContent).toContain("Autobahn A3");
    expect(getDialog()?.textContent).toContain("Standort: Richtung Köln");
    expect(getDialog()?.querySelector("button")?.textContent?.trim()).toBe("Vorschau schließen");
    expect(getDialog()?.querySelector("img")?.getAttribute("alt")).toBe(
      "Live-Webcam-Aufnahme: A3 Frankfurt Kreuz",
    );
    expect(getDialog()?.querySelector("a")?.textContent?.trim()).toBe("Livestream öffnen");

    // Trigger image error in DE -> fallback copy renders in German
    act(() => {
      getDialog()?.querySelector("img")?.dispatchEvent(new Event("error"));
    });
    expect(getDialog()?.textContent).toContain(
      "Das Livebild von Die Autobahn GmbH ist derzeit nicht verfügbar.",
    );

    // Switch DE -> EN while fallback is visible -> fallback copy updates to English immediately
    act(() => {
      harness.container
        .querySelector<HTMLButtonElement>('button[aria-label="Sprache auf Englisch umstellen"]')
        ?.click();
    });
    expect(getDialog()).not.toBeNull();
    expect(getDialog()?.querySelector("button")?.textContent?.trim()).toBe("Close preview");
    expect(getDialog()?.textContent).toContain("Location: Richtung Köln");
    expect(getDialog()?.textContent).toContain(
      "Live snapshot is currently unavailable from Die Autobahn GmbH.",
    );
    expect(getDialog()?.querySelector("a")?.textContent?.trim()).toBe("Open live stream");
  });

  it("handles closing cleanly when the triggering element was detached from the DOM before dismissal", () => {
    const cam = createWebcam({ id: "cam-detached" });
    const probe = createMapWebcamProbe([cam]);
    const plan = createSampleTripResponse();

    harness.render(
      <AppShell initialRequestState={{ status: "ready", plan }} renderMap={probe.renderMap} />,
    );

    const trigger = harness.container.querySelector<HTMLButtonElement>(
      '[data-testid="open-webcam-cam-detached"]',
    );
    act(() => {
      trigger?.focus();
      trigger?.click();
    });

    expect(harness.container.querySelector('[role="dialog"]')).not.toBeNull();

    // Detach the trigger from the DOM while modal is open
    trigger?.remove();

    expect(() => {
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
      });
    }).not.toThrow();

    expect(harness.container.querySelector('[role="dialog"]')).toBeNull();
  });
});
