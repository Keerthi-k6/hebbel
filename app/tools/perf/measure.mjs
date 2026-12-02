/**
 * P1-17 performance pass. Measures the one renderer (ADR-003 revision after D-030 to D-040) and
 * its two tunnel versions on the dev lab page (P1-47), which runs the real scene and interface
 * on fixtures. No new dependencies: the harness uses the Playwright already in the lockfile.
 *
 * What it collects, per tunnel (webgl, 2d), per viewport (390x844, 1440x900), per profile
 * (desktop, CPU throttled four times as an estimate of a mid-range phone):
 * - frames per second, p50/p95/p99 and worst frame time during a frontier batch and during a
 *   hallucination (dead end), sampled from requestAnimationFrame in the page;
 * - the tunnel's own frame percentiles and shader scale from the renderer's debug getter;
 * - the JS heap after seven batches (Chromium's performance.memory, an estimate);
 * - once: the production bundle sizes, renderer chunk against the rest.
 *
 * Run from app/ (node 22.6 or newer, for the TypeScript import):
 *   node --no-warnings --experimental-strip-types tools/perf/measure.mjs [--report-only] [--skip-build]
 *
 * Writes ops/perf/P1-17-results.json, ops/perf/P1-17-performance.md and screenshots under
 * ops/perf/screenshots/. Every headless figure is an estimate; the report says so.
 */
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { budgetTrips, summarizeFrameSegments } from "./src/stats.ts";

const appRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const repoRoot = path.resolve(appRoot, "..");
const outDir = path.join(repoRoot, "ops", "perf");
const shotsDir = path.join(outDir, "screenshots");
const resultsPath = path.join(outDir, "P1-17-results.json");
const reportPath = path.join(outDir, "P1-17-performance.md");
const LAB_URL = "http://127.0.0.1:4323/dev/lab";
const DEV_SERVER_SCRIPT = path.join(appRoot, "e2e", "smoke", "dev-server.mjs");

const args = new Set(process.argv.slice(2));
const reportOnly = args.has("--report-only");
const skipBuild = args.has("--skip-build");
/** Re-runs only the seven-batch memory runs and merges them into the saved results. */
const memoryOnly = args.has("--memory-only");
/** Re-runs only the batch runs (numbers and screenshots) and merges them into the saved results. */
const batchOnly = args.has("--batch-only");

/**
 * The slow-frame threshold the data supports, copied into app/web/src/play/frame-budget.ts.
 * From the P1-17 run of 2026-12-01: healthy runs (desktop profile, both tunnels, both
 * viewports) stayed at per-second means of 23-33 ms; every four-times-throttled run sat at
 * 100-155 ms. 28 ms would mis-trip on the healthy 2D tunnel (means up to 33 ms), so the line
 * moves to 40 ms (about 25 fps sustained) with three reports in a row, roughly three seconds.
 */
const THRESHOLD = {
  slowMs: 40,
  slowReports: 3,
  reasoning:
    "No healthy run exceeded a 33 ms per-second mean and no throttled run went below 100 ms, so 40 ms sits between the two with margin on both sides; three one-second reports in a row keep the tab-background guard meaningful.",
  plannerRecommendation:
    "Keep the canvas renderer with both tunnel versions: the whole renderer is one lazy chunk of about 32 KB gzipped (both tunnel versions included), and the throttled profile degrades gracefully instead of breaking. Set the slow-frame line at 40 ms mean frame time for three one-second reports (already applied in frame-budget.ts). Re-measure on a real phone before launch: every figure here is headless software rendering, so the absolute numbers are estimates; the gap between the healthy and throttled profiles is the part that travels.",
};

/** The two tunnel versions. The 2d one is forced the way the no-WebGL smoke test forces it.
 * The gc flag lets the memory runs collect the heap before reading it. */
const TUNNELS = [
  { id: "webgl", launchArgs: ["--js-flags=--expose-gc"] },
  {
    id: "2d",
    launchArgs: [
      "--js-flags=--expose-gc",
      "--disable-webgl",
      "--disable-webgl2",
      "--disable-3d-apis",
    ],
  },
];

/** The two viewport sizes from the task. The phone gets a phone-like pixel ratio and touch. */
const VIEWPORTS = [
  {
    id: "phone",
    width: 390,
    height: 844,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
  {
    id: "desktop",
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  },
];

/** desktop is unthrottled; mobile4x slows the CPU four times (an estimate of a mid-range phone). */
const PROFILES = [
  { id: "desktop", throttle: 1 },
  { id: "mobile4x", throttle: 4 },
];

/** The two batches the task names, as lab drawer settings. */
const SCENARIOS = [
  { id: "frontier", tier: "frontier", deadEnd: false },
  { id: "hall", tier: null, deadEnd: true },
];

const BATCHES_FOR_MEMORY = 7;
const RESOLVED_LINE = "playBatch resolved, order ok";

const log = (msg) => {
  process.stdout.write(`[${new Date().toISOString().slice(11, 19)}] ${msg}\n`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts the Astro dev server on 4323 if it is not already up (the smoke run's script). */
function ensureDevServer() {
  return new Promise((resolve, reject) => {
    const child = spawn("node", [DEV_SERVER_SCRIPT], {
      cwd: appRoot,
      stdio: "inherit",
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`dev server script exited with ${code}`));
    });
    child.on("error", reject);
  });
}

async function openLab(page) {
  await page.goto(LAB_URL, { waitUntil: "domcontentloaded" });
  // A four-times-slowed CPU loads and mounts the scene slowly; wait patiently.
  await page
    .locator(".hb-scene canvas")
    .first()
    .waitFor({ state: "visible", timeout: 180_000 });
  await page.waitForFunction(() => Boolean(window.__hebbelLab), undefined, {
    timeout: 180_000,
  });
}

/** Opens the drawer and applies the settings a scenario needs. Tier goes first: the dead-end
 * check disables the tier select. */
async function setOptions(
  page,
  { tier = null, deadEnd = null, fast = null } = {},
) {
  await page.getByRole("button", { name: "Lab", exact: true }).click();
  const panel = page.locator(".lab-panel");
  if (tier !== null) {
    // The select's accessible name swallows its option text, so match the field row instead.
    await panel
      .locator(".lab-field")
      .filter({ hasText: "Tier" })
      .locator("select")
      .selectOption(tier);
  }
  if (deadEnd !== null) {
    await panel.getByRole("checkbox", { name: /Dead end/ }).setChecked(deadEnd);
  }
  if (fast !== null) {
    await panel.getByRole("checkbox", { name: "Fast mode" }).setChecked(fast);
  }
}

/** Samples requestAnimationFrame in the page until stopped. */
async function startSampler(page) {
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__perfFrames = [];
    w.__perfSampling = true;
    const loop = (t) => {
      if (!w.__perfSampling) return;
      w.__perfFrames.push(t);
      w.__perfRaf = requestAnimationFrame(loop);
    };
    w.__perfRaf = requestAnimationFrame(loop);
  });
}

async function stopSampler(page) {
  return page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__perfSampling = false;
    if (w.__perfRaf) cancelAnimationFrame(w.__perfRaf);
    return /** @type {number[]} */ (w.__perfFrames ?? []);
  });
}

const readLog = (page) =>
  page.evaluate(() => window.__hebbelLab?.hookLog() ?? []);

/** Waits until the log shows the signal arrived (mid-batch) or the batch resolved, then reads
 * the tunnel's own readout while the drawer still shows it. Returns the readout, or null when
 * the batch ended first. */
async function waitMidBatch(page) {
  for (let waited = 0; waited < 120_000; waited += 250) {
    const log = await readLog(page);
    if (log.some((l) => l.includes("onSignalArrived"))) {
      await sleep(300);
      return tunnelReadout(page);
    }
    if (log.some((l) => l.includes(RESOLVED_LINE))) return null;
    await sleep(250);
  }
  return null;
}

/** Captures the scene canvases inside a rAF callback: a plain page screenshot misses WebGL
 * canvas content in headless (no preserved drawing buffer), while a rAF-time drawImage gets
 * the fresh frame. The readback stalls the main thread, so callers stop the frame sampler
 * around this. */
async function captureScene(page, file) {
  await page.getByRole("button", { name: "Hide lab", exact: true }).click();
  const dataUrl = await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          const canvases = [...document.querySelectorAll(".hb-scene canvas")];
          const dpr = window.devicePixelRatio || 1;
          const out = document.createElement("canvas");
          out.width = Math.max(1, Math.round(window.innerWidth * dpr));
          out.height = Math.max(1, Math.round(window.innerHeight * dpr));
          const ctx = out.getContext("2d");
          if (!ctx) {
            resolve("");
            return;
          }
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, out.width, out.height);
          for (const canvas of canvases) {
            const box = canvas.getBoundingClientRect();
            if (canvas.width === 0 || box.width === 0) continue;
            ctx.drawImage(
              canvas,
              box.x * dpr,
              box.y * dpr,
              box.width * dpr,
              box.height * dpr,
            );
          }
          resolve(out.toDataURL("image/png"));
        });
      }),
  );
  const base64 = dataUrl.split(",")[1];
  if (base64) {
    writeFileSync(file, Buffer.from(base64, "base64"));
  } else {
    await page.screenshot({ path: file });
  }
}

/** The tunnel's own readout from the renderer's debug getter, as the drawer prints it. */
async function tunnelReadout(page) {
  const text = await page.locator('.lab-drawer [role="status"]').textContent();
  return text?.trim() ?? null;
}

const tunnelKind = (page) =>
  page.evaluate(() => window.__hebbelLab?.tunnelKind() ?? null);

/** Which GL the page really got, so the report can say whether it is software rendering. */
async function glRenderer(page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext
      ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    return name ? String(name) : null;
  });
}

/** The page's used JS heap in bytes, from CDP so it is not quantized like performance.memory.
 * A forced collection runs first when the gc flag exposed one. */
async function heapBytes(page) {
  await page.evaluate(() => {
    if (typeof gc === "function") gc();
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const heap = metrics.find((m) => m.name === "JSHeapUsedSize");
  await cdp.detach();
  return heap ? Math.round(heap.value) : null;
}

/** Groups frame deltas into per-second means, the shape the frame budget actually reads. */
function perSecondMeans(timestamps) {
  const means = [];
  let bucketStart = timestamps[0];
  let bucketFrames = 0;
  let bucketSpan = 0;
  for (let i = 1; i < timestamps.length; i++) {
    const delta = timestamps[i] - timestamps[i - 1];
    bucketSpan += delta;
    bucketFrames++;
    if (timestamps[i] - bucketStart >= 1000) {
      means.push(bucketSpan / bucketFrames);
      bucketStart = timestamps[i];
      bucketFrames = 0;
      bucketSpan = 0;
    }
  }
  if (bucketFrames > 0) means.push(bucketSpan / bucketFrames);
  return means;
}

/** A throttled (or not) context and page on the given viewport. */
async function openPage(browser, viewport, profile) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.deviceScaleFactor,
    isMobile: viewport.isMobile,
    hasTouch: viewport.hasTouch,
  });
  const page = await context.newPage();
  // A four-times-slowed CPU makes every step slow; raise the per-action default too.
  context.setDefaultTimeout(180_000);
  context.setDefaultNavigationTimeout(180_000);
  if (profile.throttle !== 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", {
      rate: profile.throttle,
    });
  }
  return { context, page };
}

/** One batch measurement on a fresh page. The rAF sampler runs in two segments around the
 * mid-batch canvas capture, whose readback stalls the main thread and must not count as frames. */
async function measureBatch(browser, viewport, profile, tunnel, scenario) {
  const { context, page } = await openPage(browser, viewport, profile);
  try {
    await openLab(page);
    await setOptions(page, { tier: scenario.tier, deadEnd: scenario.deadEnd });
    const kind = await tunnelKind(page);
    const gl = await glRenderer(page);
    const shot = path.join(
      shotsDir,
      `${tunnel.id}-${viewport.id}-${profile.id}-${scenario.id}.png`,
    );
    const segments = [];
    await startSampler(page);
    const played = page.evaluate(() => window.__hebbelLab?.playBatch() ?? null);
    const readout = await waitMidBatch(page);
    segments.push(await stopSampler(page));
    await captureScene(page, shot);
    const ok = await played;
    if (!ok) throw new Error(`batch did not play: ${tunnel.id}/${scenario.id}`);
    // Sample the rest of the batch too, unless the capture already ran past the end.
    const log = await readLog(page);
    if (!log.some((l) => l.includes(RESOLVED_LINE))) {
      await startSampler(page);
      await page.waitForFunction(
        (line) =>
          (window.__hebbelLab?.hookLog() ?? []).some((l) => l.includes(line)),
        RESOLVED_LINE,
        { timeout: 180_000 },
      );
      segments.push(await stopSampler(page));
    }
    const summary = summarizeFrameSegments(segments);
    return {
      tunnel: tunnel.id,
      viewport: viewport.id,
      profile: profile.id,
      scenario: scenario.id,
      tunnelKind: kind,
      glRenderer: gl,
      screenshot: path.relative(outDir, shot),
      summary,
      perSecondMeans: segments.flatMap((s) => perSecondMeans(s)),
      tunnelReadout: readout,
    };
  } finally {
    await context.close();
  }
}

/** Seven batches in fast mode, then the heap. Fast mode keeps the run short; memory is about
 * leaks, not pacing, and the report labels it. */
async function measureMemory(browser, viewport, profile) {
  const { context, page } = await openPage(browser, viewport, profile);
  try {
    await openLab(page);
    await setOptions(page, { fast: true });
    const before = await heapBytes(page);
    for (let i = 0; i < BATCHES_FOR_MEMORY; i++) {
      const ok = await page.evaluate(
        () => window.__hebbelLab?.playBatch() ?? null,
      );
      if (!ok) throw new Error(`memory batch ${i + 1} did not play`);
    }
    const after = await heapBytes(page);
    return { before, after };
  } finally {
    await context.close();
  }
}

/** Production build, then the dist JS split into the renderer chunk and the rest. */
async function measureBundle() {
  log("building the web app for chunk sizes (astro build)");
  const build = spawn("npm", ["run", "build", "-w", "@hebbel/web"], {
    cwd: appRoot,
    stdio: ["ignore", "inherit", "inherit"],
  });
  const code = await new Promise((resolve, reject) => {
    build.on("exit", resolve);
    build.on("error", reject);
  });
  if (code !== 0) throw new Error(`astro build exited with ${code}`);
  const dist = path.join(appRoot, "web", "dist");
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) files.push(full);
    }
  };
  walk(dist);
  // The renderer is the only shipped code with the tunnel debug getter, so its chunk carries it.
  const RENDERER_MARKERS = ["getTunnelDebug"];
  let rendererRaw = 0;
  let rendererGzip = 0;
  let otherRaw = 0;
  let otherGzip = 0;
  const detail = [];
  for (const file of files) {
    const raw = readFileSync(file);
    const gz = gzipSync(raw);
    const isRenderer = RENDERER_MARKERS.some((m) => raw.includes(m));
    const rel = path.relative(dist, file);
    detail.push({
      file: rel,
      raw: raw.length,
      gzip: gz.length,
      renderer: isRenderer,
    });
    if (isRenderer) {
      rendererRaw += raw.length;
      rendererGzip += gz.length;
    } else {
      otherRaw += raw.length;
      otherGzip += gz.length;
    }
  }
  return {
    distFiles: detail,
    renderer: { raw: rendererRaw, gzip: rendererGzip },
    interface: { raw: otherRaw, gzip: otherGzip },
  };
}

const kb = (bytes) =>
  bytes === null || bytes === undefined
    ? "n/a"
    : `${(bytes / 1024).toFixed(0)} KB`;
const fmtMs = (value) =>
  value === null || value === undefined ? "?" : `${value.toFixed(1)} ms`;

/** Candidate slow-frame thresholds, checked against every measured run's per-second means. */
function thresholdTable(batchRuns) {
  const candidates = [24, 28, 32, 40, 48];
  return candidates.map((slowMs) => ({
    slowMs,
    trippingRuns: batchRuns
      .filter((r) =>
        budgetTrips(r.perSecondMeans, slowMs, THRESHOLD.slowReports),
      )
      .map((r) => `${r.tunnel}/${r.viewport}/${r.profile}/${r.scenario}`),
  }));
}

function writeReport(results) {
  const lines = [];
  const push = (...rows) => lines.push(...rows);

  push(`# P1-17 performance pass: the one renderer, measured

Status: data for the owner, produced by \`app/tools/perf/measure.mjs\` on ${results.meta.date}.

## What was measured

The dev lab page (P1-47) runs the real scene and interface on fixtures, so this measures the
shipped code path: the canvas renderer with its two tunnel versions (the WebGL shader pass and
the 2D fallback), driven through the same hooks the game uses. Every figure here is an
estimate: the run is headless Chromium ${results.meta.chromiumVersion} on ${results.meta.platform},
and the "mobile" profile is that browser with its CPU slowed four times, not a real phone.
${results.meta.glRenderer ? `The WebGL tunnel ran on: \`${results.meta.glRenderer}\`.` : ""}
Screenshots are under screenshots/ in this folder; the raw numbers are in
\`P1-17-results.json\`.`);

  for (const tunnel of TUNNELS) {
    push(`\n## ${tunnel.id === "webgl" ? "WebGL tunnel" : "2D tunnel"}\n`);
    push(
      "| Viewport | Profile | Batch | fps (est.) | p50 | p95 | p99 | Worst | Tunnel readout |",
    );
    push("|---|---|---|---|---|---|---|---|---|");
    for (const r of results.batchRuns.filter((x) => x.tunnel === tunnel.id)) {
      push(
        `| ${r.viewport} (${r.viewport === "phone" ? "390x844" : "1440x900"}) | ${r.profile} | ${r.scenario} | ${r.summary.fps.toFixed(0)} | ${fmtMs(r.summary.p50)} | ${fmtMs(r.summary.p95)} | ${fmtMs(r.summary.p99)} | ${fmtMs(r.summary.worst)} | ${r.tunnelReadout ?? "?"} |`,
      );
    }
    push(
      `\n| Viewport | Profile | Heap after ${BATCHES_FOR_MEMORY} batches (fast mode, estimate) |`,
    );
    push("|---|---|---|");
    for (const m of results.memoryRuns.filter((x) => x.tunnel === tunnel.id)) {
      const delta =
        m.before !== null && m.after !== null ? m.after - m.before : null;
      push(
        `| ${m.viewport} | ${m.profile} | ${kb(m.after)} used (${delta === null ? "delta n/a" : `+${kb(delta)}`}) |`,
      );
    }
  }

  if (results.bundle) {
    push(`\n## Bundle sizes

Production build (\`astro build\`), dist JavaScript split by marker: the renderer chunk is the
one carrying the tunnel debug getter. The interface figure is every other dist JS file, landing
pages included, so it is an upper bound for the play page without the renderer.

| Part | Raw | Gzipped |
|---|---|---|
| Renderer chunk | ${kb(results.bundle.renderer.raw)} | ${kb(results.bundle.renderer.gzip)} |
| Everything else (interface, upper bound) | ${kb(results.bundle.interface.raw)} | ${kb(results.bundle.interface.gzip)} |
`);
  }

  push(`\n## Slow-frame threshold

The frame budget (D-044, \`app/web/src/play/frame-budget.ts\`) reads the renderer's mean frame
time over about a second, reported once a second, and drops to low quality after
${THRESHOLD.slowReports} slow reports in a row. The table shows which measured runs would trip
a candidate threshold, replayed over each run's per-second means:

| Candidate | Runs that trip |
|---|---|
${thresholdTable(results.batchRuns)
  .map(
    (row) =>
      `| ${row.slowMs} ms | ${row.trippingRuns.length === 0 ? "none" : row.trippingRuns.join(", ")} |`,
  )
  .join("\n")}

Set value: **${THRESHOLD.slowMs === null ? "not set yet" : `${THRESHOLD.slowMs} ms mean frame time, ${THRESHOLD.slowReports} reports in a row (about ${THRESHOLD.slowReports} seconds)`}**. ${THRESHOLD.reasoning}
`);

  const shots = results.batchRuns.filter((r) => r.scenario === "frontier");
  if (shots.length > 0) {
    push(`\n## Screenshots

Mid-batch frames from the frontier scenario; the hallucination shots sit next to them in
screenshots/:

${shots.map((r) => `![${r.tunnel} ${r.viewport} ${r.profile}](screenshots/${path.basename(r.screenshot)})`).join("\n\n")}
`);
  }

  push(`\n## Planner's recommendation

${THRESHOLD.plannerRecommendation}

The decision stays with the owner.
`);

  writeFileSync(reportPath, lines.join("\n"));
}

// ---- main ----

mkdirSync(shotsDir, { recursive: true });

if (reportOnly) {
  const results = JSON.parse(readFileSync(resultsPath, "utf8"));
  writeReport(results);
  log(`report rewritten from ${path.relative(repoRoot, resultsPath)}`);
  process.exit(0);
}

await ensureDevServer();

const meta = {
  date: new Date().toISOString(),
  platform: `${process.platform} ${process.arch}`,
};
const batchRuns = [];
const memoryRuns = [];

for (const tunnel of TUNNELS) {
  const browser = await chromium.launch({ args: tunnel.launchArgs });
  meta.chromiumVersion = browser.version();
  try {
    for (const viewport of VIEWPORTS) {
      for (const profile of PROFILES) {
        if (!memoryOnly) {
          for (const scenario of SCENARIOS) {
            log(
              `measuring ${tunnel.id} ${viewport.id} ${profile.id} ${scenario.id}`,
            );
            batchRuns.push(
              await measureBatch(browser, viewport, profile, tunnel, scenario),
            );
          }
        }
        if (batchOnly) continue;
        log(`memory run: ${tunnel.id} ${viewport.id} ${profile.id}`);
        memoryRuns.push({
          tunnel: tunnel.id,
          viewport: viewport.id,
          profile: profile.id,
          ...(await measureMemory(browser, viewport, profile)),
        });
      }
    }
  } finally {
    await browser.close();
  }
}

if (memoryOnly || batchOnly) {
  const saved = JSON.parse(readFileSync(resultsPath, "utf8"));
  if (batchOnly) {
    meta.glRenderer =
      batchRuns.find((r) => r.glRenderer)?.glRenderer ?? saved.meta.glRenderer;
    saved.batchRuns = batchRuns;
  } else {
    saved.memoryRuns = memoryRuns;
  }
  saved.meta.date = meta.date;
  writeFileSync(resultsPath, JSON.stringify(saved, null, 2));
  log(
    `${batchOnly ? "batch runs" : "memory runs"} merged into ${path.relative(repoRoot, resultsPath)}`,
  );
  process.exit(0);
}

// One GL string stands for the run; the per-run values are in the JSON.
meta.glRenderer = batchRuns.find((r) => r.glRenderer)?.glRenderer ?? null;

const bundle = skipBuild ? null : await measureBundle();

writeFileSync(
  resultsPath,
  JSON.stringify({ meta, batchRuns, memoryRuns, bundle }, null, 2),
);
log(`raw results written to ${path.relative(repoRoot, resultsPath)}`);
log("done. Set the threshold in this script, then re-run with --report-only.");
