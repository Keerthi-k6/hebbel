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
  // The smoke suite (P1-48) lives in e2e/smoke, the full-round suite (P1-16)
  // in e2e/full; later suites add their own folder (P1-60).
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  // Failure artifacts live in the ignored cache, not in a fresh test-results folder
  // that Biome and git would have to ignore separately.
  outputDir: "./.cache/playwright-results",
  // A batch animation plus the dev server's first compile both take a while.
  // The expect budget also covers a lab page load late in a long run, when the
  // dev server is busy and the module graph is cold again (P1-16).
  timeout: 90_000,
  expect: { timeout: 30_000 },
  // Local only until Q1 of the test plan; never a CI gate (P1-48).
  fullyParallel: false,
  use: {
    // Not the site's 4321 and not another suite's port: parallel task worktrees
    // ran their e2e suites at the same time and reused each other's dev server,
    // so each suite owns a port (P1-16 moved the web app to 4325).
    baseURL: "http://127.0.0.1:4325",
    // Diagnosis (P1-16): the intermittent lab-load failure leaves its network
    // and console in the trace.
    trace: "retain-on-failure",
  },
  webServer: [
    {
      // The script starts Astro's background dev server on 4325 (4321 may hold
      // another checkout's server) and waits until the lab answers. Keep the port
      // in sync with e2e/smoke/dev-server.mjs.
      command: "node e2e/smoke/dev-server.mjs",
      url: "http://127.0.0.1:4325/dev/lab",
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      // The full-round suite plays against the real API with the fixture judge
      // (P1-16); the Astro dev proxy forwards /api/v1 to 8787. Keep the port in
      // sync with e2e/full/api-server.mjs and web/astro.config.mjs.
      command: "node e2e/full/api-server.mjs",
      url: "http://127.0.0.1:8787/api/v1/health",
      reuseExistingServer: true,
      timeout: 240_000,
    },
    {
      // The real-game suite (P1-60) plays the actual game: the same Worker with
      // the dev stub judge behind the Astro dev proxy, but on this suite's own
      // port, so parallel task worktrees never reuse each other's daemon (the
      // smoke suite is on 4325). Keep the port in sync with
      // e2e/play/dev-server.mjs.
      command: "node e2e/play/dev-server.mjs",
      url: "http://127.0.0.1:4327/",
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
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
    {
      // The real-game checks (P1-60) run only here; the specs skip the other
      // projects, which stay as they are. The Worker with the dev stub comes
      // from the shared 8787 entry above, the Astro dev proxy's fixed target.
      name: "play",
      // The smoke and full suites keep their own projects; this one is not a
      // third run of them.
      testIgnore: ["e2e/smoke/**", "e2e/full/**"],
      use: {
        ...devices["Desktop Chrome"],
        baseURL: "http://127.0.0.1:4327",
      },
    },
  ],
});
