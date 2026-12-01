import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  activate,
  beginRound,
  continueRound,
  hasTouch,
  openHome,
  roundHeading,
  seedState,
  send,
  typeAnswer,
  waitCard,
} from "./helpers";

test("a reload mid-round resumes at the next prompt", async ({ page }) => {
  seedState(page, { sessionId: randomUUID() });
  await openHome(page);
  await beginRound(page, hasTouch());

  // Prompt 1 is answered and left behind; prompt 2 is on screen when the
  // player reloads.
  await typeAnswer(page, "Python", hasTouch());
  await send(page, hasTouch());
  await waitCard(page);
  await continueRound(page, hasTouch());
  await expect(roundHeading(page, 2)).toBeVisible();

  await page.reload();

  // The title comes back with Resume: the run was under way.
  const resume = page.getByRole("button", { name: "Resume" });
  await expect(resume).toBeVisible();
  await activate(resume, hasTouch());

  // The same prompt returns, with a fresh clock.
  await expect(roundHeading(page, 2)).toBeVisible();
  await expect(page.locator(".hb-field")).toBeVisible();
  await expect(page.locator(".hb-field")).toBeEnabled();
  await expect(page.getByLabel(/seconds left/)).toBeVisible();
  await expect(page.getByLabel("Time is up")).toHaveCount(0);
});
