import { expect, test } from "@playwright/test";
import {
  activate,
  beginRound,
  expectSettledGeometry,
  openHome,
  roundHeading,
  STATUS_BAR,
  seedState,
  send,
  skipOutsidePlay,
  timerSeconds,
  typeAnswer,
} from "./helpers";

skipOutsidePlay();

test.use({
  viewport: { width: 412, height: 915 },
  hasTouch: true,
  isMobile: true,
});

/** The outage reply the Worker sends when every provider fails (P1-54). */
const OUTAGE = {
  kind: "no_signal",
  attemptsLeft: 3,
  reason: "judge_unavailable",
} as const;

test.describe("the judge is down", () => {
  test("ten attempts never trap the player, the timer voids the prompt, and the replay works", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    seedState(page);
    await openHome(page);
    await beginRound(page, true);

    // The outage is forced at the network edge, exactly as in the full-round
    // suite: a valid no_signal body with the outage reason. No game file changes.
    const timeouts: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/timeout")) timeouts.push(r.url());
    });
    await page.route("**/api/v1/answer", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(OUTAGE),
      }),
    );

    const restingPanel = async (attempt: number) => {
      await expect(
        page.getByText("The judge is resting."),
        `attempt ${attempt}: the outage panel shows`,
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Try a different answer" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
      await expect(
        page.locator(".hb-field"),
        "the field stays editable",
      ).toBeEnabled();
    };

    // Attempt 1: a send. Attempts 2 to 10 alternate Retry and a different answer.
    await typeAnswer(page, "Python", true);
    await send(page, true);
    await restingPanel(1);
    for (let attempt = 2; attempt <= 10; attempt++) {
      if (attempt % 2 === 0) {
        await page.getByRole("button", { name: "Retry" }).click();
      } else {
        await page
          .getByRole("button", { name: "Try a different answer" })
          .click();
        await typeAnswer(page, `Ruby${attempt}`, true);
        await send(page, true);
      }
      await restingPanel(attempt);
    }

    // The countdown never stopped: it is still running down towards the void.
    const first = await timerSeconds(page);
    expect(first, "the timer is on screen").not.toBeNull();
    await page.waitForTimeout(2_000);
    const second = await timerSeconds(page);
    expect(second, "the countdown keeps moving").toBeLessThan(first ?? 0);

    // The state before the void, for the unchanged check.
    const hudBefore = await page.locator(STATUS_BAR).boundingBox();

    // The clock passes 25 seconds: the prompt is voided, no timeout is sent.
    await expect(
      page.getByText("Prompt voided"),
      "the voided panel appears",
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      page.getByText(
        "The judge was down the whole time, so this one does not count.",
      ),
    ).toBeVisible();
    expect(timeouts, "no timeout was sent").toEqual([]);

    const hudAfter = await page.locator(STATUS_BAR).boundingBox();
    expect(
      Math.abs((hudAfter?.y ?? 0) - (hudBefore?.y ?? 0)),
      "the status bar stays put",
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs((hudAfter?.height ?? 0) - (hudBefore?.height ?? 0)),
      "the status bar keeps its size",
    ).toBeLessThanOrEqual(2);
    await expectSettledGeometry(page, "network after the void");

    // The way out: the same prompt, a fresh timer, full attempts.
    await page.getByRole("button", { name: "Try this prompt again" }).click();
    await expect(roundHeading(page, 1)).toBeVisible();
    await expect(page.locator(".hb-field")).toBeVisible();
    const fresh = await timerSeconds(page);
    expect(fresh, "a fresh timer").toBeGreaterThanOrEqual(24);

    // The judge is still down: sending again gets the outage reply, and the
    // replayed prompt voids again, with no limit and no penalty (P1-54).
    await typeAnswer(page, "Ruby", true);
    await send(page, true);
    await restingPanel("replay");
    await expect(
      page.getByText("Prompt voided"),
      "the replayed prompt voids again",
    ).toBeVisible({ timeout: 60_000 });
    expect(timeouts, "still no timeout was sent").toEqual([]);

    // A reload on the voided panel comes back through the title (the app's
    // resume flow, as in the full-round suite's reload check) and resumes the
    // same prompt with a fresh timer: the void stored nothing, and the day is
    // still on this prompt.
    await page.reload();
    await activate(
      page.getByRole("button", { name: /Begin training|Resume/ }),
      true,
    );
    await expect(roundHeading(page, 1)).toBeVisible();
    await expect(page.locator(".hb-field")).toBeVisible();
    const afterReload = await timerSeconds(page);
    expect(
      afterReload,
      "a fresh timer after the reload",
    ).toBeGreaterThanOrEqual(24);
  });
});
