import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  beginRound,
  expectNoTunnel,
  hasTouch,
  openHome,
  roundHeading,
  seedState,
} from "./helpers";

test("a timeout shows the signal-lost card and plays no tunnel", async ({
  page,
}) => {
  // The prompt's clock is the day's 25 seconds; nothing is typed.
  test.setTimeout(120_000);
  seedState(page, { sessionId: randomUUID() });
  await openHome(page);
  await beginRound(page, hasTouch());
  await expect(roundHeading(page, 1)).toBeVisible();

  // The clock runs down while the player hesitates. The dock (and its timer
  // with it) unmounts the moment the timeout lands, so the wait goes to the
  // card, not to a timer label.
  await expect(page.getByLabel(/seconds left/)).toBeVisible();
  const sheet = page.locator(".hb-reveal.hb-sheet");
  await expect(sheet).toBeVisible({ timeout: 40_000 });
  await expect(sheet.getByText("Signal lost")).toBeVisible();
  await expectNoTunnel(page);
});
