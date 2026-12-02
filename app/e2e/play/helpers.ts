import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { activate, trackErrors } from "../smoke/helpers";

/**
 * Helpers for the real-game checks (P1-60). The suite plays the actual game on
 * the home page: the Worker with the dev stub judge behind the Astro dev
 * proxy, the dev handles `window.__hebbelPlay` (P1-56) and `window.__hebbelAudio`
 * (P1-58) for the numbers the owner's findings are about.
 */

/** This suite's own project; the specs skip every other project. */
export const PROJECT = "play";

/** The home page, where the game island mounts. */
export const HOME_PATH = "/";

/**
 * The player-state storage key (the contracts' PLAYER_STATE_KEY), spelled out
 * as in the full-round helpers: the tests seed a minimal valid state and must
 * not drag the contract package into the browser bundle check.
 */
const PLAYER_STATE_KEY = "hebbel.state";

/** The result card, a bottom sheet in the dock. Absent while the pull-out plays. */
export const SHEET = ".hb-verdict";

/** The status bar above the scene. */
export const STATUS_BAR = ".hb-hud";

/** Skips the test outside this suite's project (the config's other projects stay as they are). */
export function skipOutsidePlay(): void {
  // biome-ignore lint/correctness/noEmptyPattern: Playwright's hook signature wants the destructuring pattern.
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== PROJECT,
      `the real-game checks run only in the ${PROJECT} project (P1-60)`,
    );
  });
}

export interface SeedOptions {
  /** A fresh session id per test: the API locks scored prompts per session. */
  sessionId?: string;
  /** Fast mode halves the batch animation. Default true. */
  fastMode?: boolean;
  /** When true the card waits for Continue instead of auto-continuing. Default true. */
  waitForContinue?: boolean;
  /** Sound on. Default true, the new-player default (D-048). */
  sound?: boolean;
  /** Points all time, the base the stage grows from. Default 0. */
  pointsAllTime?: number;
  /** The saved stage. Default 0. */
  stage?: number;
}

/**
 * Seeds a minimal valid player state (the contracts' PlayerStateV1) before the
 * page loads. Without it every test would sit through the same defaults; the
 * schema check on load keeps an invalid seed from reaching the game.
 */
export function seedState(page: Page, opts: SeedOptions = {}): void {
  const state = {
    version: 1,
    sessionId: opts.sessionId ?? randomUUID(),
    createdAt: new Date().toISOString(),
    history: [],
    totals: {
      pointsAllTime: opts.pointsAllTime ?? 0,
      epochs: 0,
      stage: opts.stage ?? 0,
    },
    streak: { current: 0, best: 0, lastDayId: null },
    settings: {
      renderer: "auto",
      fastMode: opts.fastMode ?? true,
      reduceEffects: false,
      waitForContinue: opts.waitForContinue ?? true,
      sound: opts.sound ?? true,
    },
  };
  page.addInitScript(
    ({ key, text }: { key: string; text: string }) => {
      // Only when absent: the init script runs on every navigation, and a
      // reload mid-round must keep the state the game has saved since.
      if (window.localStorage.getItem(key) === null) {
        window.localStorage.setItem(key, text);
      }
    },
    { key: PLAYER_STATE_KEY, text: JSON.stringify(state) },
  );
}

/** Opens the home page and waits for the title screen's primary action. */
export async function openHome(page: Page): Promise<void> {
  await page.goto(HOME_PATH);
  await expect(
    page.getByRole("button", { name: /Begin training|Resume/ }),
  ).toBeVisible();
}

/**
 * Starts the round from the title (or resumes one) and waits for the first
 * prompt's field. The readying countdown sits between the two; the expect
 * timeout covers it.
 */
export async function beginRound(page: Page, touch: boolean): Promise<void> {
  await activate(
    page.getByRole("button", { name: /Begin training|Resume/ }),
    touch,
  );
  await expect(page.locator(".hb-field")).toBeVisible();
}

/** Types an answer with real input: a tap or click into the field, then keys. */
export async function typeAnswer(
  page: Page,
  text: string,
  touch: boolean,
): Promise<void> {
  const field = page.locator(".hb-field");
  await activate(field, touch);
  await field.pressSequentially(text);
}

/** Sends with the Send button (a tap in a touch project, a click otherwise). */
export async function send(page: Page, touch: boolean): Promise<void> {
  await activate(page.locator(".hb-send"), touch);
}

/** Waits for the result sheet and returns it. */
export async function waitCard(page: Page): Promise<Locator> {
  const sheet = page.locator(SHEET);
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * Continues from a verdict: "Next", or "See result" on the seventh. The verdict advances by
 * itself after about 3 seconds (UI v2 stage 3), so a verdict that is already gone is fine.
 */
export async function continueRound(page: Page, touch: boolean): Promise<void> {
  const next = page.locator(`${SHEET} .hb-vnext`);
  if ((await next.count()) === 0) return;
  await activate(next, touch);
}

/**
 * The seventh verdict leads to the result screen (UI v2 stage 4); this waits for it and
 * opens the recap with View recap. Not run here: Playwright is not installed on this Mac.
 */
export async function openRecap(page: Page, touch: boolean): Promise<void> {
  const result = page.locator('[data-screen="result"]');
  await expect(result).toBeVisible();
  await activate(result.getByRole("button", { name: "View recap" }), touch);
  await expect(page.locator(".hb-recap")).toBeVisible();
}

/** The kicker line of the prompt on screen, "Round N of 7". */
export function roundHeading(page: Page, n: number): Locator {
  return page.getByText(`Round ${n} of 7`);
}

/** The timer chip's aria-label, "N seconds left". */
export function timerChip(page: Page): Locator {
  return page.getByLabel(/seconds left/);
}

/** The seconds the timer chip shows, or null when it is not on screen. */
export async function timerSeconds(page: Page): Promise<number | null> {
  const label = await timerChip(page).getAttribute("aria-label");
  const match = label?.match(/(\d+) seconds left/);
  return match ? Number(match[1]) : null;
}

/** The speaker button in the Controls summary row, named by its state. */
export function speakerButton(page: Page): Locator {
  return page.locator(".hb-soundbtn");
}

/** The dev geometry handle's numbers (P1-56). */
export interface PlayGeometry {
  width: number;
  height: number;
  insets: { top: number; bottom: number };
  free: { x0: number; x1: number; y0: number; y1: number };
  box: { x0: number; x1: number; y0: number; y1: number };
  minNodeRadius: number;
  mascot: { x: number; y: number; cell: number };
  stretch: number;
  sheetHeight: number | null;
  sheet: {
    content: { x: number; y: number; width: number; height: number } | null;
    body: { x: number; y: number; width: number; height: number } | null;
    continueRow: { x: number; y: number; width: number; height: number } | null;
    lines: {
      part: string;
      box: { x: number; y: number; width: number; height: number };
    }[];
  } | null;
}

interface PlayHandleHost {
  __hebbelPlay?: { geometry(): PlayGeometry };
}

/** Waits for the dev geometry handle and reads it. */
export async function playGeometry(page: Page): Promise<PlayGeometry> {
  await page.waitForFunction(() =>
    Boolean((window as PlayHandleHost).__hebbelPlay),
  );
  const g = await page.evaluate(() =>
    (window as PlayHandleHost).__hebbelPlay?.geometry(),
  );
  if (!g) throw new Error("the dev geometry handle disappeared");
  return g;
}

/** Polls the geometry until the settled predicate holds (a refit eases for about 250 ms). */
export async function geometrySettled(
  page: Page,
  settled: (g: PlayGeometry) => boolean,
): Promise<PlayGeometry> {
  let last = await playGeometry(page);
  await expect
    .poll(
      async () => {
        last = await playGeometry(page);
        return settled(last);
      },
      { intervals: [250, 250, 500] },
    )
    .toBe(true);
  return last;
}

/** The stretch limit the layout allows (layout.ts, estimates from P1-56). */
export function stretchLimit(portrait: boolean): number {
  return portrait ? 1.35 : 1.15;
}

/**
 * The P1-56 layout rules, on the numbers the dev handle reports, as a list of
 * failures (empty when the layout holds): the network and mascot box inside
 * the free area and centred within 3 percent, at least 70 percent of the free
 * height, the layer gap within the stretch limit, and the nodes above their
 * minimum radius. The mascot-to-output distance is a design invariant (one
 * layer gap, the same stretch factor as the gaps), so the stretch bound
 * carries it; the handle exposes no neuron positions.
 */
export function geometryFailures(g: PlayGeometry, where: string): string[] {
  const freeW = g.free.x1 - g.free.x0;
  const freeH = g.free.y1 - g.free.y0;
  const portrait = g.width / g.height < 0.95;
  // The fit leaves a sub-pixel slack at some sizes; two pixels cover it.
  const tol = 2;
  const bad: string[] = [];
  const check = (ok: boolean, what: string, detail: string) => {
    if (!ok) bad.push(`${what} (${detail})`);
  };
  check(
    g.box.x0 >= g.free.x0 - tol && g.box.x1 <= g.free.x1 + tol,
    "box inside the free area horizontally",
    `box ${g.box.x0.toFixed(1)}..${g.box.x1.toFixed(1)} free ${g.free.x0.toFixed(1)}..${g.free.x1.toFixed(1)}`,
  );
  check(
    g.box.y0 >= g.free.y0 - tol && g.box.y1 <= g.free.y1 + tol,
    "box inside the free area vertically",
    `box ${g.box.y0.toFixed(1)}..${g.box.y1.toFixed(1)} free ${g.free.y0.toFixed(1)}..${g.free.y1.toFixed(1)}`,
  );
  const centreDx = Math.abs(
    (g.box.x0 + g.box.x1) / 2 - (g.free.x0 + g.free.x1) / 2,
  );
  const centreDy = Math.abs(
    (g.box.y0 + g.box.y1) / 2 - (g.free.y0 + g.free.y1) / 2,
  );
  check(
    centreDx <= 0.03 * freeW,
    "centred horizontally within 3 percent of the free width",
    centreDx.toFixed(1),
  );
  check(
    centreDy <= 0.03 * freeH,
    "centred vertically within 3 percent of the free height",
    centreDy.toFixed(1),
  );
  const coverage = (g.box.y1 - g.box.y0) / freeH;
  check(
    coverage >= 0.7,
    "at least 70 percent of the free height",
    `${(coverage * 100).toFixed(1)} percent`,
  );
  check(
    g.stretch <= stretchLimit(portrait),
    "layer gap within the stretch limit",
    `stretch ${g.stretch.toFixed(3)}`,
  );
  check(
    g.minNodeRadius >= 3.5,
    "nodes above the minimum radius",
    g.minNodeRadius.toFixed(2),
  );
  return bad.map((f) => `${where}: ${f}`);
}

/** Asserts the rules hold on a geometry snapshot. */
export function expectGeometryRules(g: PlayGeometry, where: string): void {
  expect(geometryFailures(g, where), where).toEqual([]);
}

/**
 * Polls the geometry until the layout rules hold, and returns the settled
 * snapshot. A change of insets eases for about 250 ms, and a read taken
 * mid-ease lags the dock; the poll waits it out, so only a layout that never
 * settles fails.
 */
export async function expectSettledGeometry(
  page: Page,
  where: string,
): Promise<PlayGeometry> {
  let last = await playGeometry(page);
  await expect
    .poll(
      async () => {
        last = await playGeometry(page);
        return geometryFailures(last, where);
      },
      { intervals: [100, 250, 250, 500] },
    )
    .toEqual([]);
  return last;
}

/** True when the page does not scroll sideways. */
export async function noHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth <= window.innerWidth &&
      document.body.scrollWidth <= window.innerWidth,
  );
}

/** Console errors, page errors and failed responses, favicon excepted. */
export function trackProblems(page: Page): string[] {
  const problems = trackErrors(page);
  const bad = (status: number, url: string) => {
    if (/favicon/i.test(url)) return;
    problems.push(`${status} ${url}`);
  };
  page.on("response", (r) => {
    if (r.status() >= 400) bad(r.status(), r.url());
  });
  page.on("requestfailed", (r) =>
    bad(0, `${r.url()} ${r.failure()?.errorText ?? ""}`),
  );
  return problems;
}

/** What the mascot region's pixels show, read from the scene canvas. */
export interface MascotPixels {
  /** Bright mascot-green pixels. */
  green: number;
  /** The green pixels' bounding box in CSS pixels, or null with too few of them. */
  bbox: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Near-black pixels inside that box: the eyes and the mouth. */
  darkInside: number;
  /** Distinct quantised colours with a real presence in the box. */
  colours: number;
}

interface MascotRead {
  cx: number;
  cy: number;
  half: number;
}

/**
 * Reads a small region around the mascot's spot (the dev handle reports it)
 * straight from the overview canvas, so the check sees what the player sees:
 * a face with several cell colours, not a lone square.
 */
export async function readMascotPixels(
  page: Page,
  half = 70,
): Promise<MascotPixels> {
  const g = await playGeometry(page);
  return page.evaluate(
    ({ cx, cy, half }: MascotRead) => {
      const canvas = document.querySelector(".hb-scene canvas");
      if (!(canvas instanceof HTMLCanvasElement)) {
        throw new Error("the scene has no canvas");
      }
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const sx = Math.max(0, Math.round((cx - half - rect.left) * scaleX));
      const sy = Math.max(0, Math.round((cy - half - rect.top) * scaleY));
      const sw = Math.min(canvas.width - sx, Math.round(2 * half * scaleX));
      const sh = Math.min(canvas.height - sy, Math.round(2 * half * scaleY));
      if (sw <= 0 || sh <= 0)
        throw new Error("the mascot region is off the canvas");
      const off = document.createElement("canvas");
      off.width = sw;
      off.height = sh;
      const ctx = off.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no 2d context");
      ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const data = ctx.getImageData(0, 0, sw, sh).data;
      let green = 0;
      let x0 = sw;
      let y0 = sh;
      let x1 = -1;
      let y1 = -1;
      const buckets = new Map<number, number>();
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const i = (y * sw + x) * 4;
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const bright = Math.max(r, g, b);
          if (bright > 60) {
            const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
            buckets.set(key, (buckets.get(key) ?? 0) + 1);
          }
          const isGreen = g > 90 && g > r * 1.35 && g > b * 1.15;
          if (!isGreen) continue;
          green++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      // The eyes and the mouth are near-black cells inside the green body; a
      // lone square has none. Counted over the whole box, green or not.
      let darkInside = 0;
      if (x1 >= 0) {
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const i = (y * sw + x) * 4;
            const r = data[i] ?? 0;
            const g = data[i + 1] ?? 0;
            const b = data[i + 2] ?? 0;
            if (Math.max(r, g, b) < 45) darkInside++;
          }
        }
      }
      const toCss = (v: number, s: number) => v / s;
      return {
        green,
        bbox:
          x1 < 0
            ? null
            : {
                x0: toCss(x0, scaleX),
                y0: toCss(y0, scaleY),
                x1: toCss(x1 + 1, scaleX),
                y1: toCss(y1 + 1, scaleY),
              },
        darkInside,
        colours: [...buckets.values()].filter((n) => n >= 6).length,
      };
    },
    { cx: g.mascot.x, cy: g.mascot.y, half } satisfies MascotRead,
  );
}

/** The mascot reads as the character: big enough, several colours, eyes. */
export function expectMascotFace(pixels: MascotPixels, where: string): void {
  expect(pixels.bbox, `${where}: the mascot is drawn at all`).not.toBeNull();
  const w = (pixels.bbox?.x1 ?? 0) - (pixels.bbox?.x0 ?? 0);
  const h = (pixels.bbox?.y1 ?? 0) - (pixels.bbox?.y0 ?? 0);
  expect(w, `${where}: mascot at least 40 px wide`).toBeGreaterThanOrEqual(40);
  expect(h, `${where}: mascot at least 40 px tall`).toBeGreaterThanOrEqual(40);
  expect(
    pixels.colours,
    `${where}: more than one colour of cells (a face, not a lone square)`,
  ).toBeGreaterThanOrEqual(3);
  expect(
    pixels.darkInside,
    `${where}: the eyes and mouth are drawn`,
  ).toBeGreaterThanOrEqual(8);
}

/** The audio dev handle's log (P1-58). */
export interface AudioLogEvent {
  t: number;
  kind: "sfx" | "voice";
  name: string;
  palette: string;
  played: boolean;
  skipped?: string;
  error?: string;
}

interface AudioHandleHost {
  __hebbelAudio?: {
    log(): AudioLogEvent[];
    ready(): boolean;
  };
}

/** The audio cue log so far. */
export async function audioLog(page: Page): Promise<AudioLogEvent[]> {
  return page.evaluate(
    () => (window as AudioHandleHost).__hebbelAudio?.log() ?? [],
  );
}

/** True when sound is on and the browser's audio context is running. */
export async function audioReady(page: Page): Promise<boolean> {
  return page.evaluate(
    () => (window as AudioHandleHost).__hebbelAudio?.ready() ?? false,
  );
}

interface CyanWatch {
  max: number;
  samples: number;
}

interface CyanWatchHost {
  __hebbelCyanWatch?: (CyanWatch & {
    timer?: ReturnType<typeof setInterval>;
  }) & {
    off?: HTMLCanvasElement;
  };
}

/**
 * Watches the scene canvas for the cyan flash of a mascot stage rise: the
 * renderer draws one full-canvas rgba(77,226,255) overlay for about 700 ms
 * when the mascot's stage goes up, and never otherwise. The largest cyan share
 * of a small corner region over the watch is the readout — the growth shows
 * here, since the drawn head is the stage 3 grid at every stage (D-090), so a
 * rise changes no size.
 */
export async function startCyanWatch(page: Page): Promise<void> {
  await page.evaluate(() => {
    const host = window as CyanWatchHost;
    if (host.__hebbelCyanWatch?.timer) return;
    const watch: CyanWatch & { timer?: ReturnType<typeof setInterval> } = {
      max: 0,
      samples: 0,
    };
    const off = document.createElement("canvas");
    off.width = 48;
    off.height = 48;
    const ctx = off.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    host.__hebbelCyanWatch = { ...watch, off };
    const timer = setInterval(() => {
      const canvas = document.querySelector(".hb-scene canvas");
      if (!(canvas instanceof HTMLCanvasElement)) return;
      ctx.drawImage(canvas, 0, 0, 48, 48, 0, 0, 48, 48);
      const data = ctx.getImageData(0, 0, 48, 48).data;
      let cyan = 0;
      for (let i = 0; i < 48 * 48; i++) {
        const r = data[i * 4] ?? 0;
        const g = data[i * 4 + 1] ?? 0;
        const b = data[i * 4 + 2] ?? 0;
        // The flash lifts the world's dark teal background (about 3,14,18) to
        // about 15,50,59 at its strongest; the idle background and the green
        // and brown tier colours stay under this line.
        if (b >= 40 && b > r * 1.5 && g > r * 1.5 && b >= g * 0.9) cyan++;
      }
      const w = host.__hebbelCyanWatch;
      if (!w) return;
      w.samples++;
      w.max = Math.max(w.max, cyan / (48 * 48));
    }, 60);
    if (host.__hebbelCyanWatch) host.__hebbelCyanWatch.timer = timer;
  });
}

/** Stops the watcher and returns the largest cyan share it saw. */
export async function stopCyanWatch(page: Page): Promise<CyanWatch> {
  return page.evaluate(() => {
    const host = window as CyanWatchHost;
    const watch = host.__hebbelCyanWatch;
    if (watch?.timer) clearInterval(watch.timer);
    host.__hebbelCyanWatch = undefined;
    return { max: watch?.max ?? 0, samples: watch?.samples ?? 0 };
  });
}

export { activate, trackErrors };
