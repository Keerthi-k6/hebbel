import { randomUUID } from "node:crypto";
import { encodeChallenge } from "@hebbel/game-core";
import { expect, test } from "@playwright/test";
import {
  beginRound,
  continueRound,
  hasTouch,
  openRecap,
  roundHeading,
  seedState,
  send,
  trackErrors,
  typeAnswer,
  waitCard,
} from "./helpers";

/** One listed answer per prompt, all rarer than the challenger's slop. */
const ANSWERS = [
  "Haskell",
  "LanceDB",
  "GPQA",
  "Cerebras",
  "OLMo",
  "Zed",
  "Kokkos",
] as const;

test("a challenge link shows the challenger's strip and compares at the end", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = trackErrors(page);
  // The challenger played the fixture day and answered slop on every prompt.
  const fragment = encodeChallenge("2026-12-01", [
    "slop",
    "slop",
    "slop",
    "slop",
    "slop",
    "slop",
    "slop",
  ]);
  seedState(page, { sessionId: randomUUID() });
  await page.goto(`/${fragment}`);

  // The recipient screen, on the title: the challenger's points and strip.
  await expect(
    page.getByText("A friend scored 35. Can you beat it?"),
  ).toBeVisible();
  const strip = page.getByLabel("The challenger's seven tiers");
  await expect(strip).toBeVisible();
  await expect(strip.locator("li")).toHaveCount(7);

  // The round plays out against the same seven prompts.
  await beginRound(page, hasTouch());
  for (const [i, answer] of ANSWERS.entries()) {
    await expect(roundHeading(page, i + 1)).toBeVisible();
    await typeAnswer(page, answer, hasTouch());
    await send(page, hasTouch());
    await waitCard(page);
    await continueRound(page, hasTouch());
  }

  // The result screen comes first; the recap compares: a rarer run beats the challenger's 35.
  await openRecap(page, hasTouch());
  const compare = page.getByLabel("Challenge result");
  await expect(compare).toBeVisible();
  await expect(compare.getByText(/You beat the challenge/)).toBeVisible();
  await expect(
    compare.getByLabel("The challenger's seven tiers"),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
