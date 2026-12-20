import { chromium, expect, type FullConfig } from "@playwright/test";
import { installOfflineE2EHarness } from "./fixtures";

/**
 * Warm Next.js dev server on-demand client compilation once per test run so the
 * `<1.5s` shell readiness assertion measures a cold-browser-cache navigation
 * against a warm dev server without per-worker warmup overhead.
 * Skipped in CI where `webServer` serves the prebuilt production bundle (`npm run start`).
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  if (process.env.CI) {
    return;
  }

  const baseURL = config.projects[0]?.use?.baseURL ?? "http://127.0.0.1:3000";
  const launchArgs = config.projects[0]?.use?.launchOptions?.args;

  const browser = await chromium.launch({ args: launchArgs });
  try {
    const context = await browser.newContext({ baseURL });
    try {
      const page = await context.newPage();
      const { health } = await installOfflineE2EHarness(page, baseURL);
      await page.goto("/", { waitUntil: "load" });
      await expect(
        page.getByRole("tabpanel", { name: "Trip Planner" }).getByLabel("Departure"),
      ).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      health.assertClean();
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
