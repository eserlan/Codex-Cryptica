import { defineConfig, devices } from "@playwright/test";

const port = process.env.SHOT_PORT ?? "4174";
const baseURL = `http://127.0.0.1:${port}`;

/**
 * Screenshot matrix for the #5424 navigation baseline (#5429).
 *
 * Deliberately separate from `playwright.config.ts`: it is not part of
 * `test:e2e`, the daily e2e run or `test:changed`. Run it with
 * `bun run test:screenshots`; see tests/screenshots/README.md.
 */
export default defineConfig({
  testDir: "./tests/screenshots",
  testMatch: [
    "capture.spec.ts",
    "reachability.spec.ts",
    "walkthrough.spec.ts",
    "quality.spec.ts",
    "graph-scale.spec.ts",
  ],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: "list",
  outputDir: `${process.env.SHOT_OUT ?? "./screenshots-out"}/.playwright`,
  use: {
    baseURL,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    colorScheme: "dark",
    locale: "en-GB",
    timezoneId: "UTC",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.SHOT_EXTERNAL_SERVER
    ? undefined
    : {
        command: `bun run build && bun run preview --host 127.0.0.1 --port ${port}`,
        url: baseURL,
        // Never reuse a server that happens to be on the port: a baseline must
        // come from the build this run made. To use one you started yourself,
        // set SHOT_EXTERNAL_SERVER=1.
        reuseExistingServer: false,
        // The production build alone has taken over ten minutes on a slow machine.
        timeout: 1_200_000,
      },
});
