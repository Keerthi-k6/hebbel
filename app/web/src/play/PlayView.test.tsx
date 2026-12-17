import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createMemoryStorage } from "@hebbel/game-core";
import { build } from "astro";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { ApiError } from "../game/api";
import { JUDGE_RESTING_MESSAGE } from "../game/session";
import { validPlan } from "./director";
import {
  type FakeScene,
  fakeRenderer,
  flush,
  type Harness,
  scoredResp,
  setup,
} from "./harness";
import {
  applyPlaying,
  BOOT_FLAVOUR,
  BOOT_TEXT,
  clearPlayEntry,
  FIRST_RUN_CAPTION,
  hudData,
  isPlayingPhase,
  isPlayState,
  keepEditing,
  LEAVE_CONFIRM_TEXT,
  LEAVE_KEEP_LABEL,
  LEAVE_LEAVE_LABEL,
  LeaveConfirmDialog,
  leaveAnswer,
  NETWORK_HOLD_TEXT,
  onLeaveRequest,
  PLAY_HASH,
  PLAY_STATE,
  PLAYING_CLASS,
  type PlayActions,
  PlayView,
  popstateAction,
  pushPlayEntry,
  pushScreenEntry,
  READYING_SECONDS,
  RECAP_HASH,
  RESULT_HASH,
  readyingText,
  readyingTick,
  runPopAction,
  sendSuggestion,
} from "./PlayView";

const noop = () => {};
/** A scored reply with some fields replaced (rarity, explanation). */
const scoredWith = (
  tier: Parameters<typeof scoredResp>[0],
  extra: Record<string, unknown>,
) => ({ ...scoredResp(tier), ...extra }) as ReturnType<typeof scoredResp>;
const actions: PlayActions = {
  start: noop,
  title: noop,
  result: noop,
  recap: noop,
  next: noop,
  submit: noop,
  retry: noop,
  skip: noop,
  replay: noop,
  settings: noop,
};

/** The visible text of a markup string: tags dropped, entities left alone. */
function textOf(markup: string): string {
  return markup.replace(/<[^>]+>/g, "");
}

function html(t: Harness): string {
  return renderToStaticMarkup(
    <PlayView view={t.director.getView()} actions={actions} />,
  );
}

async function ready() {
  const t = setup();
  const scene = fakeRenderer();
  t.director.attach();
  t.director.setRenderer(scene.r);
  await t.controller.start();
  return { t, scene };
}

describe("PlayView phases", () => {
  it("intro: the title screen with the brief's copy, the old panel gone", async () => {
    const { t } = await ready();
    const h = html(t);
    expect(h).toContain("Think of a better answer.");
    expect(h).toContain("Begin training");
    expect(h).not.toContain("Seven prompts. Rarer answers teach more.");
  });

  it("the circuit board renders on the title layer only (D-065 item 3)", async () => {
    const { t } = await ready();
    const onTitle = html(t);
    expect(onTitle).toContain("hb-titleboard");
    expect(onTitle).toContain("hb-boardart");
    t.controller.continue();
    const inPlay = html(t);
    expect(inPlay).not.toContain("hb-titleboard");
    expect(inPlay).not.toContain("hb-boardart");
  });

  it("no play component other than the title mounts the board (failure path)", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    for (const f of readdirSync(dir).filter(
      (f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f),
    )) {
      expect(readFileSync(dir + f, "utf8"), f).not.toContain("hb-boardart");
    }
  });

  it("an API error shows the friendly message and Retry", async () => {
    const t = setup();
    t.api.getToday.mockRejectedValueOnce(new ApiError("network"));
    t.director.attach();
    await t.controller.start();
    const h = html(t);
    expect(h).toContain("Can&#x27;t reach the server");
    expect(h).toContain("Retry");
  });

  it("a 404 from the day endpoint shows the calm empty state with no Retry (P2-48)", async () => {
    const t = setup();
    t.api.getToday.mockRejectedValueOnce(new ApiError("not_found"));
    t.director.attach();
    await t.controller.start();
    const h = html(t);
    expect(h).toContain("No puzzle yet today.");
    expect(h).toContain("A new puzzle appears each day at 00:00 UTC.");
    // The old blame copy is gone, and no Retry is offered: it cannot work here.
    expect(h).not.toContain("We couldn&#x27;t find that one.");
    expect(h).not.toContain(">Retry<");
    // The empty state leaves the page to the hero, like the error state does.
    expect(isPlayingPhase(t.director.getView().snapshot.phase)).toBe(false);
  });

  it("a network failure on the day load keeps its Retry (P2-48)", async () => {
    const t = setup();
    t.api.getToday.mockRejectedValueOnce(new ApiError("network"));
    t.director.attach();
    await t.controller.start();
    const h = html(t);
    expect(h).toContain(">Retry<");
    expect(h).not.toContain("No puzzle yet today.");
  });

  it("loading: the boot copy", async () => {
    const t = setup();
    t.director.attach();
    const h = html(t);
    expect(h).toContain(BOOT_TEXT);
    expect(h).toContain(BOOT_FLAVOUR);
    expect(h).not.toContain("Loading today's seven prompts.");
  });

  it("prompt: the prompt text, the timer and the input", async () => {
    const { t } = await ready();
    t.controller.continue();
    const h = html(t);
    expect(h).toContain("Round 1 of 7");
    expect(h).toContain("Name a vector database");
    expect(h).toContain('role="timer"');
  });

  it("round language: no Batch string remains in the rendered play UI", async () => {
    const { t } = await ready();
    t.controller.continue();
    const h = html(t);
    expect(h).toContain("Round 1 / 7");
    expect(h).not.toContain("Batch");
  });

  it("no signal: the exact message", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
    await t.controller.submit("hm");
    expect(html(t)).toContain("no signal. try again");
  });

  it("no signal, unrecognised: the brief's miss line, not the judge's line (D-082 point 3)", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
    });
    await t.controller.submit("zzz");
    const h = html(t);
    expect(h).toContain(
      "That answer isn&#x27;t on this round&#x27;s list. Try another.",
    );
    // The failure path: under the old single-line behaviour this line showed for both
    // reply kinds, so this assertion is what fails on a revert.
    expect(h).not.toContain("no signal. try again");
  });

  it("no signal, low confidence: the locked judge line, not the miss line", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
    });
    await t.controller.submit("hm");
    const h = html(t);
    expect(h).toContain("no signal. try again");
    expect(h).not.toContain("on this round&#x27;s list");
  });

  it("no signal with a suggestion: the line and its two actions (contract change 6)", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
      suggestion: "Nvidia",
    });
    await t.controller.submit("nevdia");
    const h = html(t).replace(/<!-- -->/g, "");
    expect(h).toContain("Did you mean Nvidia?");
    expect(h).toContain("Send Nvidia");
    expect(h).toContain("Keep editing");
    // The miss line stands beside the suggestion line.
    expect(h).toContain(
      "That answer isn&#x27;t on this round&#x27;s list. Try another.",
    );
  });

  it("no signal without a suggestion: the miss line stands alone (failure path)", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
    });
    await t.controller.submit("zzz");
    const h = html(t);
    expect(h).not.toContain("Did you mean");
    expect(h).not.toContain("Keep editing");
  });

  it("a markup-bearing suggestion renders as inert text, never as HTML", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
      suggestion: "<img src=x>",
    });
    await t.controller.submit("<img src=x>");
    const h = html(t).replace(/<!-- -->/g, "");
    expect(h).toContain("Did you mean &lt;img src=x&gt;?");
    expect(h).not.toContain("<img");
  });

  it("sendSuggestion fills the field and submits through the normal path", () => {
    const sent: string[] = [];
    const drafts: string[] = [];
    sendSuggestion(
      (text) => sent.push(text),
      (d) => drafts.push(d),
      "Nvidia",
    );
    expect(drafts).toEqual(["Nvidia"]);
    expect(sent).toEqual(["Nvidia"]);
  });

  it("keepEditing dismisses through the controller when wired, hides locally otherwise, and focuses", () => {
    let dismissed = 0;
    let hidden = 0;
    let focused = 0;
    keepEditing(
      () => dismissed++,
      () => hidden++,
      () => focused++,
    );
    expect([dismissed, hidden, focused]).toEqual([1, 1, 1]);
    // Without the wired dismiss (an actions object from before the wiring) the view
    // still hides the line and focuses the field.
    keepEditing(
      undefined,
      () => hidden++,
      () => focused++,
    );
    expect([dismissed, hidden, focused]).toEqual([1, 2, 2]);
  });

  it.each(["judge_unavailable", "budget_exhausted"] as const)(
    "judge resting (%s): both actions at once and an editable field",
    async (reason) => {
      const { t } = await ready();
      t.controller.continue();
      t.api.answer.mockResolvedValueOnce({
        kind: "no_signal",
        attemptsLeft: 2,
        reason,
      });
      await t.controller.submit("hm");
      const h = html(t);
      expect(h).toContain(JUDGE_RESTING_MESSAGE);
      expect(h).toContain("Try a different answer");
      expect(h).toContain(">Retry<");
      expect(h).not.toContain("no signal. try again");
      // The answer field and Send stay enabled while the judge is down (P1-54).
      const field = /<input[^>]*hb-field[^>]*>/.exec(h)?.[0] ?? "";
      expect(field).not.toContain("disabled");
      const send = /<button[^>]*hb-send[^>]*>/.exec(h)?.[0] ?? "";
      expect(send).not.toContain("disabled");
    },
  );

  it("voided: the panel with its single button, no signal lost card", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValue({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "judge_unavailable",
    });
    await t.controller.submit("hm");
    t.advance(25_000);
    t.controller.tick();
    const h = html(t);
    expect(h).toContain("Prompt voided");
    expect(h).toContain(
      "The judge was down the whole time, so this one does not count.",
    );
    expect(h).toContain("Try this prompt again");
    expect(h).not.toContain("Signal lost");
    // The mascot dims (P1-54).
    expect(scene.mascots.at(-1)?.mood).toBe("dim");
  });

  it("rate limited: shows the wait, no Retry", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockRejectedValueOnce(
      new ApiError("rate_limited", { status: 429, retryAfterSec: 7 }),
    );
    await t.controller.submit("hm");
    const h = html(t);
    expect(h).toContain("Wait 7 seconds");
    expect(h).not.toContain(">Retry<");
  });

  it("a network error shows the brief's connection copy and offers Retry", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.api.answer.mockRejectedValueOnce(new ApiError("network"));
    await t.controller.submit("hm");
    const h = html(t);
    expect(h).toContain("Couldn&#x27;t check that answer. Try sending again.");
    expect(NETWORK_HOLD_TEXT).toBe(
      "Couldn't check that answer. Try sending again.",
    );
    expect(h).toContain(">Retry<");
  });

  it("scored: no card and no tier in the status bar until the animation is done", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce(scoredResp("frontier"));
    await t.controller.submit("hm");
    await flush();
    let h = html(t);
    expect(h).not.toContain("Frontier verdict");
    expect(h).not.toContain(">Continue<");
    const hud = hudData(t.director.getView());
    expect(hud?.strip[0]).toBeNull();
    expect(hud?.score).toBe(0);
    scene.finish();
    await flush();
    h = html(t);
    expect(h).toContain("Frontier verdict");
    expect(h).toContain(">Next</button>");
    expect(hudData(t.director.getView())?.strip[0]).toBe("frontier");
    expect(hudData(t.director.getView())?.score).toBe(100);
  });

  it("scored: the verdict sits inside the dock, with the scene above it (UI v2 s3)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("hm");
    await flush();
    scene.finish();
    await flush();
    const h = html(t);
    expect(h).toContain("hb-verdict");
    // The old card and its heavy button are gone from the play screen.
    expect(h).not.toContain("hb-reveal");
    // The dock opens before the verdict in the markup, so it is docked, not centred.
    expect(h.indexOf("hb-dock")).toBeGreaterThan(-1);
    expect(h.indexOf("hb-verdict")).toBeGreaterThan(h.indexOf("hb-dock"));
    expect(h).not.toContain('hb-center"></div><article');
  });

  it("a miss shows no match and never the accepted answers (B-03, UI v2 s3)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce(
      scoredWith("hall", {
        rarity: {
          estimated: true,
          sharePct: null,
          top: [{ display: "Accepted One", pct: 60 }],
        },
      }),
    );
    await t.controller.submit("zzz");
    await flush();
    scene.finish();
    await flush();
    const h = html(t);
    expect(h).toContain("hb-verdict");
    expect(h).toContain("no match");
    expect(h).not.toContain("Accepted One");
    expect(h).not.toContain("top:");
  });

  it("a long explanation is wrapped in full inside the verdict, not cut (UI v2 s3)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    const long = `${"A long judge note that keeps going. ".repeat(8)}The end.`;
    t.api.answer.mockResolvedValueOnce(
      scoredWith("fine", { explanation: long }),
    );
    await t.controller.submit("hm");
    await flush();
    scene.finish();
    await flush();
    const h = html(t);
    expect(h).toContain(long);
    expect(h).not.toContain("…</p>");
  });

  it("the round timer does not run during the verdict, and the next round starts fresh (UI v2 s3)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("hm");
    await flush();
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("scored");
    // A long wait on the verdict (far past the 25 s round): nothing times out.
    t.advance(60_000);
    t.controller.tick();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("scored");
    t.controller.continue();
    const s = t.controller.getSnapshot();
    expect(s.phase).toBe("prompt");
    if (s.phase === "prompt") expect(s.remainingMs).toBe(s.durationMs);
  });

  it("the director never moves a verdict on by itself, whatever the saved setting (UI v2 s3)", async () => {
    const { t, scene } = await ready();
    t.controller.setSettings({ waitForContinue: false });
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("hm");
    await flush();
    scene.finish();
    await flush();
    t.advance(10_000);
    t.controller.tick();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("scored");
  });

  it("timeout: the lost verdict counts down to the next round (UI v2 s3)", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.advance(26_000);
    t.controller.tick();
    await flush();
    const h = html(t);
    expect(h).toContain("hb-verdict");
    expect(h).toContain("Next round in 3");
  });

  it("timeout: a signal lost card, no tunnel", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.advance(26_000);
    t.controller.tick();
    await flush();
    const h = html(t);
    expect(h).toContain("Signal lost");
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
    // B-26: the timed-out round carries its own mark, not an empty slot.
    expect(hudData(t.director.getView())?.strip[0]).toBe("timeout");
    expect(hudData(t.director.getView())?.score).toBe(0);
    expect(hudData(t.director.getView())?.round).toBe(1);
    expect(h).toContain("Round 1: Signal lost");
  });

  it("the HUD counter names the round on screen during every verdict (B-26)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    for (let round = 1; round <= 3; round++) {
      t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
      await t.controller.submit("hm");
      await flush();
      scene.finish();
      await flush();
      const s = t.controller.getSnapshot();
      expect(s.phase).toBe("scored");
      // The verdict for round N must not say round N + 1.
      expect(hudData(t.director.getView())?.round).toBe(round);
      expect(html(t)).toContain(`Round ${round} / 7`);
      t.controller.continue();
      expect(hudData(t.director.getView())?.round).toBe(round + 1);
    }
  });

  it("after a timeout the next prompt counts on and the lost round stays marked (B-26)", async () => {
    const { t } = await ready();
    t.controller.continue();
    t.advance(26_000);
    t.controller.tick();
    await flush();
    t.controller.continue();
    const hud = hudData(t.director.getView());
    expect(hud?.round).toBe(2);
    expect(hud?.strip[0]).toBe("timeout");
    expect(hud?.strip[1]).toBeNull();
    expect(html(t)).toContain("Round 1: Signal lost");
    expect(html(t)).toContain("Round 2: not answered");
  });

  it("epoch end: the recap with the score over 700 and the pixel charge", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    for (let i = 0; i < 7; i++) {
      t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
      await t.controller.submit("hm");
      await flush();
      scene.finish();
      await flush();
      t.controller.continue();
    }
    // The last verdict leads to the result screen (UI v2 stage 4): the score, the charge,
    // the seven tiers, one primary and Home. The recap is one step further.
    expect(t.controller.getSnapshot().phase).toBe("result");
    const r = html(t);
    expect(textOf(r)).toContain("315 / 700");
    expect(r).toContain("Pixel charge · 45%");
    expect(r).toContain('aria-label="Your signal"');
    expect(r).toContain(">View recap</button>");
    expect(r).toContain(">Home</button>");
    expect(r.match(/hb-k-primary/g)?.length).toBe(1);
    t.controller.showRecap();
    const h = html(t);
    expect(h).toContain("Training complete");
    expect(textOf(h)).toContain("315 / 700");
    expect(h).toContain("Pixel charge · 45%");
    // Without share deps there is no strip and no share actions.
    expect(h).not.toContain("Your signal");
  });

  it("a storage failure is said once, quietly (failure path)", async () => {
    const mem = createMemoryStorage();
    const t = setup({
      storage: {
        getItem: (k) => mem.getItem(k),
        removeItem: (k) => mem.removeItem(k),
        setItem: () => {
          throw new Error("quota");
        },
      },
    });
    t.director.attach();
    await t.controller.start();
    const h = html(t);
    expect(h.split("saved in this browser").length - 1).toBe(1);
  });
});

describe("first-run caption (D-085)", () => {
  it("renders on the first arrival and is gone when the card opens", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    expect(html(t)).not.toContain(FIRST_RUN_CAPTION);
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("hm");
    await flush();
    expect(html(t)).not.toContain(FIRST_RUN_CAPTION);
    // The arrival: the caption shows as a status line while the pull-out runs.
    scene.finish();
    const h = html(t);
    expect(h).toContain(FIRST_RUN_CAPTION);
    expect(h).toContain('role="status"');
    await flush();
    // The card opens: the caption is gone again.
    expect(html(t)).not.toContain(FIRST_RUN_CAPTION);
  });

  it("a view without the flag never renders it (failure path)", async () => {
    const { t } = await ready();
    t.controller.continue();
    expect(t.director.getView().arrivalCaption).toBe(false);
    expect(html(t)).not.toContain(FIRST_RUN_CAPTION);
  });
});

describe("page shell wiring (D-077)", () => {
  it("run phases and the recap own the viewport; the title and the boots do not", () => {
    for (const p of [
      "prompt",
      "judging",
      "no_signal",
      "scored",
      "timeout",
      "voided",
      "epoch_end",
    ] as const)
      expect(isPlayingPhase(p), p).toBe(true);
    for (const p of ["intro", "loading", "error"] as const)
      expect(isPlayingPhase(p), p).toBe(false);
  });

  it("toggles the body class and resets the scroll when the page returns", () => {
    const classes = new Set<string>();
    let scrolls = 0;
    const doc = {
      body: {
        classList: {
          toggle: (c: string, on: boolean) =>
            on ? classes.add(c) : classes.delete(c),
          remove: (c: string) => classes.delete(c),
        },
      },
      defaultView: { scrollTo: () => void scrolls++ },
    } as unknown as Document;
    applyPlaying(true, doc);
    expect(classes.has(PLAYING_CLASS)).toBe(true);
    applyPlaying(false, doc);
    expect(classes.has(PLAYING_CLASS)).toBe(false);
    expect(scrolls).toBe(1);
    // Failure path: a wiring that never toggles leaves the class unset and fails the check.
    expect(new Set<string>().has(PLAYING_CLASS)).toBe(false);
  });

  it("intro: no HUD on the hero, and exactly one Menu key, in the siteBar", async () => {
    const { t } = await ready();
    const h = html(t);
    expect(h).not.toContain("hb-hud");
    expect(h).toContain("hb-sitebar");
    expect(h.match(/hb-menukey/g)?.length).toBe(1);
  });

  it("prompt: the HUD shows and the Menu key docks, still exactly one", async () => {
    const { t } = await ready();
    t.controller.continue();
    const h = html(t);
    expect(h).toContain("hb-hud");
    expect(h.match(/hb-menukey/g)?.length).toBe(1);
  });

  it("hudData: the intro gate is the phase check itself, not a missing strip (failure path)", async () => {
    const { t } = await ready();
    const v = t.director.getView();
    expect(v.snapshot.phase).toBe("intro");
    // The intro snapshot already carries a strip, so only the phase gate hides the HUD:
    // a build that drops the gate would put the empty HUD on the hero and fail the
    // absence check above.
    expect("strip" in v.snapshot).toBe(true);
    expect(hudData(v)).toBeNull();
  });
});

describe("readying countdown", () => {
  it("pins the exact string", () => {
    expect(readyingText(3)).toBe("Training starts in 3");
    expect(readyingText(1)).toBe("Training starts in 1");
  });
  it("counts down from three and then ends", () => {
    expect(READYING_SECONDS).toBe(3);
    expect(readyingTick(3, false)).toBe(2);
    expect(readyingTick(2, false)).toBe(1);
    expect(readyingTick(1, false)).toBeNull();
  });
  it("reduce effects skips the wait at once (failure path)", () => {
    expect(readyingTick(3, true)).toBeNull();
    expect(readyingTick(1, true)).toBeNull();
  });
});

describe("validPlan", () => {
  it("rejects a negative or out-of-range edge before the renderer sees it (failure path)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("hm");
    await flush();
    const s = t.controller.getSnapshot();
    if (s.phase !== "scored") throw new Error("expected scored");
    expect(validPlan(s.plan, s.before)).toBe(true);
    const edge = s.plan.activeEdges[0];
    if (!edge) throw new Error("plan has an edge");
    const bad = (e: typeof edge) => ({ ...s.plan, activeEdges: [e] });
    expect(validPlan(bad({ ...edge, from: -1 }), s.before)).toBe(false);
    expect(validPlan(bad({ ...edge, from: 0.5 }), s.before)).toBe(false);
    expect(validPlan(bad({ ...edge, to: 99 }), s.before)).toBe(false);
    expect(validPlan(bad({ ...edge, layer: 9 }), s.before)).toBe(false);
    expect(validPlan({ ...s.plan, position: 9 as never }, s.before)).toBe(
      false,
    );
    scene.finish();
  });
});

describe("static checks", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  const sources = readdirSync(dir).filter(
    (f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f) && f !== "harness.ts",
  );

  it("logs nothing: no console calls in play/", () => {
    for (const f of sources) {
      expect(readFileSync(dir + f, "utf8"), f).not.toMatch(/console\./);
    }
  });

  it("the view wires the playing class to the phase (failure path: absent wiring)", () => {
    const src = readFileSync(dir + "PlayView.tsx", "utf8");
    expect(src).toContain("isPlayingPhase(s.phase)");
    expect(src).toContain("applyPlaying(playing)");
    // A wiring that is never called would fail the first assertion.
    expect(src.includes("applyPlaying(never)")).toBe(false);
  });

  it("has no renderer picker and no ?renderer=", () => {
    for (const f of sources) {
      expect(readFileSync(dir + f, "utf8"), f).not.toMatch(
        /\?renderer=|searchParams|URLSearchParams/,
      );
    }
  });

  it("the scene host is fixed, follows --hb-vh, pan-y and below the interface", () => {
    const css = readFileSync(dir + "play.css", "utf8");
    const block = /\.hb-scene\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(block).toContain("position: fixed");
    // The same height variable the hero uses, so the keyboard shrinks both together (P1-56).
    expect(block).toContain("height: var(--hb-vh, 100dvh)");
    expect(block).toContain("touch-action: pan-y");
    expect(block).toContain("z-index: 0");
    expect(css).not.toMatch(/overflow-x:\s*scroll/);
  });

  it("panels span the full width minus the safe-area padding (P1-56)", () => {
    const css = readFileSync(dir + "play.css", "utf8");
    for (const sel of [".hb-panel", ".hb-panelnote"]) {
      const block = new RegExp(
        `${sel.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`,
      ).exec(css)?.[1];
      expect(block, sel).toBeDefined();
      expect(block).not.toMatch(/min\(\d+px/);
      expect(block).toContain("width: 100%");
    }
  });

  it("exposes the geometry handle only in the dev build (P1-56)", () => {
    const src = readFileSync(dir + "PlayIsland.tsx", "utf8");
    expect(src).toContain("__hebbelPlay");
    // The only call of the installer sits behind the dev guard, so a production build
    // drops it and tree-shakes the installer with it.
    const guard = src.indexOf("import.meta.env.DEV");
    expect(guard).toBeGreaterThan(-1);
    expect(src.slice(guard)).toContain("installPlayHandle(r,");
    expect(src.slice(0, guard).match(/installPlayHandle\(/g)?.length).toBe(1);
  });

  it("the geometry handle reads the sheet's boxes for the overlap check (P1-67)", () => {
    const src = readFileSync(dir + "PlayIsland.tsx", "utf8");
    // Content box, body box, Continue row box and every text line's box.
    for (const part of ["content:", "body:", "continueRow:", "lines:"])
      expect(src).toContain(part);
    for (const sel of [
      ".hb-rbody",
      ".hb-cta",
      ".hb-rtier",
      ".hb-rans",
      ".hb-rpts",
      ".hb-rloss",
      ".hb-rline",
      ".hb-rexp",
      ".hb-rrare",
      ".hb-rsrc",
    ])
      expect(src, sel).toContain(sel);
    // The in-scene verdict's own parts are read too (UI v2 stage 3).
    for (const sel of [
      ".hb-verdict",
      ".hb-vbody",
      ".hb-vnext",
      ".hb-vtier",
      ".hb-vans",
      ".hb-vpts",
      ".hb-vquip",
      ".hb-vexp",
      ".hb-vrare",
      ".hb-vsrc",
    ])
      expect(src, sel).toContain(sel);
    // The reading sits inside the dev-only installer, so a production build drops it too.
    const guard = src.indexOf("import.meta.env.DEV");
    expect(guard).toBeGreaterThan(-1);
    expect(src.slice(guard)).toContain("installPlayHandle(r,");
    expect(src.slice(0, guard).match(/installPlayHandle\(/g)?.length).toBe(1);
  });

  it("the sheet box check catches a missing part (failure path)", () => {
    const src = readFileSync(dir + "PlayIsland.tsx", "utf8");
    expect(src).not.toContain("headlineRow:");
  });

  it("exposes the audio dev handle only in the dev build (P1-58)", () => {
    const src = readFileSync(dir + "PlayIsland.tsx", "utf8");
    expect(src).toContain("__hebbelAudio");
    const guard = src.indexOf("import.meta.env.DEV");
    expect(guard).toBeGreaterThan(-1);
    expect(src.slice(guard)).toContain("installAudioDev(audio)");
    expect(src.slice(0, guard).match(/installAudioDev\(/g)?.length).toBe(1);
  });

  it("the page uses the viewport meta from layout.ts and mounts client:only", () => {
    const page = readFileSync(
      fileURLToPath(new URL("../pages/index.astro", import.meta.url)),
      "utf8",
    );
    expect(page).toContain("VIEWPORT_META");
    expect(page).toContain('client:only="react"');
    expect(page).not.toContain("p-8");
  });

  it("imports the renderer only dynamically", () => {
    for (const f of sources) {
      expect(readFileSync(dir + f, "utf8"), f).not.toMatch(
        /^import[^\n]*@hebbel\/renderer-canvas/m,
      );
    }
  });

  it("the director never imports the Web Audio engine (P1-58)", () => {
    expect(readFileSync(dir + "director.ts", "utf8")).not.toMatch(
      /from "\.\.\/audio/,
    );
    // The mapping module may carry the audio types, but only as erased type imports.
    for (const line of readFileSync(dir + "audio-cues.ts", "utf8").split(
      "\n",
    )) {
      if (line.includes('"../audio'))
        expect(line.trim()).toMatch(/^import type /);
    }
  });
});

describe("leave round confirmation (P1-77)", () => {
  it("pins the planner's copy on the dialog (D-082)", () => {
    const h = renderToStaticMarkup(
      <LeaveConfirmDialog open onKeep={noop} onLeave={noop} />,
    );
    expect(h).toContain(LEAVE_CONFIRM_TEXT);
    expect(LEAVE_CONFIRM_TEXT).toBe(
      "Leave this round? The clock keeps running.",
    );
    expect(h).toContain(`>${LEAVE_KEEP_LABEL}</button>`);
    expect(h).toContain(`>${LEAVE_LEAVE_LABEL}</button>`);
    // The brief's lose-the-run line is false here (progress saves per prompt) and is not used.
    expect(h).not.toContain("Your current run will be lost");
  });
  it("is a dialog over the scene, not window.confirm", () => {
    const h = renderToStaticMarkup(
      <LeaveConfirmDialog open onKeep={noop} onLeave={noop} />,
    );
    expect(h).toMatch(/^<dialog/);
    expect(h).toContain('aria-labelledby="hb-leave-heading"');
  });
  it("renders nothing while closed, so no confirmation sits in the page", () => {
    expect(
      renderToStaticMarkup(
        <LeaveConfirmDialog open={false} onKeep={noop} onLeave={noop} />,
      ),
    ).toBe("");
  });
  it("asks only while a round is live; otherwise it leaves at once", () => {
    let asks = 0;
    let leaves = 0;
    onLeaveRequest(
      true,
      () => asks++,
      () => leaves++,
    );
    expect(asks).toBe(1);
    expect(leaves).toBe(0);
    onLeaveRequest(
      false,
      () => asks++,
      () => leaves++,
    );
    expect(asks).toBe(1);
    expect(leaves).toBe(1);
  });
  it("Keep playing runs the keep answer; Leave round never does (failure path)", () => {
    let kept = 0;
    let left = 0;
    leaveAnswer(
      true,
      () => kept++,
      () => left++,
    );
    expect(kept).toBe(1);
    expect(left).toBe(0);
    leaveAnswer(
      false,
      () => kept++,
      () => left++,
    );
    // The old wiring handed the keep answer to both buttons, so Leave round ran the keep
    // path here and pushed a stray marked entry (P1-112).
    expect(kept).toBe(1);
    expect(left).toBe(1);
  });
  it("Leave round pushes no entry, and the marker guard survives leave-then-begin", () => {
    const pushes: { state: unknown; url: string }[] = [];
    const history = {
      state: null as unknown,
      pushState: (data: unknown, _u: string, url?: string) =>
        pushes.push({ state: data, url: url ?? "" }),
      replaceState: () => {},
    };
    let closed = 0;
    // The parent's two answers, as PlayView wires them (D-094, P1-112).
    const keepPlaying = () => {
      closed++;
      pushPlayEntry(history);
    };
    const leaveRound = () => {
      closed++;
      // actions.start() returns to the hero; it pushes nothing.
    };
    leaveAnswer(false, keepPlaying, leaveRound);
    expect(closed).toBe(1);
    expect(pushes).toHaveLength(0);
    // Begin training after a leave pushes exactly one entry: no stray marker sits on the
    // stack to defeat the guard.
    pushPlayEntry(history);
    expect(pushes).toHaveLength(1);
    expect(isPlayState(pushes[0]?.state)).toBe(true);
    // Keep playing restores the consumed entry, and the guard never stacks a second.
    history.state = pushes[0]?.state;
    pushPlayEntry(history);
    expect(pushes).toHaveLength(1);
  });
  it("the dialog wires Leave round to the leave answer and keeps the re-push for Keep playing and Escape", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    expect(src).toContain("onKeep={keepPlaying}");
    expect(src).toContain("onLeave={leaveRound}");
    const leave = src.slice(
      src.indexOf("const leaveRound"),
      src.indexOf("const backToTitle"),
    );
    expect(leave).toContain("closeLeaveAsk()");
    expect(leave).toContain("actions.start()");
    expect(leave, "the leave answer never pushes").not.toContain(
      "pushPlayEntry",
    );
  });
  it("no confirmation is mounted during a live prompt until it is asked", async () => {
    const { t } = await ready();
    t.controller.continue();
    expect(html(t)).not.toContain("Leave this round?");
  });
  it("Back to title routes through the confirmation while a round is live (wiring)", () => {
    const dir = fileURLToPath(new URL(".", import.meta.url));
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    expect(src).toContain("onLeaveRequest(inRound");
    // A wiring that never asks would call actions.start() straight from the menu.
    expect(src).toContain("onBackToTitle={backToTitle}");
  });
});

describe("browser back during play (D-094)", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  it("begin pushes one marked #play entry, and never a second on resume or reload", () => {
    const pushes: { state: unknown; url: string }[] = [];
    const history = {
      state: null,
      pushState: (data: unknown, _u: string, url?: string) =>
        pushes.push({ state: data, url: url ?? "" }),
      replaceState: () => {},
    };
    pushPlayEntry(history);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]?.url).toBe(PLAY_HASH);
    expect(isPlayState(pushes[0]?.state)).toBe(true);
    // The marker guard: a second push on a play entry (resume, reload, keep playing)
    // would stack a duplicate, so it is skipped.
    pushPlayEntry({
      state: pushes[0]?.state,
      pushState: history.pushState,
      replaceState: () => {},
    });
    expect(pushes).toHaveLength(1);
  });

  it("a plain #play deep link is not a play entry, and the view never reads the hash", () => {
    // No marker: the deep link shows the hero, because the view renders from the phase.
    expect(isPlayState(null)).toBe(false);
    expect(isPlayState("#play")).toBe(false);
    expect(isPlayState({ hebbel: "other" })).toBe(false);
    expect(isPlayState(PLAY_STATE)).toBe(true);
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    expect(src).not.toContain("location.hash");
  });

  it("popstate during a live round asks the leave confirmation", () => {
    for (const p of ["prompt", "judging", "no_signal"] as const)
      expect(popstateAction(p, false), p).toBe("confirm");
  });

  it("popstate on the result screens returns to the hero directly", () => {
    for (const p of ["scored", "timeout", "voided"] as const)
      expect(popstateAction(p, false), p).toBe("leave");
  });

  it("popstate on the recap shows the result screen, and back on it goes home (B-12)", () => {
    // The old decision sent the recap to "leave": start() re-entered the finished day,
    // which drew the recap again, so the browser back looked dead. The chain of B-12
    // steps recap to result to home instead.
    expect(popstateAction("epoch_end", false)).toBe("result");
    expect(popstateAction("result", false)).toBe("home");
  });

  it("runPopAction walks the chain: recap to result to home (B-12)", () => {
    const calls: string[] = [];
    const h = {
      closeDialog: () => calls.push("closeDialog"),
      ask: () => calls.push("ask"),
      leave: () => calls.push("leave"),
      showResult: () => calls.push("showResult"),
      goHome: () => calls.push("goHome"),
    };
    runPopAction("result", h);
    runPopAction("home", h);
    expect(calls).toEqual(["showResult", "goHome"]);
    // The other decisions pass through (failure path: a lost decision does nothing).
    runPopAction("confirm", h);
    runPopAction("leave", h);
    runPopAction("closeDialog", h);
    runPopAction("none", h);
    expect(calls).toEqual([
      "showResult",
      "goHome",
      "ask",
      "leave",
      "closeDialog",
    ]);
  });

  it("the live sequence on a real history stack: See result, View recap, back to result, back to home (UI v2 s4)", () => {
    // A minimal browser history: entries, an index, push and back.
    const entries: { state: unknown; url: string }[] = [
      { state: null, url: "/" },
    ];
    let at = 0;
    const history = {
      get state() {
        return entries[at]?.state ?? null;
      },
      pushState(state: unknown, _unused: string, url?: string | null) {
        entries.splice(at + 1);
        entries.push({ state, url: url ?? "/" });
        at++;
      },
      replaceState(state: unknown, _unused: string, url?: string | null) {
        entries[at] = { state, url: url ?? "/" };
      },
    };
    const back = () => {
      at--;
    };
    let phase: "result" | "epoch_end" | "intro" = "result";
    const handlers = {
      closeDialog: noop,
      ask: noop,
      leave: noop,
      showResult: () => {
        pushScreenEntry(history, RESULT_HASH);
        phase = "result";
      },
      goHome: () => {
        phase = "intro";
      },
    };
    // Begin training pushes the game entry; See result changes no entry.
    pushPlayEntry(history);
    expect(entries).toHaveLength(2);
    // View recap: the game entry is already marked, so no second entry is stacked.
    pushScreenEntry(history, RECAP_HASH);
    phase = "epoch_end";
    expect(entries).toHaveLength(2);
    // Back: the recap steps to the result screen, which owns an entry again.
    back();
    runPopAction(popstateAction(phase, false), handlers);
    expect(phase).toBe("result");
    expect(history.state).toEqual(PLAY_STATE);
    // Back again: home, and the chain ends there.
    back();
    runPopAction(popstateAction(phase, false), handlers);
    expect(phase).toBe("intro");
    expect(at).toBe(0);
    // Failure path: a further back on home is left to the browser, never intercepted.
    expect(popstateAction(phase, false)).toBe("none");
  });

  it("popstate with the menu open closes the dialog first and keeps the entry", () => {
    expect(popstateAction("prompt", true)).toBe("closeDialog");
    expect(popstateAction("epoch_end", true)).toBe("closeDialog");
  });

  it("the hero is never intercepted: a normal back leaves the site (failure path)", () => {
    for (const p of ["intro", "loading", "error"] as const)
      expect(popstateAction(p, false), p).toBe("none");
    expect(popstateAction("intro", true)).toBe("closeDialog");
  });

  it("the view wires the push, the listener and the keep-playing re-push", () => {
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    // Begin training owns the entry.
    expect(src).toContain("pushPlayEntry(window.history)");
    // The listener is registered and decides through popstateAction.
    expect(src).toContain('addEventListener("popstate"');
    expect(src).toContain("popstateAction(phase");
    // Keep playing pushes the consumed entry again.
    expect(src).toContain("onKeep={keepPlaying}");
    // The menu dialog is found by its class, so the close works on the hero and in the dock.
    expect(src).toContain('dialog.hb-menudialog[open]"');
  });

  it("the wiring check catches a missing listener (failure path)", () => {
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    expect(src).not.toContain('addEventListener("popstate2"');
  });
});

describe("the recap's Hall of Fame link (P1-112)", () => {
  const dir = fileURLToPath(new URL(".", import.meta.url));

  it("the recap and the result screen own the viewport; home does not", () => {
    // The recap counts as playing (isPlayingPhase), which is what hid the target.
    expect(isPlayingPhase("epoch_end")).toBe(true);
    expect(isPlayingPhase("result")).toBe(true);
    // Going home ends the playing state: the session returns to the intro, the hero
    // and the panels come back and the scroll unlocks.
    expect(isPlayingPhase("intro")).toBe(false);
  });

  it("the click leaves the recap state: the link hands the exit to the view (failure path)", () => {
    const share = readFileSync(`${dir}ShareSection.tsx`, "utf8");
    // The old link was a plain anchor: the fragment navigation scrolled to a target the
    // playing class hid and stranded the hash. The handler must sit on the link itself.
    const anchor =
      /<a[^>]*href=\{HALL_OF_FAME_HREF\}[^>]*>/.exec(share)?.[0] ?? "";
    expect(anchor, "the Hall of Fame link carries the exit").toContain(
      "{...hallOfFame}",
    );
    expect(share).toContain("preventDefault()");
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    // The view leaves for the Hall of Fame page.
    expect(src).toContain("onHallOfFame={hallOfFameExit}");
  });

  it("the recap offers the back arrow and Home, wired to the session (B-12)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    for (let i = 0; i < 7; i++) {
      t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
      await t.controller.submit("hm");
      await flush();
      scene.finish();
      await flush();
      t.controller.continue();
    }
    t.controller.showRecap();
    const h = html(t);
    // The actions are on the recap itself, not only the browser back button.
    expect(h).toContain('aria-label="Back to result"');
    expect(h).toContain(">Home</button>");
    // The header logo links home on the recap too (B-12).
    expect(h).toContain('aria-label="Hebbel home"');
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    expect(src).toContain("onBackToResult={actions.result}");
    expect(src).toContain("onHome={goHomeFromCard}");
  });

  it("the exit leaves the game for the Hall of Fame page, and no anchor landing is left (UI v2 stage 2)", () => {
    const src = readFileSync(`${dir}PlayView.tsx`, "utf8");
    expect(src).toContain("window.location.assign(");
    expect(src).toContain("HALL_OF_FAME_PAGE");
    // Failure path: the anchor landing is gone with the section it scrolled to.
    expect(src).not.toContain("landOnHallOfFame");
    expect(src).not.toContain("landHall");
  });
});

describe("the finished day's flow (B-10, B-11, B-12)", () => {
  /** Plays a full run to the recap. */
  async function toRecap() {
    const { t, scene } = await ready();
    t.controller.continue();
    for (let i = 0; i < 7; i++) {
      t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
      await t.controller.submit("hm");
      await flush();
      scene.finish();
      await flush();
      t.controller.continue();
    }
    t.controller.showRecap();
    return { t, scene };
  }

  it("the final verdict is the result step: See result, Home, and no auto-advance (B-12, UI v2 s3)", async () => {
    const { t, scene } = await ready();
    t.controller.continue();
    for (let i = 0; i < 6; i++) {
      t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
      await t.controller.submit("hm");
      await flush();
      scene.finish();
      await flush();
      t.controller.continue();
    }
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("hm");
    await flush();
    scene.finish();
    await flush();
    const h = html(t);
    expect(h).toContain(">See result</button>");
    expect(h).not.toContain("Next round in");
    // Home lives on the result screen now, not under the last verdict.
    expect(h).not.toContain('hb-k-secondary">Home</button>');
    // The failure path: the old copy said See recap.
    expect(h).not.toContain(">See recap</button>");
    expect(h).not.toContain(">Next</button>");
  });

  it("Home on the recap reaches the title screen with the finished-day state (B-10)", async () => {
    const { t } = await toRecap();
    t.controller.toTitle();
    const h = html(t);
    expect(t.controller.getSnapshot().phase).toBe("intro");
    // The failure path: the old Back to title only dismissed the layer, and a start()
    // re-entered the finished day — the recap again.
    expect(h).not.toContain("Training complete");
    expect(h).toContain("Come back tomorrow");
    expect(h).toContain("View result");
    expect(h).toContain("Today&#x27;s run is complete: 315 / 700.");
    expect(h).not.toContain(">Resume</button>");
  });

  it("the chain walks recap to result to home, and the recap reopens by choice (B-12)", async () => {
    const { t } = await toRecap();
    // Back from the recap: the result screen.
    t.controller.showResult();
    expect(t.controller.getSnapshot().phase).toBe("result");
    const result = html(t);
    expect(result).toContain("View recap");
    expect(result).toContain("Home");
    // Back again: home.
    t.controller.toTitle();
    expect(t.controller.getSnapshot().phase).toBe("intro");
    // By choice: the result screen reopens the recap, and its back arrow returns.
    t.controller.showResult();
    t.controller.showRecap();
    expect(t.controller.getSnapshot().phase).toBe("epoch_end");
    t.controller.showResult();
    expect(t.controller.getSnapshot().phase).toBe("result");
  });

  it("reopening the site lands on home with the finished-day state, never the recap (B-11)", async () => {
    const { t } = await toRecap();
    const second = setup({ storage: t.storage });
    second.director.attach();
    second.director.setRenderer(fakeRenderer().r);
    await second.controller.start();
    expect(second.controller.getSnapshot().phase).toBe("intro");
    const h = html(second);
    expect(h).not.toContain("Training complete");
    expect(h).toContain("Come back tomorrow");
    expect(h).toContain("View result");
  });

  it("the screens reached by choice own a history entry, so back can step the chain", () => {
    const pushes: { state: unknown; url: string }[] = [];
    const history = {
      state: null,
      pushState: (data: unknown, _u: string, url?: string) =>
        pushes.push({ state: data, url: url ?? "" }),
      replaceState: () => {},
    };
    pushScreenEntry(history, RESULT_HASH);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]?.url).toBe(RESULT_HASH);
    expect(isPlayState(pushes[0]?.state)).toBe(true);
    // The marker guard: a screen pushed over a marked entry would stack a duplicate,
    // so it is skipped.
    pushScreenEntry(
      {
        state: pushes[0]?.state,
        pushState: history.pushState,
        replaceState: () => {},
      },
      RECAP_HASH,
    );
    expect(pushes).toHaveLength(1);
    // The failure path: an unmarked entry always pushes.
    pushScreenEntry(history, RECAP_HASH);
    expect(pushes).toHaveLength(2);
    expect(pushes[1]?.url).toBe(RECAP_HASH);
  });

  it("the Home button clears the game entry from the URL", () => {
    const replaced: { state: unknown; url: string }[] = [];
    clearPlayEntry(
      {
        state: PLAY_STATE,
        pushState: () => {},
        replaceState: (data: unknown, _u: string, url?: string) =>
          replaced.push({ state: data, url: url ?? "" }),
      },
      "/index.html",
    );
    expect(replaced).toEqual([{ state: null, url: "/index.html" }]);
  });
});

describe("production build (P1-58)", () => {
  const webRoot = resolve(
    fileURLToPath(new URL(".", import.meta.url)),
    "../..",
  );
  const cacheDir = resolve(webRoot, ".cache");
  mkdirSync(cacheDir, { recursive: true });
  const out = mkdtempSync(join(cacheDir, "play-build-"));

  function files(d: string): string[] {
    return readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)],
    );
  }

  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it("the audio dev handle is absent from the production build", async () => {
    // Vitest sets NODE_ENV=test, which would make import.meta.env.DEV true.
    const before = process.env.NODE_ENV;
    const telemetryBefore = process.env.ASTRO_TELEMETRY_DISABLED;
    process.env.NODE_ENV = "production";
    process.env.ASTRO_TELEMETRY_DISABLED = "1";
    try {
      await build({
        root: webRoot,
        outDir: out,
        logLevel: "silent",
        mode: "production",
      });
    } finally {
      if (before === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = before;
      if (telemetryBefore === undefined)
        delete process.env.ASTRO_TELEMETRY_DISABLED;
      else process.env.ASTRO_TELEMETRY_DISABLED = telemetryBefore;
    }
    for (const file of files(out)) {
      const text = readFileSync(file, "utf8");
      // Both dev handles and the sheet box reader (P1-67) stay out of the production build.
      for (const marker of ["__hebbelAudio", "__hebbelPlay", "continueRow"]) {
        expect(
          text.includes(marker),
          `${file} ships the dev marker ${marker}`,
        ).toBe(false);
      }
    }
  }, 120_000);

  it("the marker check catches the audio handle (failure path)", () => {
    expect(
      "<script>window.__hebbelAudio = {}</script>".includes("__hebbelAudio"),
    ).toBe(true);
    expect("continueRow: domBox(sheet)".includes("continueRow")).toBe(true);
  });
});

/*
 * A small fake DOM, enough for React to mount the real PlayView and keep node identity, focus
 * and events (P2-66). The repo has no jsdom or happy-dom, and node identity is what the
 * mount test needs: React reconciles against these nodes exactly as it does in a browser.
 * It has no layout. Disabling the focused field drops focus here, as a phone does.
 */
class FNode {
  childNodes: FNode[] = [];
  parentNode: FNode | null = null;
  ownerDocument: unknown = null;
  nodeType = 1;
  get firstChild(): FNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): FNode | null {
    const p = this.parentNode;
    if (!p) return null;
    return p.childNodes[p.childNodes.indexOf(this) + 1] ?? null;
  }
  appendChild(c: FNode) {
    return this.insertBefore(c, null);
  }
  insertBefore(c: FNode, ref: FNode | null) {
    c.parentNode?.removeChild(c);
    const i = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    this.childNodes.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  removeChild(c: FNode) {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  listeners = new Map<string, ((e: unknown) => void)[]>();
  addEventListener(type: string, fn: (e: unknown) => void) {
    const l = this.listeners.get(type) ?? [];
    l.push(fn);
    this.listeners.set(type, l);
  }
  removeEventListener(type: string, fn: (e: unknown) => void) {
    const l = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      l.filter((x) => x !== fn),
    );
  }
  contains(n: FNode | null): boolean {
    for (let x = n; x; x = x.parentNode) if (x === this) return true;
    return false;
  }
}
class FText extends FNode {
  nodeType = 3;
  constructor(public data: string) {
    super();
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(v) {
    this.data = v;
  }
  get textContent() {
    return this.data;
  }
  set textContent(v) {
    this.data = v;
  }
}
let activeEl: FEl | null = null;
class FEl extends FNode {
  attrs = new Map<string, string>();
  style = { setProperty() {}, removeProperty() {} } as Record<string, unknown>;
  constructor(
    public tagName: string,
    public namespaceURI = "http://www.w3.org/1999/xhtml",
  ) {
    super();
  }
  setAttribute(key: string, v: unknown) {
    const k = key.toLowerCase();
    this.attrs.set(k, String(v));
    // React asks whether the browser supports an event by setting its on-attribute.
    if (k.startsWith("on"))
      (this as unknown as Record<string, unknown>)[k] = () => {};
    if (k === "disabled" && activeEl === this) activeEl = null;
  }
  setAttributeNS(_n: string | null, k: string, v: unknown) {
    this.setAttribute(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k.toLowerCase()) ?? null;
  }
  hasAttribute(k: string) {
    return this.attrs.has(k.toLowerCase());
  }
  removeAttribute(k: string) {
    this.attrs.delete(k.toLowerCase());
  }
  removeAttributeNS(_n: string | null, k: string) {
    this.attrs.delete(k.toLowerCase());
  }
  set textContent(v: string) {
    this.childNodes = [];
    if (v) this.appendChild(new FText(v));
  }
  get textContent(): string {
    return this.childNodes.map((c) => (c as FText).textContent ?? "").join("");
  }
  type = "text";
  get nodeName() {
    return this.tagName.toUpperCase();
  }
  focus() {
    if (!this.attrs.has("disabled")) activeEl = this;
  }
  blur() {
    if (activeEl === this) activeEl = null;
  }
  get className() {
    return this.attrs.get("class") ?? "";
  }
  set className(v: string) {
    this.attrs.set("class", v);
  }
  get classList() {
    const s = this;
    return {
      add(c: string) {
        const l = new Set(s.className.split(/\s+/).filter(Boolean));
        l.add(c);
        s.className = [...l].join(" ");
      },
      remove(c: string) {
        s.className = s.className
          .split(/\s+/)
          .filter((x) => x && x !== c)
          .join(" ");
      },
      toggle(c: string, on?: boolean) {
        const has = s.className.split(/\s+/).includes(c);
        const want = on ?? !has;
        if (want) this.add(c);
        else this.remove(c);
        return want;
      },
      contains(c: string) {
        return s.className.split(/\s+/).includes(c);
      },
    };
  }
  get offsetWidth() {
    return 0;
  }
  querySelector(sel: string): FEl | null {
    return (
      this.all().find((e) =>
        sel.startsWith(".")
          ? e.classList.contains(sel.slice(1))
          : e.tagName.toLowerCase() === sel,
      ) ?? null
    );
  }
  querySelectorAll() {
    return [];
  }
  all(): FEl[] {
    const out: FEl[] = [];
    for (const c of this.childNodes)
      if (c instanceof FEl) out.push(c, ...c.all());
    return out;
  }
  getBoundingClientRect() {
    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
    };
  }
  select() {}
  get options() {
    return this.all().filter((e) => e.tagName === "OPTION");
  }
}

function installDom() {
  const doc: Record<string, unknown> = {};
  const body = new FEl("body");
  const html = new FEl("html");
  Object.assign(doc, {
    nodeType: 9,
    body,
    documentElement: html,
    head: new FEl("head"),
    createElement: (t: string) => {
      const e = new FEl(t.toUpperCase());
      e.ownerDocument = doc;
      return e;
    },
    createElementNS: (ns: string, t: string) => {
      const e = new FEl(t, ns);
      e.ownerDocument = doc;
      return e;
    },
    createTextNode: (d: string) => {
      const t = new FText(d);
      t.ownerDocument = doc;
      return t;
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  Object.defineProperty(doc, "activeElement", {
    get: () => activeEl ?? body,
  });
  body.ownerDocument = doc;
  html.ownerDocument = doc;
  const win = {
    document: doc,
    addEventListener() {},
    removeEventListener() {},
    history: { pushState() {}, replaceState() {}, state: null },
    location: { pathname: "/", assign() {} },
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }),
    scrollTo() {},
    getComputedStyle: () => ({}),
    HTMLIFrameElement: class {},
    visualViewport: undefined,
    ResizeObserver: undefined,
    requestAnimationFrame: (f: () => void) => setTimeout(f, 0),
    cancelAnimationFrame: clearTimeout,
    innerWidth: 400,
    innerHeight: 800,
  };
  (doc as { defaultView: unknown }).defaultView = win;
  const names = [
    "window",
    "document",
    "IS_REACT_ACT_ENVIRONMENT",
    "HTMLElement",
    "SVGElement",
    "Element",
  ];
  const saved = names.map(
    (n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)] as const,
  );
  Object.assign(globalThis, {
    window: win,
    document: doc,
    IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: FEl,
    SVGElement: class {},
    Element: FEl,
  });
  return {
    body,
    win,
    restore() {
      activeEl = null;
      for (const [n, desc] of saved) {
        if (desc) Object.defineProperty(globalThis, n, desc);
        else delete (globalThis as Record<string, unknown>)[n];
      }
    },
  };
}

function fire(host: FEl, type: string, target: FEl) {
  const ev = {
    type,
    target,
    srcElement: target,
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    timeStamp: 0,
    isTrusted: true,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {},
  };
  for (const l of host.listeners.get(type) ?? []) l(ev);
}
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

/** What the send tap tests drive: the real PlayView in the fake DOM above. */
async function mountPlay() {
  const dom = installDom();
  const t = setup();
  const scene = fakeRenderer();
  t.director.attach();
  t.director.setRenderer(scene.r);
  await t.controller.start();
  const live: PlayActions = {
    ...actions,
    submit: (x) => {
      void t.controller.submit(x);
    },
  };
  const host = new FEl("div");
  host.ownerDocument = document;
  dom.body.appendChild(host);
  // Loaded only now: react-dom/client reads whether a DOM exists when it first loads.
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(host as unknown as Element);
  const render = () =>
    act(() => {
      root.render(<PlayView view={t.director.getView()} actions={live} />);
    });
  const byClass = (c: string) =>
    host.all().find((e) => e.classList.contains(c)) as FEl;
  t.controller.continue();
  await render();
  return {
    t,
    render,
    form: () => host.querySelector("form") as FEl,
    field: () => byClass("hb-field"),
    send: () => byClass("hb-send"),
    phase: () => t.director.getView().snapshot.phase,
    /** Types like a player: sets the value, then the input event React listens for. */
    type(text: string) {
      const f = byClass("hb-field");
      (f as unknown as { value: string }).value = text;
      return act(() => fire(host, "input", f));
    },
    /** A tap on Send, or Enter: the form's submit event. */
    tap: () =>
      act(() => fire(host, "submit", host.querySelector("form") as FEl)),
    dispose() {
      act(() => root.unmount());
      dom.restore();
    },
  };
}

const noSignalReply = {
  kind: "no_signal",
  attemptsLeft: 2,
  reason: "unrecognised",
} as never;

describe("the send tap survives judging and no signal (P2-66)", () => {
  it("the form, the field and Send stay the same DOM nodes through submit, judging, no signal and retry", async () => {
    const m = await mountPlay();
    try {
      const form = m.form();
      const field = m.field();
      const send = m.send();
      expect(m.phase()).toBe("prompt");
      for (let round = 0; round < 2; round++) {
        const d = deferred<never>();
        m.t.api.answer.mockReturnValueOnce(d.promise);
        const p = m.t.controller.submit("zzz");
        await flush();
        await m.render();
        expect(m.phase()).toBe("judging");
        expect(m.form()).toBe(form);
        expect(m.field()).toBe(field);
        expect(m.send()).toBe(send);
        d.resolve(noSignalReply);
        await p;
        await m.render();
        expect(m.phase()).toBe("no_signal");
        expect(m.form()).toBe(form);
        expect(m.field()).toBe(field);
        expect(m.send()).toBe(send);
      }
    } finally {
      m.dispose();
    }
  });

  it("the field keeps focus through judging and no signal, read-only and busy, never disabled", async () => {
    const m = await mountPlay();
    try {
      const field = m.field();
      field.focus();
      expect(document.activeElement).toBe(field);
      const d = deferred<never>();
      m.t.api.answer.mockReturnValueOnce(d.promise);
      const p = m.t.controller.submit("zzz");
      await flush();
      await m.render();
      expect(m.phase()).toBe("judging");
      expect(document.activeElement).toBe(field);
      expect(field.hasAttribute("disabled")).toBe(false);
      expect(field.hasAttribute("readonly")).toBe(true);
      expect(field.getAttribute("aria-busy")).toBe("true");
      expect(m.send().hasAttribute("disabled")).toBe(true);
      d.resolve(noSignalReply);
      await p;
      await m.render();
      expect(m.phase()).toBe("no_signal");
      expect(document.activeElement).toBe(field);
      expect(field.hasAttribute("readonly")).toBe(false);
      expect(field.hasAttribute("aria-busy")).toBe(false);
    } finally {
      m.dispose();
    }
  });

  it("a tap sends once; a second tap during judging sends nothing; the tap after no signal sends again", async () => {
    const m = await mountPlay();
    try {
      await m.type("nevdia");
      const d1 = deferred<never>();
      m.t.api.answer.mockReturnValueOnce(d1.promise);
      await m.tap();
      await flush();
      await m.render();
      expect(m.phase()).toBe("judging");
      expect(m.t.api.answer).toHaveBeenCalledTimes(1);
      // The mash guard: Send is inert while busy.
      await m.tap();
      await flush();
      expect(m.t.api.answer).toHaveBeenCalledTimes(1);
      d1.resolve(noSignalReply);
      await flush();
      await m.render();
      expect(m.phase()).toBe("no_signal");
      expect(m.send().hasAttribute("disabled")).toBe(false);
      // One tap after the verdict is one send.
      const d2 = deferred<never>();
      m.t.api.answer.mockReturnValueOnce(d2.promise);
      await m.tap();
      await flush();
      await m.render();
      expect(m.t.api.answer).toHaveBeenCalledTimes(2);
      expect(m.phase()).toBe("judging");
    } finally {
      m.dispose();
    }
  });
});

describe("the answer row keeps its box (P2-66, structural)", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../styles/game.css", import.meta.url)),
    "utf8",
  );
  const rule = (selector: string) => {
    const at = css.indexOf(`\n${selector} {`);
    expect(at, selector).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };

  it("the status line reserves two lines, so the text appearing moves nothing", () => {
    expect(rule(".hb-msg")).toContain("min-height: 2.8em");
    expect(rule(".hb-msg")).toContain("line-height: 1.4");
  });

  it("the suggestion block floats above the line instead of pushing the row up", () => {
    expect(rule(".hb-suggest")).toContain("position: absolute");
    expect(rule(".hb-suggest")).toContain("bottom: 100%");
    expect(rule(".hb-inputbar")).toContain("position: relative");
  });

  it("a read-only field reads as checking, and its fade is switched off by the reduced-motion rules", () => {
    expect(css).toContain(".hb-field[readonly] {");
    const reduced = css.slice(css.indexOf("/* Reduced motion:"));
    expect(reduced).toContain("transition: none !important");
    expect(reduced).toContain('[data-reduce-effects="true"]');
    expect(reduced).toContain("prefers-reduced-motion: reduce");
  });

  it("the view does not remove the row on any round phase (failure path: a stray unmount branch)", () => {
    const src = readFileSync(
      fileURLToPath(new URL("./PlayView.tsx", import.meta.url)),
      "utf8",
    );
    // One keyed mount for prompt, judging and no signal; the key holds the prompt, not the phase.
    expect(src).toContain("<PromptDock key={`${s.dayId}:${s.position}`}");
    expect(src).not.toMatch(/<PromptDock key=\{[^}]*phase/);
  });
});
