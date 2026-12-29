import { defineConfig } from "@playwright/test";

const CHROMIUM_WEBGL_LAUNCH_ARGS = [
  "--enable-webgl",
  "--ignore-gpu-blocklist",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

const parsedPort = Number(process.env.PLAYWRIGHT_PORT);
const E2E_PORT =
  Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3100;
const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
const EXISTING_NODE_OPTIONS = process.env.NODE_OPTIONS ? ` ${process.env.NODE_OPTIONS}` : "";
const START_SERVER_COMMAND = `NODE_OPTIONS="--import ./tests/e2e/upstream-mock-preload.mjs${EXISTING_NODE_OPTIONS}" pnpm run start --hostname 127.0.0.1 --port ${E2E_PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: E2E_BASE_URL,
    trace: "on-first-retry",
    launchOptions: {
      args: CHROMIUM_WEBGL_LAUNCH_ARGS,
    },
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        browserName: "chromium",
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-chromium",
      testIgnore: ["**/seo-smoke.spec.ts"],
      use: {
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: process.env.CI ? START_SERVER_COMMAND : `pnpm run build && ${START_SERVER_COMMAND}`,
    url: E2E_BASE_URL,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
