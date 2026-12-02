import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PLAYER_STATE_KEY, TIERS, type TierId } from "@hebbel/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { chargePercent } from "../components/Hud";
import { CHECKING_MESSAGE } from "../components/InputBar";
import { ShareCardView } from "../components/ShareCard";
import { buildShareText } from "../components/share-text";
import {
  TITLE_BODY,
  TITLE_FACTS,
  TITLE_HEADLINE,
  TITLE_PARTY_NOTE,
  TITLE_WORDMARK,
} from "../components/TitleScreen";
import { SIGNAL_LOST_LINE, TIER_LINES } from "../components/tiers";
import { ApiError } from "../game/api";
import {
  JUDGE_RESTING_MESSAGE,
  MISS_MESSAGE,
  NO_SIGNAL_MESSAGE,
} from "../game/session";
import {
  buildChallengeLink,
  INVALID_CHALLENGE_NOTE,
  readChallenge,
} from "./challenge";
import { flush } from "./harness";
import {
  BOOT_FLAVOUR,
  BOOT_TEXT,
  FIRST_RUN_CAPTION,
  INPUT_ERRORS,
  NETWORK_HOLD_TEXT,
  READYING_SECONDS,
  readyingText,
  readyingTick,
} from "./PlayView";
import { NO_RECORD, recordLine } from "./personal-best";
import { ShareSectionView } from "./ShareSection";
import type { ShareEnv } from "./share-env";
import { INITIAL_SHARE_STATE, ShareModel } from "./share-model";
import {
  AUDIT_RUN,
  BASE,
  buttonTag,
  defaultShare,
  demoHarness,
  expectPhase,
  FIXTURE_DAY,
  finishRun,
  playRound,
  pointsOf,
  startGame,
  textOf,
} from "./wiring-helpers";

const readSrc = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });

/**
 * The copy-state table (P1-85): every brief string the live game is meant to show,
 * each reached through the real controller, director and stand-in client, with the
 * exact text asserted. A key whose state cannot be reached fails by name. Two keys
 * (the readying countdown and the full-charge line) are pinned through the view's
 * own copy functions, with the wiring or the reachability limit asserted beside
 * them; both say so in their key name.
 */
interface CopyKey {
  key: string;
  strings: string[];
  absent?: string[];
  reach(): Promise<string> | string;
}

// ---- shared drives, so the expensive runs play once ----

let promptMarkups: Promise<string[]> | null = null;

/** The dock markup at every prompt of the audited run, before anything is typed. */
function promptPhases(): Promise<string[]> {
  promptMarkups ??= (async () => {
    const t = demoHarness();
    await startGame(t);
    t.controller.continue();
    const out: string[] = [];
    for (const round of AUDIT_RUN) {
      out.push(textOf(t.markup()));
      await playRound(t, round);
      t.controller.continue();
    }
    return out;
  })();
  return promptMarkups;
}

const TIER_SCRIPT: readonly (readonly string[])[] = [
  ["Python"], // round 1, languages: slop
  ["Chroma"], // round 2, vector databases: baseline
  ["HellaSwag"], // round 3, benchmarks: fine
  ["Cerebras"], // round 4, chip companies: emergent
  ["bananas"], // round 5, model families: the scripted hallucination
  ["Zed"], // round 6, developer tools: emergent again
  ["Triton"], // round 7, GPU frameworks: frontier
];
const TIER_ORDER: readonly TierId[] = [
  "slop",
  "baseline",
  "fine",
  "emergent",
  "hall",
  "frontier",
];

let cardMarkups: Promise<Partial<Record<TierId, string>>> | null = null;

/** The card markup for every tier the fixture day can score, keyed by tier. */
function tierCards(): Promise<Partial<Record<TierId, string>>> {
  cardMarkups ??= (async () => {
    const t = demoHarness();
    await startGame(t);
    t.controller.continue();
    const out: Partial<Record<TierId, string>> = {};
    for (let i = 0; i < TIER_SCRIPT.length; i++) {
      await playRound(t, TIER_SCRIPT[i] as readonly string[]);
      const s = t.controller.getSnapshot();
      if (s.phase !== "scored") throw new Error(`round ${i + 1}: no card`);
      out[s.card.tier] = textOf(t.markup());
      t.controller.continue();
    }
    return out;
  })();
  return cardMarkups;
}

interface RecapRun {
  markup: string;
  score: number;
  charge: number;
  dayId: string;
  tiers: TierId[];
  strip: (TierId | "timeout" | null)[];
}

let recapRunMemo: Promise<RecapRun> | null = null;

function recapRun(): Promise<RecapRun> {
  recapRunMemo ??= (async () => {
    const t = demoHarness();
    await startGame(t);
    await finishRun(t);
    const end = expectPhase(t, "epoch_end");
    const score = pointsOf(end.share.tiers);
    return {
      markup: textOf(t.markup()),
      score,
      charge: chargePercent(score),
      dayId: end.dayId,
      tiers: [...end.share.tiers],
      strip: [...end.strip],
    };
  })();
  return recapRunMemo;
}

/** The timeout card of the audited run's sixth round. */
let lostCardMemo: Promise<string> | null = null;
function lostCard(): Promise<string> {
  lostCardMemo ??= (async () => {
    const t = demoHarness();
    await startGame(t);
    t.controller.continue();
    for (let i = 0; i < 5; i++) {
      await playRound(t, AUDIT_RUN[i] as (typeof AUDIT_RUN)[number]);
      t.controller.continue();
    }
    t.advance(26_000);
    t.controller.tick();
    await flush();
    return textOf(t.markup());
  })();
  return lostCardMemo;
}

/** A run of seven timeouts: the zero-score recap. */
async function zeroRecap(): Promise<string> {
  const t = demoHarness();
  await startGame(t);
  t.controller.continue();
  for (let i = 0; i < 7; i++) {
    t.advance(26_000);
    t.controller.tick();
    await flush();
    t.controller.continue();
  }
  expectPhase(t, "epoch_end");
  return textOf(t.markup());
}

/**
 * A second run over a seeded lower record: the improved personal best. The seeded
 * previous best (100) is test setup; the expected line is computed from the run's
 * own score, never typed.
 */
async function improvedRecap(): Promise<string> {
  const first = demoHarness();
  await startGame(first);
  await finishRun(first);
  const raw = first.storage.getItem(PLAYER_STATE_KEY);
  if (!raw) throw new Error("no stored player state after the run");
  const state = JSON.parse(raw) as {
    history: { dayId: string; points: number }[];
    today?: unknown;
  };
  const rec = state.history.at(-1);
  if (!rec) throw new Error("no finished record in the stored state");
  // The finished day becomes an earlier, lower one, so the replay improves on it.
  state.history[state.history.length - 1] = {
    ...rec,
    dayId: "2026-11-30",
    points: 100,
  };
  delete state.today;
  first.storage.setItem(PLAYER_STATE_KEY, JSON.stringify(state));
  const again = demoHarness({ storage: first.storage });
  await startGame(again);
  await finishRun(again);
  const end = expectPhase(again, "epoch_end");
  const score = pointsOf(end.share.tiers);
  const markup = textOf(again.markup());
  expect(markup).toContain(`New personal best. +${score - 100} pts`);
  return markup;
}

/** The recap's share section rendered in a state the live copy flow produces. */
async function shareSection(
  env: ShareEnv,
  run: (m: ShareModel) => Promise<void>,
): Promise<string> {
  const r = await recapRun();
  const model = new ShareModel({ env, loadSnapshot: async () => png() });
  await run(model);
  return textOf(
    renderToStaticMarkup(
      createElement(ShareSectionView, {
        input: {
          dayId: r.dayId,
          points: r.score,
          tiers: r.tiers,
          strip: r.strip,
        },
        deps: defaultShare(),
        state: model.getState(),
        answers: [],
        onCopyText: async () => {},
        onCopyLink: () => {},
      }),
    ),
  );
}

/** The full-charge line, through the view's own copy function. */
const FULL_CHARGE_LINE = recordLine(700, NO_RECORD) ?? "";

const KEYS: readonly CopyKey[] = [
  {
    key: "boot",
    strings: [BOOT_TEXT, BOOT_FLAVOUR],
    reach: () => {
      const t = demoHarness();
      t.director.attach();
      t.director.setRenderer(t.scene.r);
      return textOf(t.markup());
    },
  },
  {
    key: "error and retry",
    strings: [
      "Can't reach the server. Check your connection and try again.",
      "Retry",
    ],
    reach: async () => {
      const t = demoHarness({ failGetToday: new ApiError("network") });
      t.director.attach();
      t.director.setRenderer(t.scene.r);
      await t.controller.start();
      return textOf(t.markup());
    },
  },
  {
    key: "title",
    strings: [
      TITLE_WORDMARK,
      TITLE_HEADLINE,
      TITLE_BODY,
      "Begin training",
      "Training Party",
      TITLE_PARTY_NOTE,
      TITLE_FACTS,
      "How to play",
      "Hall of Fame",
      "Menu",
    ],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      return textOf(t.markup());
    },
  },
  {
    key: "readying countdown (copy function; the timer is component state)",
    strings: [readyingText(READYING_SECONDS)],
    reach: () => {
      // The wiring: begin sets the countdown, the tick steps it, and the last
      // tick ends it by calling next(), so the run continues by itself.
      const src = readSrc("./PlayView.tsx");
      expect(src).toContain("setReadying(READYING_SECONDS)");
      expect(src).toContain("readyingTick(readying");
      expect(src).toContain("latest.current.next()");
      expect(readyingTick(READYING_SECONDS, false)).toBe(READYING_SECONDS - 1);
      expect(readyingTick(1, false)).toBeNull();
      expect(readyingTick(READYING_SECONDS, true)).toBeNull();
      return readyingText(READYING_SECONDS);
    },
  },
  {
    key: "hud",
    strings: [
      "Score",
      "this run",
      "Pixel charge",
      "of 700",
      "Round 1 / 7",
      "Round 1 of 7",
      "This run's answers",
    ],
    reach: async () => (await promptPhases())[0] as string,
  },
  {
    key: "first-round hint",
    strings: ["Rarer answers light up more of the network."],
    reach: async () => (await promptPhases())[0] as string,
  },
  {
    key: "hint hidden after round one",
    strings: [],
    absent: ["Rarer answers light up more of the network."],
    reach: async () => (await promptPhases())[1] as string,
  },
  {
    key: "field label and placeholder",
    strings: ["Your answer", "Type one answer…"],
    reach: async () => (await promptPhases())[0] as string,
  },
  {
    key: "send",
    strings: ["Send"],
    reach: async () => (await promptPhases())[0] as string,
  },
  {
    key: "checking",
    strings: [CHECKING_MESSAGE],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      const pending = t.director.submit("Python");
      const h = textOf(t.markup());
      await pending;
      return h;
    },
  },
  {
    key: "empty answer",
    strings: [INPUT_ERRORS.empty],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      await t.director.submit("   ");
      return textOf(t.markup());
    },
  },
  {
    key: "too long answer",
    strings: [INPUT_ERRORS.too_long],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      await t.director.submit("x".repeat(61));
      return textOf(t.markup());
    },
  },
  {
    key: "connection failure",
    strings: [NETWORK_HOLD_TEXT, "Retry"],
    reach: async () => {
      const t = demoHarness({
        answerFaults: [
          async () => {
            throw new ApiError("network");
          },
        ],
      });
      await startGame(t);
      t.controller.continue();
      await t.director.submit("hm");
      await flush();
      return textOf(t.markup());
    },
  },
  {
    key: "rate limit",
    strings: ["Too many tries. Wait 7 seconds."],
    reach: async () => {
      const t = demoHarness({
        answerFaults: [
          async () => {
            throw new ApiError("rate_limited", {
              status: 429,
              retryAfterSec: 7,
            });
          },
        ],
      });
      await startGame(t);
      t.controller.continue();
      await t.director.submit("hm");
      await flush();
      return textOf(t.markup());
    },
  },
  {
    key: "judge resting",
    strings: [JUDGE_RESTING_MESSAGE, "Try a different answer", "Retry"],
    reach: async () => {
      const t = demoHarness({
        answerFaults: [
          async () => ({
            kind: "no_signal" as const,
            attemptsLeft: 2,
            reason: "judge_unavailable" as const,
          }),
        ],
      });
      await startGame(t);
      t.controller.continue();
      await t.director.submit("hm");
      await flush();
      return textOf(t.markup());
    },
  },
  {
    key: "locked no signal",
    strings: [NO_SIGNAL_MESSAGE],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      await t.director.submit("asdfgh");
      await flush();
      const h = textOf(t.markup());
      // The failure path: the miss line is a different reply, never this one.
      expect(h).not.toContain(MISS_MESSAGE);
      return h;
    },
  },
  {
    key: "miss line",
    strings: [MISS_MESSAGE],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      await t.director.submit("?!");
      await flush();
      const h = textOf(t.markup());
      expect(h).not.toContain(NO_SIGNAL_MESSAGE);
      return h;
    },
  },
  {
    key: "suggestion line",
    strings: ["Did you mean Nvidia?", "Send Nvidia", "Keep editing"],
    reach: async () => {
      const t = demoHarness({
        answerFaults: [
          async () => ({
            kind: "no_signal" as const,
            attemptsLeft: 2,
            reason: "unrecognised" as const,
            suggestion: "Nvidia",
          }),
        ],
      });
      await startGame(t);
      t.controller.continue();
      await t.director.submit("nevdia");
      await flush();
      return textOf(t.markup());
    },
  },
  {
    key: "skip animation",
    strings: ["Skip animation"],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      await t.director.submit("Python");
      await flush();
      const h = textOf(t.markup());
      expect(buttonTag(h, "Skip animation")).not.toContain("disabled");
      return h;
    },
  },
  ...TIER_ORDER.map<CopyKey>((tier) => ({
    key: `result line: ${tier}`,
    strings: [TIERS[tier].name, TIER_LINES[tier], `+${TIERS[tier].points} pts`],
    reach: async () => {
      const cards = await tierCards();
      const h = cards[tier];
      if (!h) throw new Error(`no card reached for tier ${tier}`);
      return h;
    },
  })),
  {
    key: "signal lost card",
    strings: ["Signal lost", SIGNAL_LOST_LINE, "+0 pts"],
    reach: () => lostCard(),
  },
  {
    key: "next round",
    strings: ["Next round"],
    reach: async () => {
      const cards = await tierCards();
      return cards.slop as string;
    },
  },
  {
    key: "view recap",
    strings: ["View recap"],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      for (let i = 0; i < 6; i++) {
        await playRound(t, AUDIT_RUN[i] as (typeof AUDIT_RUN)[number]);
        t.controller.continue();
      }
      await playRound(t, AUDIT_RUN[6] as (typeof AUDIT_RUN)[number]);
      return textOf(t.markup());
    },
  },
  {
    key: "recap",
    strings: [
      "Training complete",
      "{score} / 700",
      "Pixel charge · {charge}%",
      "Your signal",
      "Copy result",
      "Challenge a friend",
      "Set a score to beat · {score} pts. Your friend gets the same seven prompts.",
      "View answers",
      "View Hall of Fame",
      "Personal best set.",
    ],
    reach: async () => {
      const r = await recapRun();
      return r.markup
        .replace(`${r.score} / 700`, "{score} / 700")
        .replace(`Pixel charge · ${r.charge}%`, "Pixel charge · {charge}%")
        .replace(
          `Set a score to beat · ${r.score} pts.`,
          "Set a score to beat · {score} pts.",
        );
    },
  },
  {
    key: "share text",
    strings: ["HEBBEL · {score} / 700", "Pixel charge · {charge}%"],
    reach: async () => {
      const r = await recapRun();
      return r.markup
        .replace(`HEBBEL · ${r.score} / 700`, "HEBBEL · {score} / 700")
        .replace(`Pixel charge · ${r.charge}%`, "Pixel charge · {charge}%");
    },
  },
  {
    key: "improved personal best",
    strings: ["New personal best. +"],
    reach: () => improvedRecap(),
  },
  {
    key: "zero run",
    strings: ["The pixel is still waiting. Give it another shot."],
    reach: () => zeroRecap(),
  },
  {
    key: "full charge line (copy function; the fixture day tops out below 700)",
    strings: [FULL_CHARGE_LINE],
    reach: () => {
      // The fixture day's best possible run cannot reach 700, so the line is
      // pinned through the view's own copy function. If the ceiling ever reaches
      // 700, drive it end to end instead.
      const ceiling = FIXTURE_DAY.prompts.reduce(
        (sum, p) =>
          sum +
          Math.max(...p.answers.map((a) => TIERS[a.tier as TierId].points)),
        0,
      );
      expect(ceiling).toBeLessThan(700);
      return FULL_CHARGE_LINE;
    },
  },
  {
    key: "result copied",
    strings: ["Result copied."],
    reach: () =>
      shareSection({ clipboardWrite: async () => {} }, async (m) => {
        const r = await recapRun();
        await m.copyText(buildShareText({ score: r.score, tiers: r.tiers }));
      }),
  },
  {
    key: "copy fallback",
    strings: ["Select the result and copy it."],
    reach: () =>
      shareSection({}, async (m) => {
        const r = await recapRun();
        await m.copyText(buildShareText({ score: r.score, tiers: r.tiers }));
      }),
  },
  {
    key: "challenge link copied",
    strings: ["Copy challenge link", "Challenge link copied."],
    reach: () =>
      shareSection({ clipboardWrite: async () => {} }, async (m) => {
        const r = await recapRun();
        const link = buildChallengeLink(BASE, r.dayId, r.tiers);
        if (!link) throw new Error("no challenge link built");
        await m.copyLink(link);
      }),
  },
  {
    key: "challenge recipient intro",
    strings: [
      "A friend scored {score}. Can you beat it?",
      "Same seven prompts. Same time limit.",
    ],
    reach: async () => {
      const r = await recapRun();
      const link = buildChallengeLink(BASE, r.dayId, r.tiers);
      if (!link) throw new Error("no challenge link built");
      const t = demoHarness();
      await startGame(t);
      return textOf(
        t.markup(defaultShare(readChallenge(link.slice(BASE.length)))),
      ).replace(`A friend scored ${r.score}.`, "A friend scored {score}.");
    },
  },
  {
    key: "challenge tied",
    strings: ["You tied the challenge."],
    reach: async () => {
      const r = await recapRun();
      const link = buildChallengeLink(BASE, r.dayId, r.tiers);
      if (!link) throw new Error("no challenge link built");
      const challenge = defaultShare(readChallenge(link.slice(BASE.length)));
      const t = demoHarness();
      await startGame(t);
      t.markup(challenge);
      await finishRun(t);
      return textOf(t.markup(challenge));
    },
  },
  {
    key: "challenge short",
    strings: ["pts short."],
    reach: async () => {
      const r = await recapRun();
      const hash = `#c=${btoa(
        JSON.stringify({
          v: 1,
          d: r.dayId,
          t: [5, 5, 5, 5, 5, 5, 5],
          s: 700,
        }),
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "")}`;
      const challenge = defaultShare(readChallenge(hash));
      const t = demoHarness();
      await startGame(t);
      t.markup(challenge);
      await finishRun(t);
      const h = textOf(t.markup(challenge));
      // The exact difference, computed from the run's own score.
      expect(h).toContain(`${700 - r.score} pts short.`);
      return h;
    },
  },
  {
    key: "invalid challenge link",
    strings: [INVALID_CHALLENGE_NOTE, "Back to title"],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      return textOf(t.markup(defaultShare(readChallenge("#c=!!!"))));
    },
  },
  {
    key: "first-run caption",
    strings: [FIRST_RUN_CAPTION],
    reach: async () => {
      const t = demoHarness();
      await startGame(t);
      t.controller.continue();
      await t.director.submit("Python");
      await flush();
      t.scene.finish();
      return textOf(t.markup());
    },
  },
];

describe("copy states reachable", () => {
  it.each(KEYS)("$key shows its exact copy", async (k) => {
    const h = await k.reach();
    for (const s of k.strings) {
      expect(h, `${k.key}: "${s}"`).toContain(s);
    }
    for (const s of k.absent ?? []) {
      expect(h, `${k.key}: "${s}" must be absent`).not.toContain(s);
    }
  });

  it("the table covers the audited areas", () => {
    expect(KEYS.length).toBeGreaterThanOrEqual(30);
    const names = KEYS.map((k) => k.key);
    for (const area of [
      "boot",
      "title",
      "readying",
      "hud",
      "send",
      "checking",
      "empty",
      "connection failure",
      "rate limit",
      "judge resting",
      "no signal",
      "miss line",
      "suggestion",
      "skip animation",
      "result line",
      "signal lost",
      "next round",
      "view recap",
      "recap",
      "share text",
      "personal best",
      "result copied",
      "challenge",
      "invalid",
      "caption",
    ]) {
      expect(
        names.some((n) => n.includes(area)),
        area,
      ).toBe(true);
    }
  });
});

describe("deviations asserted as such", () => {
  it("no Train again, no Restart run, no lose-the-run line anywhere in live play", async () => {
    const t = demoHarness();
    await startGame(t);
    const surfaces: string[] = [textOf(t.markup())];
    t.controller.continue();
    surfaces.push(textOf(t.markup()));
    await finishRun(t);
    surfaces.push(textOf(t.markup()));
    for (const h of surfaces) {
      for (const gone of [
        "Train again",
        "Restart run",
        "Leave this run?",
        "Your current run will be lost",
      ]) {
        expect(h, gone).not.toContain(gone);
      }
    }
  }, 60_000);

  it("the recipient line is nameless: the link carries no player field", async () => {
    const r = await recapRun();
    const link = buildChallengeLink(BASE, r.dayId, r.tiers);
    expect(link).not.toBeNull();
    expect(link?.toLowerCase()).not.toContain("player");
    expect(link?.toLowerCase()).not.toContain("name");
  });

  it("the initial share state is idle, so no copied line shows before a copy", () => {
    const h = textOf(
      renderToStaticMarkup(
        createElement(ShareCardView, {
          input: { score: 315, tiers: Array(7).fill("fine") as TierId[] },
          // The initial state's text step is idle; "manual" is a copy outcome,
          // not a ShareCard copy state.
          state:
            INITIAL_SHARE_STATE.text === "manual"
              ? "failed"
              : INITIAL_SHARE_STATE.text,
          onCopy: async () => {},
        }),
      ),
    );
    expect(h).toContain("Copy result");
    expect(h).not.toContain("Result copied.");
    expect(h).not.toContain("Select the result and copy it.");
  });
});
