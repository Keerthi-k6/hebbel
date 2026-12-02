// Starts the Astro dev server for the smoke run (P1-48). Astro 7 runs the dev
// server as a background daemon and returns immediately, so this script starts
// it, waits until the lab page answers, and only then exits for Playwright's
// url check. The daemon keeps running after the suite; the next run reuses it
// (`npm run dev -w @hebbel/web -- stop` ends it by hand).
// The port is 4325, not the site's 4321: a dev server of another checkout may
// already hold 4321, and the run must test this checkout's code. It is also not
// 4323 any more (P1-16): parallel task worktrees ran their e2e suites at the
// same time and reused each other's daemon on 4323, so each suite now owns a
// port of its own. Keep it in sync with playwright.config.ts.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const url = "http://127.0.0.1:4325/dev/lab";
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
    "4325",
    "--host",
    "127.0.0.1",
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
