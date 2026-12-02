import { expect, test } from "@playwright/test";
import {
  activate,
  beginRound,
  expectSettledGeometry,
  geometryFailures,
  openHome,
  playGeometry,
  SHEET,
  STATUS_BAR,
  seedState,
  send,
  skipOutsidePlay,
  typeAnswer,
  waitCard,
} from "./helpers";

skipOutsidePlay();

/**
 * The result sheet at the phone sizes (P1-60): full width, never over the
 * status bar, the network still visible above it, and Continue tall enough to
 * tap and inside the viewport. The height budget is the shipped cap, the
 * `calc(6dvh + 248px)` rule that D-089 item 6 and D-093 bug 2 sized for the
 * worst-case rarity line; P1-56's 30 and 36 percent estimates predate that
 * decision and no longer hold (the discrepancy is reported to the owner).
 */
const PHONE_SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 450, height: 980 },
] as const;

for (const size of PHONE_SIZES) {
  test.describe(`sheet at ${size.width} by ${size.height}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      hasTouch: true,
      isMobile: true,
      // Reduced motion means tap only: the verdict waits while the test measures it.
      reducedMotion: "reduce",
    });

    test(`the sheet stays small and leaves the network visible`, async ({
      page,
    }) => {
      seedState(page);
      await openHome(page);
      await beginRound(page, true);

      // A listed answer, so the card is the real scoring path.
      await typeAnswer(page, "Haskell", true);
      await send(page, true);
      const sheet = await waitCard(page);

      // The dock's new inset eases in for about 250 ms and the refit lags it;
      // poll until the sheet is up and the layout has settled under it.
      const maxH = 0.06 * size.height + 248 + 2;
      const hudHeight =
        (await page.locator(STATUS_BAR).boundingBox())?.height ?? 0;
      let g = await playGeometry(page);
      await expect
        .poll(
          async () => {
            g = await playGeometry(page);
            const sheetOk =
              g.sheetHeight !== null &&
              g.sheet?.continueRow !== null &&
              (g.sheetHeight ?? 0) <= maxH &&
              (g.sheet?.content?.y ?? 0) >= hudHeight - 1 &&
              (g.box.y1 ?? 0) <= (g.sheet?.content?.y ?? 0) + 4;
            return sheetOk && geometryFailures(g, "sheet").length === 0;
          },
          { intervals: [100, 250, 250, 500] },
        )
        .toBe(true);

      const sheetBox = g.sheet?.content;
      const continueBox = g.sheet?.continueRow;
      expect(sheetBox, "the handle reports the sheet").not.toBeNull();
      expect(continueBox, "the handle reports Continue").not.toBeNull();

      expect(
        g.sheetHeight,
        `sheet within the shipped cap of ${Math.round(maxH)} px`,
      ).toBeLessThanOrEqual(maxH);

      // Full width minus the safe-area padding: in the browser the dock's 8 px
      // side insets stand in for it (game.css, the dock's own margin).
      expect(sheetBox?.width, "the sheet is full width").toBeGreaterThanOrEqual(
        size.width - 18,
      );

      const hud = await page.locator(STATUS_BAR).boundingBox();
      expect(hud, "the status bar is on screen").not.toBeNull();
      expect(
        sheetBox?.y,
        "the sheet never covers the status bar",
      ).toBeGreaterThanOrEqual((hud?.y ?? 0) + (hud?.height ?? 0) - 1);

      expect(
        g.box.y1,
        "the network is visible above the sheet",
      ).toBeLessThanOrEqual((sheetBox?.y ?? 0) + 4);

      expect(
        continueBox?.height,
        "Continue is at least 44 px tall",
      ).toBeGreaterThanOrEqual(44);
      expect(
        (continueBox?.y ?? 0) + (continueBox?.height ?? 0),
        "Continue is inside the viewport",
      ).toBeLessThanOrEqual(size.height + 1);
      expect(
        continueBox?.y,
        "Continue is inside the viewport",
      ).toBeGreaterThanOrEqual(-1);

      // The sheet still works: Continue moves on, and the fit rule holds again
      // once the dock is back to the prompt.
      await activate(sheet.locator(".hb-vnext"), true);
      await expect(page.locator(".hb-field")).toBeVisible();
      await expectSettledGeometry(page, "prompt after the sheet");
      await expect(page.locator(SHEET)).toHaveCount(0);
    });
  });
}
