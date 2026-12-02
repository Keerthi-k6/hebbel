import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  activate,
  beginRound,
  continueRound,
  hasTouch,
  openHome,
  openRecap,
  roundHeading,
  SHEET,
  seedState,
  send,
  trackErrors,
  typeAnswer,
  waitCard,
} from "./helpers";

/** One listed answer per prompt, all exact matches, so the round is deterministic. */
const ANSWERS = [
  "Python",
  "Pinecone",
  "MMLU",
  "Nvidia",
  "Llama",
  "Cursor",
  "CUDA",
] as const;

test.describe("a full round of seven prompts", () => {
  test("seven answers, seven cards, then the recap", async ({ page }) => {
    test.setTimeout(240_000);
    const errors = trackErrors(page);
    seedState(page, { sessionId: randomUUID() });
    await openHome(page);
    await beginRound(page, hasTouch());

    for (const [i, answer] of ANSWERS.entries()) {
      const n = i + 1;
      await expect(roundHeading(page, n)).toBeVisible();
      await typeAnswer(page, answer, hasTouch());
      await send(page, hasTouch());
      const sheet = await waitCard(page);
      if (n === 1) {
        // The card names the tier and the matched answer (the fixture day's data).
        await expect(sheet.getByText("Slop")).toBeVisible();
        await expect(sheet.locator(".hb-vans")).toHaveText(/Python/);
      }
      await continueRound(page, hasTouch());
    }

    // The result screen: the score, the pixel charge, the strip, View recap and Home.
    const result = page.locator('[data-screen="result"]');
    await expect(result).toBeVisible();
    await expect(result.getByText("Pixel charge")).toBeVisible();
    await expect(result.getByLabel("Your signal").locator("li")).toHaveCount(7);
    await expect(result.getByRole("button", { name: "Home" })).toBeVisible();
    // View recap opens the recap: the score, the strip and the share section.
    await openRecap(page, hasTouch());
    await expect(page.getByText("Training complete")).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("accessibility smoke checks", () => {
  // Reduced motion means tap only: the verdict waits while the test measures it.
  test.use({ reducedMotion: "reduce" });
  // The checks run in the same run as the round, on a live prompt screen.
  test("the prompt screen has labels, a sane focus order and no clipped text", async ({
    page,
  }) => {
    seedState(page, { sessionId: randomUUID() });
    await openHome(page);
    await beginRound(page, hasTouch());

    // Labels: the answer field is labelled, the controls are named.
    await expect(page.getByLabel("Your answer")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
    await expect(page.locator("summary.hb-drawer-sum")).toHaveText(/Controls/);

    // Focus order: from the field, Tab lands on the Send button next to it.
    // The field holds text first: an empty field disables Send, and a disabled
    // button is correctly skipped in the tab order.
    await typeAnswer(page, "Python", hasTouch());
    await page.locator(".hb-field").focus();
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(
      () => document.activeElement?.className,
    );
    expect(focused).toContain("hb-send");

    // No clipped text: the prompt's lines fit their boxes, and the page does
    // not scroll sideways.
    for (const sel of [".hb-pq", ".hb-kicker"]) {
      const clipped = await page.evaluate((s) => {
        const el = document.querySelector(s);
        return el ? el.scrollWidth - el.clientWidth : -1;
      }, sel);
      expect(clipped).toBeLessThanOrEqual(1);
    }
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(widths.scroll).toBe(widths.viewport);
  });

  test("the result card's text is not clipped", async ({ page }) => {
    seedState(page, { sessionId: randomUUID() });
    await openHome(page);
    await beginRound(page, hasTouch());
    await typeAnswer(page, "Python", hasTouch());
    await send(page, hasTouch());
    const sheet = await waitCard(page);
    const clipped = await sheet.evaluate((el) => {
      const body = el.querySelector(".hb-vbody");
      return body ? body.scrollWidth - body.clientWidth : -1;
    });
    expect(clipped).toBeLessThanOrEqual(1);
  });
});

test.describe("the on-screen keyboard stand-in", () => {
  test("the input and Send stay in view at a 500 pixel viewport", async ({
    page,
  }) => {
    seedState(page, { sessionId: randomUUID() });
    await openHome(page);
    await beginRound(page, hasTouch());
    // An open keyboard eats the bottom of the viewport; 500 pixels stands in
    // for it. The dock must refit so the field and the button stay usable.
    await page.setViewportSize({ width: 390, height: 500 });
    await expect(page.locator(".hb-field")).toBeInViewport();
    await expect(page.locator(".hb-send")).toBeInViewport();
    // And the round still plays from the shrunken viewport.
    await typeAnswer(page, "Python", hasTouch());
    await send(page, hasTouch());
    await expect(page.locator(SHEET)).toBeVisible();
    await activate(page.locator(`${SHEET} .hb-vnext`), hasTouch());
  });
});
