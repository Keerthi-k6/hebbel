import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AnswerRequest,
  type AnswerResponse,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { uuid } from "@hebbel/contracts/src/fixtures";
import { createMemoryStorage, type StateStorage } from "@hebbel/game-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ApiClient, ApiError } from "../game/api";
import { createStaticDemoClient } from "../game/api/static-demo";
import {
  createSessionController,
  type SessionController,
  type SessionSnapshot,
} from "../game/session";
import { type ChallengeState, NO_CHALLENGE } from "./challenge";
import { PlayDirector } from "./director";
import { type FakeScene, fakeRenderer, flush, T0 } from "./harness";
import { type PlayActions, PlayView, type SoundControls } from "./PlayView";
import type { ShareDeps } from "./ShareSection";
import { readTotals } from "./saved";

/**
 * The wiring-audit harness (P1-85): the real session controller and the real play
 * director driven through the demo stand-in client (P1-84), the fake scene renderer
 * and a fake clock, with in-memory storage. Nothing here touches the network, a
 * Worker or a browser, and no real timer is created: the controller's ticker and the
 * director's waits are both faked, so no step of the audited run can wait on one.
 */

/** The page origin the share links are built from in the audit. */
export const BASE = "http://localhost:4321/";

const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });

const SOUND: SoundControls = { style: "kalimba", onStyleChange: () => {} };

export function defaultShare(
  challenge: ChallengeState = NO_CHALLENGE,
): ShareDeps {
  return {
    challenge,
    env: {},
    linkBase: BASE,
    loadSnapshot: async () => png(),
  };
}

/** One call the stand-in received, with its request body (ids and typed text only). */
export interface RecordedCall {
  method: "getToday" | "getDay" | "answer" | "timeout" | "report";
  body: unknown;
}

export interface DemoHarnessOptions {
  /** Replaces the fresh in-memory store, so two harnesses can share one device. */
  storage?: StateStorage;
  /**
   * Queued faults for the answer call; each replaces one reply, in order. The
   * stand-in itself never fails and never rests the judge, so the hold and
   * suggestion states are reached by injecting the contract-valid replies the
   * Worker would send.
   */
  answerFaults?: readonly ((req: AnswerRequest) => Promise<AnswerResponse>)[];
  /** Makes the first getToday reject (the error phase). */
  failGetToday?: ApiError;
}

export interface DemoHarness {
  controller: SessionController;
  director: PlayDirector;
  scene: FakeScene;
  storage: StateStorage;
  calls: RecordedCall[];
  /** The waits the director scheduled, recorded by the fake timer. */
  timers: { ms: number; cancelled: boolean }[];
  actions: PlayActions;
  advance(ms: number): void;
  /** The play view as static markup, with the real actions wired to the controller. */
  markup(share?: ShareDeps): string;
}

export function demoHarness(opts: DemoHarnessOptions = {}): DemoHarness {
  let now = T0;
  const storage = opts.storage ?? createMemoryStorage();
  const calls: RecordedCall[] = [];
  const demo = createStaticDemoClient({ sessionId: uuid });
  const faults = [...(opts.answerFaults ?? [])];
  let getTodayFailed = false;
  const client: ApiClient = {
    getToday: () => {
      calls.push({ method: "getToday", body: null });
      if (opts.failGetToday && !getTodayFailed) {
        getTodayFailed = true;
        return Promise.reject(opts.failGetToday);
      }
      return demo.getToday();
    },
    getDay: (dayId) => {
      calls.push({ method: "getDay", body: dayId });
      return demo.getDay(dayId);
    },
    answer: async (req) => {
      calls.push({ method: "answer", body: req });
      const fault = faults.shift();
      if (fault) return fault(req);
      return demo.answer(req);
    },
    timeout: (req) => {
      calls.push({ method: "timeout", body: req });
      return demo.timeout(req);
    },
    report: (req) => {
      calls.push({ method: "report", body: req });
      return demo.report(req);
    },
    health: () => demo.health(),
  };
  const controller = createSessionController({
    api: () => client,
    storage,
    clock: () => now,
    newSessionId: () => uuid,
    ticker: () => () => {},
  });
  const scene = fakeRenderer();
  const timers: { ms: number; cancelled: boolean }[] = [];
  const director = new PlayDirector({
    controller,
    readTotals: () => readTotals(storage),
    timer: (_fn, ms) => {
      const t = { ms, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
  });
  const actions: PlayActions = {
    start: () => void controller.start(),
    title: () => controller.toTitle(),
    result: () => controller.showResult(),
    recap: () => controller.showRecap(),
    next: () => controller.continue(),
    submit: (text) => void director.submit(text),
    retry: () => void controller.retry(),
    dismissSuggestion: () => controller.dismissSuggestion(),
    skip: () => controller.skipAnimation(),
    replay: () => director.replay(),
    settings: (patch) => controller.setSettings(patch),
  };
  return {
    controller,
    director,
    scene,
    storage,
    calls,
    timers,
    actions,
    advance(ms: number) {
      now += ms;
    },
    markup(share = defaultShare()) {
      return renderToStaticMarkup(
        createElement(PlayView, {
          view: director.getView(),
          actions,
          share,
          sound: SOUND,
          storage,
        }),
      );
    },
  };
}

/** Attaches the director, gives it the fake scene and starts the session. */
export async function startGame(t: DemoHarness): Promise<void> {
  t.director.attach();
  t.director.setRenderer(t.scene.r);
  await t.controller.start();
}

/** The snapshot narrowed to one phase, with a failure that names the phase. */
export function expectPhase<P extends SessionSnapshot["phase"]>(
  t: DemoHarness,
  p: P,
): Extract<SessionSnapshot, { phase: P }> {
  const s = t.controller.getSnapshot();
  if (s.phase !== p) throw new Error(`expected phase ${p}, got ${s.phase}`);
  return s as Extract<SessionSnapshot, { phase: P }>;
}

/**
 * The audited run (the acceptance script): a mix of tiers through the stand-in, one
 * no-signal answer then a retry, one typo answer, and one timeout driven by the fake
 * clock. The final score is never typed in a test: it is recomputed from TIERS.
 */
export const AUDIT_RUN: readonly (readonly string[] | "timeout")[] = [
  ["Python"], // slop, listed exactly
  ["Qdrant"], // fine, listed
  ["GPQA"], // emergent, listed
  ["nevdia"], // the stand-in's loose typo match: Nvidia, slop
  ["asdfgh", "Mistral"], // no signal (the locked judge line), then a listed baseline
  "timeout", // signal lost, driven by the fake clock
  ["Triton"], // frontier, listed
];

/** Every answer the audited run types, in play order. */
export const AUDIT_ANSWERS: readonly string[] = AUDIT_RUN.flatMap((r) =>
  r === "timeout" ? [] : [...r],
);

/** A run of nothing but slop, for a weak challenge to beat. */
export const SLOP_RUN: readonly (readonly string[] | "timeout")[] = [
  ["Python"],
  ["Pinecone"],
  ["MMLU"],
  ["Nvidia"],
  ["Llama"],
  ["Cursor"],
  ["CUDA"],
];

/** One round: the typed answers (a no-signal reply retries down the list) or a timeout. */
export async function playRound(
  t: DemoHarness,
  round: readonly string[] | "timeout",
  opts: { skip?: boolean } = {},
): Promise<void> {
  if (round === "timeout") {
    t.advance(26_000);
    t.controller.tick();
    await flush();
    return;
  }
  for (const text of round) {
    await t.director.submit(text);
    await flush();
    if (opts.skip) {
      t.controller.skipAnimation();
      await flush();
    }
  }
  if (!opts.skip) {
    t.scene.finish();
    await flush();
  }
}

/**
 * Plays a whole run from the intro to the recap, advancing with Next round. The last verdict
 * leads to the result screen (UI v2 stage 4); the recap opens by choice, so this helper
 * takes that step too. `toResult` stops on the result screen instead.
 */
export async function finishRun(
  t: DemoHarness,
  script: readonly (readonly string[] | "timeout")[] = AUDIT_RUN,
  opts: { skip?: boolean; toResult?: boolean } = {},
): Promise<void> {
  t.controller.continue();
  for (const round of script) {
    await playRound(t, round, opts);
    t.controller.continue();
  }
  if (!opts.toResult) t.controller.showRecap();
}

/** The run score recomputed from the contracts, never typed (the acceptance rule). */
export function pointsOf(tiers: readonly TierId[]): number {
  return tiers.reduce((sum, t) => sum + TIERS[t].points, 0);
}

/**
 * The markup as plain text: comments dropped and entities unescaped, so assertions
 * read like the copy the player sees.
 */
export function textOf(markup: string): string {
  return markup
    .replace(/<!-- -->/g, "")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** The opening tag of the button whose text is `label`, or null when absent. */
export function buttonTag(markup: string, label: string): string | null {
  const at = markup.indexOf(`>${label}</button>`);
  if (at < 0) return null;
  const start = markup.lastIndexOf("<button", at);
  if (start < 0) return null;
  const end = markup.indexOf(">", start);
  return end < 0 ? null : markup.slice(start, end + 1);
}

// ---- the fixture day's accepted answers, for the privacy scans ----

interface FixtureFile {
  dayId: string;
  prompts: {
    position: number;
    text: string;
    answers: { display: string; aliases: string[]; tier: TierId }[];
  }[];
}

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../content/fixtures/day-fixture.json",
);

export const FIXTURE_DAY = JSON.parse(
  readFileSync(FIXTURE_PATH, "utf8"),
) as FixtureFile;

/** Every accepted answer form of the fixture day: displays and aliases. */
export const FIXTURE_ANSWER_FORMS: readonly string[] =
  FIXTURE_DAY.prompts.flatMap((p) =>
    p.answers.flatMap((a) => [a.display, ...a.aliases]),
  );

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when `form` appears as a whole word (no letter or digit touching it). */
export function containsForm(haystack: string, form: string): boolean {
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRe(form)}(?![\\p{L}\\p{N}])`,
    "u",
  ).test(haystack);
}

/** The first fixture answer form found in `haystack`, or null. Names the leak. */
export function findAnswerForm(haystack: string): string | null {
  for (const form of FIXTURE_ANSWER_FORMS) {
    if (containsForm(haystack, form)) return form;
  }
  return null;
}
