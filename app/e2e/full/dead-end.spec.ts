import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  audioCues,
  beginRound,
  hasTouch,
  openHome,
  SHEET,
  seedState,
  send,
  typeAnswer,
} from "./helpers";

test("a hallucination plays the dead end, then the card", async ({ page }) => {
  // Normal speed: a long pull-out, so the ordering check has a wide window.
  seedState(page, { sessionId: randomUUID(), fastMode: false });
  await openHome(page);
  await beginRound(page, hasTouch());

  // "bananas" is scripted in the fixture judge: a confident hallucination.
  await typeAnswer(page, "bananas", hasTouch());
  await send(page, hasTouch());

  // The reply is in: the dock unmounts for the pull-out. The card must not be
  // up while it plays.
  await expect(page.locator(".hb-field")).toHaveCount(0);
  await expect(page.locator(SHEET)).toHaveCount(0);

  // The dead end itself: the batch's backward pulse fizzles and the dead-end
  // cue fires (the audio log is the dev handle, P1-58).
  await expect
    .poll(() => audioCues(page), { timeout: 30_000 })
    .toContain("deadend");

  // Only then the card, with the hallucination tier.
  const sheet = page.locator(SHEET);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("Hallucination")).toBeVisible();
});
