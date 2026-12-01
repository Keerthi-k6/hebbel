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

test("a judge outage offers the way forward and a retry scores", async ({
  page,
}) => {
  seedState(page, { sessionId: randomUUID() });
  await openHome(page);
  await beginRound(page, hasTouch());

  // The fixture judge's script cannot produce judge_unavailable (that reason
  // is the chain's own, for a provider failure), so the reply is forced at the
  // network edge: a valid no_signal body with the outage reason, exactly what
  // the Worker sends when every provider fails. No game file changes.
  await page.route("**/api/v1/answer", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        kind: "no_signal",
        attemptsLeft: 3,
        reason: "judge_unavailable",
      }),
    }),
  );

  await typeAnswer(page, "Python", hasTouch());
  await send(page, hasTouch());

  // The controller's way forward: the judge-resting hold, the field stays
  // editable, and both answers are offered.
  await expect(page.getByText("The judge is resting.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try a different answer" }),
  ).toBeVisible();
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect(page.locator(".hb-field")).toBeEnabled();
  await expectNoTunnel(page);

  // The judge answers again (the interception is lifted) and the retry scores.
  // The retry goes through the keyboard: the dock's bare buttons are click-through
  // (the dock sets pointer-events: none and only .hb-glass re-enables it), which is
  // a game bug outside this task's files, reported with the task.
  await page.unroute("**/api/v1/answer");
  await retry.focus();
  await page.keyboard.press("Enter");
  const sheet = await waitCard(page);
  await expect(sheet.getByText("Slop")).toBeVisible();
});
