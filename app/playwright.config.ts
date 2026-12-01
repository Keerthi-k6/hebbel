import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// Browsers live inside the repository (ADR-011), at app/.cache/ms-playwright. An absolute
// value, such as the dev container's ~/.cache/ms-playwright volume, stands. A relative one
// (the shell profile sets "app/.cache/ms-playwright") is repo-root-relative, but Playwright
// resolves it against its own working directory, so it is re-anchored here at the root.
{
  const configured = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const repoRoot = path.dirname(fileURLToPath(new URL(".", import.meta.url)));
  process.env.PLAYWRIGHT_BROWSERS_PATH =
    configured && path.isAbsolute(configured)
      ? configured
      : path.resolve(repoRoot, configured ?? "app/.cache/ms-playwright");
}

export default defineConfig({
  testDir: "./e2e/smoke",
  testMatch: "**/*.spec.ts",
  // Failure artifacts live in the ignored cache, not in a fresh test-results folder
  // that Biome and git would have to ignore separately.
  outputDir: "./.cache/playwright-results",
  // A batch animation plus the dev server's first compile both take a while.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Local only until Q1 of the test plan; never a CI gate (P1-48).
  fullyParallel: false,
  use: {
    baseURL: "http://127.0.0.1:4323",
  },
  webServer: {
    // The script starts Astro's background dev server on 4323 (4321 may hold
    // another checkout's server) and waits until the lab answers. Keep the port
    // in sync with e2e/smoke/dev-server.mjs.
    command: "node e2e/smoke/dev-server.mjs",
    url: "http://127.0.0.1:4323/dev/lab",
    reuseExistingServer: true,
    timeout: 180_000,
  },
  projects: [
    {
      name: "mobile",
      // The iPhone profile's sizes, touch and user agent, but on Chromium as the task asks.
      use: { ...devices["iPhone 13"], browserName: "chromium" },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
