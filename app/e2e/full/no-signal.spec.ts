import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  beginRound,
  expectNoTunnel,
  hasTouch,
  openHome,
  seedState,
  send,
  typeAnswer,
  waitCard,
} from "./helpers";

test("a no_signal reply says its line, plays nothing, and a retry scores", async ({
  page,
}) => {
  seedState(page, { sessionId: randomUUID() });
  await openHome(page);
  await beginRound(page, hasTouch());

  // "asdfgh" is scripted in the fixture judge: unclear, so the policy layer
  // answers no_signal with low confidence.
  await typeAnswer(page, "asdfgh", hasTouch());
  await send(page, hasTouch());

  // The exact line, in the field's status region.
  await expect(page.locator(".hb-msg")).toHaveText("no signal. try again");

  // Nothing plays: no tunnel, no whoosh, while the prompt waits.
  await expectNoTunnel(page);

  // The player retries and scores. The field kept the old text; fill replaces it.
  await page.locator(".hb-field").fill("Python");
  await send(page, hasTouch());
  const sheet = await waitCard(page);
  await expect(sheet.getByText("Slop")).toBeVisible();
});
