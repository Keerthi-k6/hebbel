// Starts the Astro dev server for the real-game run (P1-60), following the
// smoke run's dev-server.mjs pattern. Astro 7 runs the dev server as a
// background daemon and returns immediately, so this script starts it, waits
// until the home page answers, and only then exits for Playwright's url check.
// The daemon keeps running after the suite; the next run reuses it
// (`npm run dev -w @hebbel/web -- stop` ends it by hand).
// The port is 4327, this suite's own: parallel task worktrees ran their e2e
// suites at the same time and reused each other's daemon, so each suite owns a
// port (the smoke suite is on 4325, the site itself on 4321). The Worker with
// the dev stub comes from the shared webServer entry on 8787, the Astro dev
// proxy's fixed target (web/astro.config.mjs). Keep the port in sync with
// playwright.config.ts.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const url = "http://127.0.0.1:4327/";
const timeoutMs = 180_000;

async function ready() {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

if (await ready()) {
  console.log(`dev server already up at ${url}`);
  process.exit(0);
}

const child = spawn(
  "npm",
  [
    "run",
    "dev",
    "-w",
    "@hebbel/web",
    "--",
    "--port",
    "4327",
    "--host",
    "127.0.0.1",
    // Astro 7 runs one daemon per worktree; the smoke suite's server (4325) is
    // up first in the same worktree and holds the lock, so this suite's own
    // port needs the lock bypassed (P2-30).
    "--ignore-lock",
  ],
  {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    stdio: "inherit",
    detached: true,
  },
);
child.unref();

const started = Date.now();
while (Date.now() - started < timeoutMs) {
  if (child.exitCode !== null && child.exitCode !== 0) break;
  if (await ready()) {
    console.log(`dev server up at ${url}`);
    process.exit(0);
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.error(`the dev server did not come up at ${url}`);
process.exit(1);
