import { expect, test } from "@playwright/test";
import {
  activate,
  audioLog,
  beginRound,
  expectMascotFace,
  geometrySettled,
  openHome,
  readMascotPixels,
  roundHeading,
  seedState,
  send,
  skipOutsidePlay,
  startCyanWatch,
  stopCyanWatch,
  typeAnswer,
  waitCard,
} from "./helpers";

skipOutsidePlay();

test.describe("the mascot at stage 0", () => {
  test.use({
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
  });

  test("a new player's mascot has a face at the overview and on the sheet", async ({
    page,
  }) => {
    // A stage 0 new player is the case under test: 0 points, nothing saved.
    seedState(page, { pointsAllTime: 0, stage: 0 });
    await openHome(page);
    await beginRound(page, true);

    // The overview: the mascot is big enough and reads as a face.
    await geometrySettled(page, (g) => g.box.x1 > g.box.x0);
    expectMascotFace(await readMascotPixels(page), "overview at 412x915");

    // The sheet: the refit shrinks the picture; the mascot must still read.
    await typeAnswer(page, "Haskell", true);
    await send(page, true);
    await waitCard(page);
    await geometrySettled(
      page,
      (g) => g.sheetHeight !== null && g.sheet?.continueRow !== null,
    );
    expectMascotFace(await readMascotPixels(page), "sheet at 412x915");
  });
});

test.describe("growth during the day", () => {
  test.use({
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
  });

  test("the mascot grows once on the answer that crosses the threshold, not again at the epoch end", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // Ten points below the stage 2 threshold (500 B): the first scored answer
    // crosses it, the rest of the day stays far under the next one (2000 B).
    seedState(page, { pointsAllTime: 490, stage: 1 });
    await openHome(page);
    await beginRound(page, true);

    // The drawn head is the stage 3 grid at every stage (D-090), so a growth
    // shows as the renderer's cyan stage-rise flash, not as a size change.
    // The crossing answer is a listed baseline one (Go, 20 points): its tier
    // colour is green, so the only cyan on screen is the flash itself — the
    // emergent tier's colour is the same cyan and would mask it. The flash
    // belongs to this answer: it plays as the card opens, after the pull-out,
    // and the watch runs until well after the card is up.
    await startCyanWatch(page);
    await typeAnswer(page, "Go", true);
    await send(page, true);
    await waitCard(page);
    await page.waitForTimeout(2_000);
    const growth = await stopCyanWatch(page);
    expect(
      growth.samples,
      "the watcher sampled the batch",
    ).toBeGreaterThanOrEqual(10);
    expect(
      growth.max,
      "the mascot grew on that answer, before its card",
    ).toBeGreaterThanOrEqual(0.3);

    // The rest of the day in low tiers: no second crossing, no frontier chord.
    const lowAnswers = [
      "Pinecone",
      "MMLU",
      "Nvidia",
      "Llama",
      "Cursor",
      "CUDA",
    ];
    for (const [i, answer] of lowAnswers.entries()) {
      await activate(page.locator(".hb-verdict .hb-vnext"), true);
      await expect(roundHeading(page, i + 2)).toBeVisible();
      await typeAnswer(page, answer, true);
      await send(page, true);
      await waitCard(page);
    }

    // The epoch end celebrates a growth only when the day has not shown it
    // already: no second stage rise (no cyan flash) and no frontier chord with
    // a second happy voice after the last card.
    await startCyanWatch(page);
    await activate(page.locator(".hb-verdict .hb-vnext"), true);
    // The celebration plays under the result screen; the recap then opens quietly.
    await expect(page.locator('[data-screen="result"]')).toBeVisible();
    await page.waitForTimeout(2_500);
    const end = await stopCyanWatch(page);
    expect(end.max, "no second growth at the epoch end").toBeLessThan(0.05);

    const log = await audioLog(page);
    expect(
      log.filter((e) => e.name === "chord"),
      "seven scored answers, no epoch-end growth chord",
    ).toHaveLength(7);
    // Every arrival voiced meh (slop and baseline moods): a second happy or
    // smug voice would be the epoch end celebrating the growth again.
    expect(
      log.filter((e) => e.kind === "voice" && e.name === "meh"),
      "one mood voice per scored answer",
    ).toHaveLength(7);
    expect(
      log.filter(
        (e) => e.kind === "voice" && (e.name === "happy" || e.name === "smug"),
      ),
      "no epoch-end celebration voice",
    ).toHaveLength(0);
  });
});
