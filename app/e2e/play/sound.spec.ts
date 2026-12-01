import { expect, test } from "@playwright/test";
import {
  activate,
  audioLog,
  audioReady,
  beginRound,
  continueRound,
  openHome,
  roundHeading,
  seedState,
  send,
  skipOutsidePlay,
  speakerButton,
  typeAnswer,
  waitCard,
} from "./helpers";

skipOutsidePlay();

test.use({
  viewport: { width: 412, height: 915 },
  hasTouch: true,
  isMobile: true,
});

/** The moods the tier map voices at an arrival (director.ts TIER_MOOD). */
const ARRIVAL_MOODS = ["meh", "happy", "smug", "dizzy"] as const;

test.describe("the sound wiring", () => {
  test("a fresh profile has sound on, nothing plays before the first tap, and a scored answer cues the batch in order", async ({
    page,
  }) => {
    seedState(page);
    await openHome(page);

    // Sound on by default (D-048), and the log has no played event before any tap.
    await expect(speakerButton(page)).toHaveAttribute("aria-label", "Sound on");
    const before = await audioLog(page);
    expect(
      before.filter((e) => e.played),
      "no cue played before the first tap",
    ).toEqual([]);

    // The first tap (Start) unlocks the audio and plays the first prompt's voice.
    await activate(
      page.getByRole("button", { name: /Begin training|Resume/ }),
      true,
    );
    await expect(page.locator(".hb-field")).toBeVisible();
    expect(await audioReady(page), "the audio context runs after the tap").toBe(
      true,
    );

    // A scored answer: the neuron notes, then whoosh, boing, chord and a mood voice.
    await typeAnswer(page, "Python", true);
    await send(page, true);
    await waitCard(page);
    await page.waitForTimeout(1_500);

    const log = await audioLog(page);
    const firstOf = (name: string) => log.findIndex((e) => e.name === name);
    const whoosh = firstOf("whoosh");
    const boing = firstOf("boing");
    const chord = firstOf("chord");
    expect(whoosh, "the whoosh is cued").toBeGreaterThanOrEqual(0);
    expect(boing, "the boing is cued").toBeGreaterThan(whoosh);
    expect(chord, "the chord is cued").toBeGreaterThan(boing);

    const notes = log.filter((e, i) => e.name === "neuron" && i < whoosh);
    expect(
      notes.length,
      "one neuron note per lit layer before the whoosh",
    ).toBeGreaterThanOrEqual(5);

    const moodVoice = log.findIndex(
      (e) =>
        e.kind === "voice" &&
        log.indexOf(e) > whoosh &&
        (ARRIVAL_MOODS as readonly string[]).includes(e.name),
    );
    expect(moodVoice, "a mood voice follows the whoosh").toBeGreaterThanOrEqual(
      0,
    );

    // `played` only where the browser's audio context is running.
    if (await audioReady(page)) {
      expect(log[whoosh]?.played, "the whoosh played").toBe(true);
      expect(log[chord]?.played, "the chord played").toBe(true);
      expect(log[moodVoice]?.played, "the mood voice played").toBe(true);
    }
  });

  test("switching sound off with the speaker button stops further cues", async ({
    page,
  }) => {
    seedState(page);
    await openHome(page);
    await beginRound(page, true);
    await typeAnswer(page, "Python", true);
    await send(page, true);
    await waitCard(page);

    await activate(speakerButton(page), true);
    await expect(speakerButton(page)).toHaveAttribute(
      "aria-label",
      "Sound off",
    );
    const atCut = (await audioLog(page)).length;

    await continueRound(page, true);
    await expect(roundHeading(page, 2)).toBeVisible();
    await typeAnswer(page, "JavaScript", true);
    await send(page, true);
    await waitCard(page);
    await page.waitForTimeout(1_500);

    const log = await audioLog(page);
    const after = log.slice(atCut);
    expect(after.length, "the muted round still cued (logged)").toBeGreaterThan(
      0,
    );
    expect(
      after.filter((e) => e.played),
      "nothing played after the switch",
    ).toEqual([]);
    // Every cue was skipped: off, or rate-limited before the off check (the
    // voice path rate-limits first). Nothing reached the engine.
    expect(
      after.filter((e) => !e.skipped),
      "no cue ran unmuted",
    ).toEqual([]);
  });

  test("a saved state with sound off stays off", async ({ page }) => {
    seedState(page, { sound: false });
    await openHome(page);
    await expect(speakerButton(page)).toHaveAttribute(
      "aria-label",
      "Sound off",
    );
    await beginRound(page, true);
    await typeAnswer(page, "Python", true);
    await send(page, true);
    await waitCard(page);
    await page.waitForTimeout(1_500);

    const log = await audioLog(page);
    expect(
      log.filter((e) => e.played),
      "nothing played with sound saved off",
    ).toEqual([]);
  });
});
