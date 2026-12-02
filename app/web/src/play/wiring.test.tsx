import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TIERS, type TierId } from "@hebbel/contracts";
import { uuid } from "@hebbel/contracts/src/fixtures";
import { decodeChallenge } from "@hebbel/game-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import FaqPanel from "../components/FaqPanel";
import { chargePercent } from "../components/Hud";
import { ApiError } from "../game/api";
import { createStaticDemoClient } from "../game/api/static-demo";
import { JUDGE_RESTING_MESSAGE, NO_SIGNAL_MESSAGE } from "../game/session";
import {
  buildChallengeLink,
  INVALID_CHALLENGE_NOTE,
  readChallenge,
} from "./challenge";
import { flush } from "./harness";
import {
  LEAVE_CONFIRM_TEXT,
  LeaveConfirmDialog,
  PLAYING_CLASS,
} from "./PlayView";
import {
  AUDIT_ANSWERS,
  AUDIT_RUN,
  BASE,
  buttonTag,
  type DemoHarness,
  defaultShare,
  demoHarness,
  expectPhase,
  findAnswerForm,
  finishRun,
  playRound,
  pointsOf,
  SLOP_RUN,
  startGame,
  textOf,
} from "./wiring-helpers";

const readSrc = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const playViewSrc = () => readSrc("./PlayView.tsx");
const titleSrc = () => readSrc("../components/TitleScreen.tsx");

/** The card label of one strip item, computed from the contracts, never typed. */
function tileLabel(item: TierId | "timeout" | null, position: number): string {
  if (item === "timeout") return `Round ${position} · Signal lost · 0 pts`;
  if (!item) return `Round ${position} · not answered`;
  return `Round ${position} · ${TIERS[item].name} · ${TIERS[item].points} pts`;
}

describe("the whole run: title to recap", () => {
  it("walks the real controller and director from the title to the recap", async () => {
    const t = demoHarness();
    await startGame(t);
    const intro = t.markup();
    expect(intro).toContain("HEBBEL");
    expect(intro).toContain("Think of a better answer.");
    expect(intro).toContain("Begin training");
    expect(intro).toContain("7 prompts. 25 seconds each.");
    expect(intro).toContain("hb-titleboard");

    t.controller.continue(); // Begin training
    const round1 = t.markup();
    expect(round1).not.toContain("hb-titleboard");
    expect(round1).toContain("Round 1 of 7");
    expect(round1).toContain("Name a programming language");
    expect(round1).toContain("Rarer answers light up more of the network.");

    let sawSeeRecap = false;
    for (let i = 0; i < AUDIT_RUN.length; i++) {
      await playRound(t, AUDIT_RUN[i] as (typeof AUDIT_RUN)[number]);
      const s = t.controller.getSnapshot();
      if (s.phase !== "scored" && s.phase !== "timeout")
        throw new Error(`round ${i + 1}: expected a card, got ${s.phase}`);
      const card = t.markup();
      if (i === AUDIT_RUN.length - 1) {
        sawSeeRecap = card.includes("See result");
      } else {
        expect(buttonTag(card, "Next"), `round ${i + 1}`).not.toBeNull();
      }
      // The HUD total is the contracts' sum over the strip so far, never typed.
      const running = s.strip.reduce(
        (sum, x) => (x && x !== "timeout" ? sum + TIERS[x].points : sum),
        0,
      );
      expect(card).toContain(`>${running}</span>`);
      t.controller.continue();
    }
    expect(sawSeeRecap).toBe(true);

    // The last verdict leads to the result screen: score, charge, tiers, View recap, Home.
    const result = expectPhase(t, "result");
    const resultText = textOf(t.markup());
    expect(resultText).toContain(`${pointsOf(result.share.tiers)}`);
    expect(resultText).toContain("View recap");
    expect(t.markup()).toContain('data-screen="result"');
    expect(t.markup()).not.toContain("Copy result");
    t.controller.showRecap();

    const end = expectPhase(t, "epoch_end");
    const score = pointsOf(end.share.tiers);
    const charge = chargePercent(score);
    const recap = textOf(t.markup());
    expect(recap).toContain("Training complete");
    expect(recap).toContain(`${score} / 700`);
    expect(recap).toContain(`Pixel charge · ${charge}%`);
    expect(recap).toContain("Your signal");
    expect(recap).toContain("Copy result");
    expect(recap).toContain("Challenge a friend");
    expect(recap).toContain("View answers");
    expect(recap).toContain("View Hall of Fame");
    expect(recap).toContain("Personal best set.");
    expect(recap).toContain(
      `Set a score to beat · ${score} pts. Your friend gets the same seven prompts.`,
    );
    expect(recap).toContain(`HEBBEL · ${score} / 700`);
    // Seven tiles in play order, each with its round, tier and points.
    end.strip.forEach((item, i) => {
      expect(recap, tileLabel(item, i + 1)).toContain(tileLabel(item, i + 1));
    });
  }, 60_000);

  it("the board shows on the title layer only, end to end", async () => {
    const t = demoHarness();
    await startGame(t);
    expect(t.markup()).toContain("hb-titleboard");
    t.controller.continue();
    expect(t.markup()).not.toContain("hb-titleboard");
    await playRound(t, AUDIT_RUN[0] as (typeof AUDIT_RUN)[number]);
    expect(t.markup()).not.toContain("hb-titleboard");
    await finishRun(t);
    expect(t.markup()).not.toContain("hb-titleboard");
  }, 60_000);

  it("the same result watched or skipped: skip animation and reduce effects change nothing", async () => {
    const watched = demoHarness();
    await startGame(watched);
    await finishRun(watched);
    const wEnd = expectPhase(watched, "epoch_end");

    const skipped = demoHarness();
    await startGame(skipped);
    skipped.controller.setSettings({ reduceEffects: true });
    await finishRun(skipped, AUDIT_RUN, { skip: true });
    const sEnd = expectPhase(skipped, "epoch_end");

    expect(sEnd.share.tiers).toEqual(wEnd.share.tiers);
    expect(sEnd.share.points).toBe(wEnd.share.points);
    const score = pointsOf(wEnd.share.tiers);
    const charge = chargePercent(score);
    const w = textOf(watched.markup());
    const s = textOf(skipped.markup());
    for (const line of [
      "Training complete",
      `${score} / 700`,
      `Pixel charge · ${charge}%`,
      "Personal best set.",
      "Copy result",
      "Challenge a friend",
      "View answers",
      "View Hall of Fame",
      `HEBBEL · ${score} / 700`,
    ]) {
      expect(w, line).toContain(line);
      expect(s, line).toContain(line);
    }
    for (let i = 0; i < 7; i++) {
      const label = tileLabel(wEnd.strip[i] ?? null, i + 1);
      expect(w, label).toContain(label);
      expect(s, label).toContain(label);
    }
  }, 60_000);

  it("the run finishes inside the stated budget with no real timer in any step", async () => {
    const started = Date.now();
    const t = demoHarness();
    await startGame(t);
    await finishRun(t);
    expect(Date.now() - started).toBeLessThan(60_000);
    // Every director wait went through the fake timer recorder, so no step of the
    // run can have waited on a real timer (the controller's ticker is faked too).
    expect(t.timers.length).toBeGreaterThan(0);
    for (const wait of t.timers) expect(wait.ms).toBeLessThanOrEqual(5_000);
  }, 60_000);
});

describe("the recap's answers reveal (B-02)", () => {
  it("View answers lists every round of the finished run, in play order", async () => {
    const t = demoHarness();
    await startGame(t);
    await finishRun(t);
    expectPhase(t, "epoch_end");
    const recap = textOf(t.markup());
    const at = recap.indexOf('class="hb-private"');
    expect(at).toBeGreaterThan(-1);
    const list = recap.slice(at, recap.indexOf("</ol>", at));
    const lines = [...list.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe("Python · Slop · 5 pts");
    expect(lines[3]).toBe("Nvidia · Slop · 5 pts");
    expect(lines[4]).toBe("Mistral · Baseline · 20 pts");
    expect(lines[5]).toBe("Signal lost · 0 pts");
    expect(lines[6]).toBe("Triton · Frontier · 100 pts");
    // The failure path: no empty line can sit in the reveal.
    expect(lines.every((l) => (l ?? "").length > 0)).toBe(true);
  }, 60_000);

  it("the list is open on arrival and nothing scrolls it into view on mount (UI v2 stage 4)", () => {
    const src = readSrc("./ShareSection.tsx");
    // A browser fires toggle when an open <details> is inserted: an onToggle scroll would
    // jump the panel to the answers at once.
    expect(src).not.toContain("onToggle=");
    expect(src).not.toContain("scrollIntoView");
    expect(src).toMatch(/<details className="hb-private" open>/);
  });
});

describe("no dead ends", () => {
  interface Probe {
    phase: string;
    make(): DemoHarness;
    drive(t: DemoHarness): Promise<string>;
    check(t: DemoHarness, h: string): void;
    /** Proves a documented automatic exit, when the phase has no control. */
    auto?(t: DemoHarness): Promise<void>;
  }

  const fieldTag = (h: string): string =>
    /<input[^>]*hb-field[^>]*>/.exec(h)?.[0] ?? "";

  const probes: Probe[] = [
    {
      phase: "loading",
      make: () => demoHarness(),
      drive: async (t) => {
        t.director.attach();
        t.director.setRenderer(t.scene.r);
        return t.markup();
      },
      check: (_t, h) => {
        expect(h).toContain("Booting…");
        expect(buttonTag(h, "Retry")).toBeNull();
      },
      auto: async (t) => {
        await t.controller.start();
        expect(t.controller.getSnapshot().phase).toBe("intro");
      },
    },
    {
      phase: "error",
      make: () => demoHarness({ failGetToday: new ApiError("network") }),
      drive: async (t) => {
        t.director.attach();
        t.director.setRenderer(t.scene.r);
        await t.controller.start();
        return t.markup();
      },
      check: (_t, h) => {
        const tag = buttonTag(h, "Retry");
        expect(tag).not.toBeNull();
        expect(tag).not.toContain("disabled");
      },
      auto: async (t) => {
        await t.controller.start();
        expect(t.controller.getSnapshot().phase).toBe("intro");
      },
    },
    {
      phase: "intro",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        return t.markup();
      },
      check: (_t, h) => {
        const tag = buttonTag(h, "Begin training");
        expect(tag).not.toBeNull();
        expect(tag).not.toContain("disabled");
      },
      auto: async (t) => {
        t.controller.continue();
        expect(t.controller.getSnapshot().phase).toBe("prompt");
      },
    },
    {
      phase: "prompt",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        return t.markup();
      },
      check: (_t, h) => {
        expect(fieldTag(h)).not.toContain("disabled");
        expect(buttonTag(h, "Send")).not.toBeNull();
      },
      auto: async (t) => {
        await t.director.submit("Python");
        await flush();
        expect(t.controller.getSnapshot().phase).toBe("scored");
        t.scene.finish();
        await flush();
      },
    },
    {
      phase: "judging",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        const pending = t.director.submit("Python");
        const h = t.markup();
        await pending;
        return h;
      },
      check: (t, h) => {
        expect(h).toContain("Checking answer…");
        // The automatic exit: the reply landed and the run moved on.
        expect(t.controller.getSnapshot().phase).toBe("scored");
      },
    },
    {
      phase: "no_signal",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        await t.director.submit("asdfgh");
        await flush();
        return t.markup();
      },
      check: (_t, h) => {
        expect(h).toContain(NO_SIGNAL_MESSAGE);
        expect(fieldTag(h)).not.toContain("disabled");
      },
      auto: async (t) => {
        await t.director.submit("Mistral");
        await flush();
        expect(t.controller.getSnapshot().phase).toBe("scored");
        t.scene.finish();
        await flush();
      },
    },
    {
      phase: "scored animating",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        await t.director.submit("Python");
        await flush();
        return t.markup();
      },
      check: (_t, h) => {
        const tag = buttonTag(h, "Skip animation");
        expect(tag).not.toBeNull();
        expect(tag).not.toContain("disabled");
      },
      auto: async (t) => {
        t.scene.finish();
        await flush();
        const s = t.controller.getSnapshot();
        expect(s.phase === "scored" && s.step === "card").toBe(true);
      },
    },
    {
      phase: "scored card",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        await t.director.submit("Python");
        await flush();
        t.scene.finish();
        await flush();
        return t.markup();
      },
      check: (_t, h) => {
        const tag = buttonTag(h, "Next");
        expect(tag).not.toBeNull();
        expect(tag).not.toContain("disabled");
      },
      auto: async (t) => {
        t.controller.continue();
        expect(t.controller.getSnapshot().phase).toBe("prompt");
      },
    },
    {
      phase: "timeout",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        t.advance(26_000);
        t.controller.tick();
        await flush();
        return t.markup();
      },
      check: (_t, h) => {
        const tag = buttonTag(h, "Next");
        expect(tag).not.toBeNull();
        expect(tag).not.toContain("disabled");
      },
      auto: async (t) => {
        t.controller.continue();
        expect(t.controller.getSnapshot().phase).toBe("prompt");
      },
    },
    {
      phase: "voided",
      make: () =>
        demoHarness({
          answerFaults: [
            async () => ({
              kind: "no_signal" as const,
              attemptsLeft: 2,
              reason: "judge_unavailable" as const,
            }),
          ],
        }),
      drive: async (t) => {
        await startGame(t);
        t.controller.continue();
        await t.director.submit("hm");
        await flush();
        t.advance(26_000);
        t.controller.tick();
        await flush();
        return t.markup();
      },
      check: (_t, h) => {
        const tag = buttonTag(h, "Try this prompt again");
        expect(tag).not.toBeNull();
        expect(tag).not.toContain("disabled");
      },
      auto: async (t) => {
        t.controller.replay();
        expect(t.controller.getSnapshot().phase).toBe("prompt");
      },
    },
    {
      phase: "epoch_end",
      make: () => demoHarness(),
      drive: async (t) => {
        await startGame(t);
        await finishRun(t);
        return t.markup();
      },
      check: (_t, h) => {
        for (const label of ["Copy result", "Challenge a friend"]) {
          const tag = buttonTag(h, label);
          expect(tag, label).not.toBeNull();
          expect(tag).not.toContain("disabled");
        }
        expect(h).toContain("View Hall of Fame");
      },
    },
  ];

  it.each(probes)("$phase keeps a way forward", async (p) => {
    const t = p.make();
    const h = await p.drive(t);
    p.check(t, h);
    if (p.auto) await p.auto(t);
  });

  it("a judge-down hold keeps the field editable and a way forward", async () => {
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
    const h = t.markup();
    expect(h).toContain(JUDGE_RESTING_MESSAGE);
    expect(buttonTag(h, "Try a different answer")).not.toBeNull();
    const retry = buttonTag(h, "Retry");
    expect(retry).not.toBeNull();
    expect(retry).not.toContain("disabled");
    expect(fieldTag(h)).not.toContain("disabled");
    // The way forward: the held text sends again once the judge is back.
    await t.controller.retry();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("scored");
    t.scene.finish();
  });

  it("a rate-limit hold keeps the field editable and a way forward", async () => {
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
    const h = t.markup();
    expect(h).toContain("Wait 7 seconds");
    expect(buttonTag(h, "Retry")).toBeNull();
    expect(fieldTag(h)).not.toContain("disabled");
    // The way forward: the wait ends, the hold clears and the answer sends.
    t.advance(8_000);
    t.controller.tick();
    await t.director.submit("Python");
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("scored");
    t.scene.finish();
  });
});

describe("menu, settings and leaving", () => {
  it("the menu opens from the title and from a live round, and Escape closes it", async () => {
    const t = demoHarness();
    await startGame(t);
    expect(t.markup()).toContain("hb-menukey");
    t.controller.continue();
    expect(t.markup()).toContain("hb-menukey");
    // A native dialog: showModal keeps focus inside and Escape closes it.
    const src = titleSrc();
    expect(src).toContain("showModal()");
    expect(src).toContain("onClose={close}");
    // While a round is live the menu says the clock keeps running.
    expect(src).toContain("roundLive");
    expect(src).toContain("{MENU_CLOCK_NOTE}");
  });

  it("Back to title from a live round returns to a title that offers Resume", async () => {
    const t = demoHarness();
    await startGame(t);
    t.controller.continue();
    await t.director.submit("Python");
    await flush();
    t.scene.finish();
    await flush();
    // The leave path ends in actions.start(): the session reloads the saved run.
    await t.controller.start();
    const intro = expectPhase(t, "intro");
    expect(intro.resumed).toBe(true);
    expect(t.markup()).toContain(">Resume</button>");
    // While a round is live the leave goes through the confirmation (P1-77).
    const src = playViewSrc();
    expect(src).toContain("onLeaveRequest(inRound");
    expect(src).toContain("onBackToTitle={backToTitle}");
  });

  it("the settings drawer rides a live round with the brief's rows", async () => {
    const t = demoHarness();
    await startGame(t);
    t.controller.continue();
    const h = textOf(t.markup());
    for (const row of [
      "Controls",
      "Sound",
      "Skip animation",
      "Camera",
      "Fast mode",
      "Reduce effects",
    ]) {
      expect(h, row).toContain(row);
    }
    // The menu's Settings item opens this drawer.
    expect(playViewSrc()).toContain("d.open = true");
  });

  it("the leave confirmation keeps the planner's copy, not the brief's", () => {
    expect(LEAVE_CONFIRM_TEXT).toBe(
      "Leave this round? The clock keeps running.",
    );
    // The dialog the live view mounts, rendered as the player sees it: the brief's
    // lose-the-run line is false here (progress saves per prompt) and is not shown.
    const h = textOf(
      renderToStaticMarkup(
        createElement(LeaveConfirmDialog, {
          open: true,
          onKeep: () => {},
          onLeave: () => {},
        }),
      ),
    );
    expect(h).toContain(LEAVE_CONFIRM_TEXT);
    expect(h).not.toContain("Your current run will be lost");
    expect(h).not.toContain("Leave this run?");
  });

  it("the playing class wiring is the phase check itself", () => {
    const src = playViewSrc();
    expect(src).toContain("isPlayingPhase(s.phase)");
    expect(src).toContain("applyPlaying(playing)");
    expect(PLAYING_CLASS).toBe("hb-playing");
  });
});

describe("anchors and help pages", () => {
  it("the recap's Hall of Fame link goes to the Hall of Fame page", async () => {
    const t = demoHarness();
    await startGame(t);
    await finishRun(t);
    expect(t.markup()).toContain('href="/hall-of-fame/"');
    expect(t.markup()).not.toContain('href="#hall-of-fame"');
    // The page renders the section, and the menu links to the same page.
    expect(readSrc("../components/HallOfFame.tsx")).toContain(
      'id="hall-of-fame"',
    );
    expect(readSrc("../pages/hall-of-fame.astro")).toContain("HallOfFame");
    expect(titleSrc()).toContain("hall-of-fame/");
  }, 60_000);

  it("the FAQ panel renders the shared questions and How to play shows them", () => {
    const faq = textOf(renderToStaticMarkup(createElement(FaqPanel)));
    expect(faq).toContain('id="faq"');
    expect(faq).toContain("What kind of trivia is Hebbel?");
    // The menu's How to play entry goes to the guide page, which renders the same list.
    expect(titleSrc()).toContain("how-to-play/");
    expect(readSrc("../pages/how-to-play.astro")).toContain("FaqPanel");
  });

  it("the guide page teaches the run: the brief's intro, steps and example", () => {
    const page = readSrc("../pages/how-to-play.astro");
    expect(page).toContain("HOW_TO_PLAY_INTRO");
    expect(page).toContain("HOW_TO_PLAY_STEPS");
    expect(page).toContain("HOW_TO_PLAY_EXAMPLE");
  });
});

describe("challenge round trip", () => {
  it("finishing a run builds a link; opening it shows the recipient intro; a second run compares", async () => {
    const challenger = demoHarness();
    await startGame(challenger);
    await finishRun(challenger);
    const end = expectPhase(challenger, "epoch_end");
    const link = buildChallengeLink(BASE, end.dayId, end.share.tiers);
    expect(link).not.toBeNull();

    // No typed answer in the link or in the share text (the private answers list
    // is neither: the share text is the pre block the copy button sends).
    const shareText =
      /<pre class="hb-sharetext">([\s\S]*?)<\/pre>/.exec(
        challenger.markup(),
      )?.[1] ?? "";
    expect(shareText).not.toBe("");
    for (const surface of [link ?? "", shareText]) {
      for (const answer of AUDIT_ANSWERS) {
        expect(surface.toLowerCase(), answer).not.toContain(
          answer.toLowerCase(),
        );
      }
    }

    // The recipient opens the link: the hash is read before mount, as the island
    // reads it once into the share deps.
    const challenge = defaultShare(
      readChallenge((link ?? "").slice(BASE.length)),
    );
    const recipient = demoHarness();
    await startGame(recipient);
    const intro = recipient.markup(challenge);
    expect(intro).toContain(
      `A friend scored ${end.share.points}. Can you beat it?`,
    );
    expect(intro).toContain("Same seven prompts. Same time limit.");

    // The recipient plays the same seven prompts and ties.
    await finishRun(recipient);
    expect(textOf(recipient.markup(challenge))).toContain(
      "You tied the challenge.",
    );
  }, 60_000);

  it("a weaker challenge is beaten, and the difference is said", async () => {
    const weak = demoHarness();
    await startGame(weak);
    await finishRun(weak, SLOP_RUN);
    const weakEnd = expectPhase(weak, "epoch_end");
    const link = buildChallengeLink(BASE, weakEnd.dayId, weakEnd.share.tiers);
    expect(link).not.toBeNull();

    const challenge = defaultShare(
      readChallenge((link ?? "").slice(BASE.length)),
    );
    const recipient = demoHarness();
    await startGame(recipient);
    recipient.markup(challenge);
    await finishRun(recipient);
    const score = pointsOf(expectPhase(recipient, "epoch_end").share.tiers);
    expect(textOf(recipient.markup(challenge))).toContain(
      `You beat the challenge. +${score - weakEnd.share.points} pts`,
    );
  }, 60_000);

  it("a stronger challenge is short, and no Train again action appears", async () => {
    const t = demoHarness();
    await startGame(t);
    // A frontier-everywhere challenge: the fragment carries tiers and a day only.
    const hash = `#c=${btoa(
      JSON.stringify({
        v: 1,
        d: "2026-12-01",
        t: [5, 5, 5, 5, 5, 5, 5],
        s: 700,
      }),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "")}`;
    const challenge = defaultShare(readChallenge(hash));
    t.markup(challenge);
    await finishRun(t);
    const score = pointsOf(expectPhase(t, "epoch_end").share.tiers);
    const h = textOf(t.markup(challenge));
    expect(h).toContain(`${700 - score} pts short.`);
    expect(h).not.toContain("Train again");
  }, 60_000);

  it("a malformed hash shows the invalid-link line and a way back", async () => {
    const t = demoHarness();
    await startGame(t);
    const h = textOf(t.markup(defaultShare(readChallenge("#c=!!!"))));
    expect(h).toContain(INVALID_CHALLENGE_NOTE);
    expect(h).toContain(`href="${BASE}"`);
    expect(h).toContain("Back to title");
    // A way back: Begin training is still offered on the title.
    expect(buttonTag(h, "Begin training")).not.toBeNull();
  });

  it("the link decodes to the same day and tiers, and nothing else", async () => {
    const t = demoHarness();
    await startGame(t);
    await finishRun(t);
    const end = expectPhase(t, "epoch_end");
    const link = buildChallengeLink(BASE, end.dayId, end.share.tiers);
    expect(link).not.toBeNull();
    const dec = decodeChallenge((link ?? "").slice(BASE.length));
    expect(dec.ok).toBe(true);
    if (!dec.ok) return;
    expect(dec.payload.d).toBe(end.dayId);
    expect(JSON.stringify(dec.payload)).not.toContain("answer");
  }, 60_000);
});

describe("privacy", () => {
  it("no accepted answer reaches a request or the page before it is typed", async () => {
    const t = demoHarness();
    await startGame(t);
    const beforeTyped: string[] = [t.markup()];
    t.controller.continue();
    for (const round of AUDIT_RUN) {
      beforeTyped.push(t.markup());
      await playRound(t, round);
      t.controller.continue();
    }
    for (const [i, h] of beforeTyped.entries()) {
      expect(findAnswerForm(h), `visible before typing, step ${i}`).toBeNull();
    }
    // The requests: an answer call carries only what the player typed; the
    // timeout call carries ids only.
    for (const call of t.calls) {
      if (call.method === "answer") {
        // Recorded from the typed client call, so the body is the request shape.
        const body = call.body as { answer: string };
        expect(AUDIT_ANSWERS, body.answer).toContain(body.answer);
      }
      if (call.method === "timeout") {
        expect(JSON.stringify(call.body)).not.toContain("answer");
      }
    }
    // The day payload the stand-in serves carries no answers at all.
    const day = await createStaticDemoClient({ sessionId: uuid }).getToday();
    expect(findAnswerForm(JSON.stringify(day))).toBeNull();
  }, 60_000);
});
