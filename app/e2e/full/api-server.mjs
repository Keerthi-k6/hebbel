// Starts the API Worker for the full-round run (P1-16), following the smoke
// run's dev-server.mjs pattern. The script starts `npm run dev -w @hebbel/api`
// (content build, local D1 migrate, wrangler dev on 8787), waits until the
// health endpoint answers, and only then exits for Playwright's url check.
// The dev script sets JUDGE_MODE=dev-stub and ALLOW_FIXTURE_DAY=1, so the
// fixture day serves and the fixture judge scores (no key needed).
// The port is the Astro dev proxy's fixed target (web/astro.config.mjs):
// 8787. A server of another checkout may already hold the port; the health
// check then reuses it, same as the smoke run reuses 4323.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const url = "http://127.0.0.1:8787/api/v1/health";
const timeoutMs = 240_000;

async function ready() {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

if (await ready()) {
  console.log(`api already up at ${url}`);
  process.exit(0);
}

const child = spawn("npm", ["run", "dev", "-w", "@hebbel/api"], {
  cwd: fileURLToPath(new URL("../../", import.meta.url)),
  stdio: "inherit",
  detached: true,
});
child.unref();

const started = Date.now();
while (Date.now() - started < timeoutMs) {
  if (child.exitCode !== null && child.exitCode !== 0) break;
  if (await ready()) {
    console.log(`api up at ${url}`);
    process.exit(0);
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.error(`the api did not come up at ${url}`);
process.exit(1);
