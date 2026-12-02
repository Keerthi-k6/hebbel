import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { activate, trackErrors } from "../smoke/helpers";

/** The home page, where the game island mounts. */
export const HOME_PATH = "/";

/**
 * The player-state storage key (the contracts' PLAYER_STATE_KEY). Spelled out
 * here: the tests seed a minimal valid state and must not drag the contract
 * package into the browser bundle check.
 */
const PLAYER_STATE_KEY = "hebbel.state";

/** The result card, a bottom sheet in the dock. Absent while the pull-out plays. */
export const SHEET = ".hb-verdict";

/** True in the mobile project, whose taps are real touch input. */
export function hasTouch(): boolean {
  return test.info().project.name === "mobile";
}

export interface SeedOptions {
  /** A fresh session id per test: the API locks scored prompts per session. */
  sessionId?: string;
  /** Fast mode halves the batch animation. Default true. */
  fastMode?: boolean;
  /** When true the card waits for Continue instead of auto-continuing. Default true. */
  waitForContinue?: boolean;
}

/**
 * Seeds a minimal valid player state (the contracts' PlayerStateV1) before the
 * page loads: a new player with sound off and the wanted playback settings.
 * Without it every test would sit through the same defaults; the schema check
 * on load keeps an invalid seed from reaching the game.
 */
export function seedState(page: Page, opts: SeedOptions = {}): void {
  const state = {
    version: 1,
    sessionId: opts.sessionId ?? randomUUID(),
    createdAt: new Date().toISOString(),
    history: [],
    totals: { pointsAllTime: 0, epochs: 0, stage: 0 },
    streak: { current: 0, best: 0, lastDayId: null },
    settings: {
      renderer: "auto",
      fastMode: opts.fastMode ?? true,
      reduceEffects: false,
      waitForContinue: opts.waitForContinue ?? true,
      sound: false,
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

/** Sends with the Send button (a tap in the mobile project, a click otherwise). */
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

/**
 * The tunnel canvas. The renderer mounts the overview canvas first and the
 * tunnel's own canvas above it, hidden while no batch plays.
 */
export function tunnelCanvas(page: Page): Locator {
  return page.locator(".hb-scene canvas").nth(1);
}

/** The audio cue log's names, from the dev handle (P1-58). */
export async function audioCues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const host = window as {
      __hebbelAudio?: { log(): readonly { name: string }[] };
    };
    return (host.__hebbelAudio?.log() ?? []).map((e) => e.name);
  });
}

/**
 * Asserts no tunnel plays: the tunnel canvas stays hidden and no whoosh cue is
 * added over a wait. A batch is the only thing that shows the tunnel canvas and
 * cues the whoosh, so this covers the no-signal, timeout and judge-outage
 * rounds, which must play nothing.
 */
export async function expectNoTunnel(page: Page): Promise<void> {
  await expect(page.locator(".hb-scene canvas")).toHaveCount(2);
  await expect(tunnelCanvas(page)).not.toBeVisible();
  const before = (await audioCues(page)).filter((n) => n === "whoosh").length;
  await page.waitForTimeout(2_000);
  expect((await audioCues(page)).filter((n) => n === "whoosh").length).toBe(
    before,
  );
  await expect(tunnelCanvas(page)).not.toBeVisible();
}

export { activate, trackErrors };
