import { expect, test } from "@playwright/test";
import {
  beginRound,
  expectSettledGeometry,
  noHorizontalScroll,
  openHome,
  seedState,
  skipOutsidePlay,
  trackProblems,
} from "./helpers";

skipOutsidePlay();

/**
 * The owner's sizes (P1-60, from P1-56's list): the network fills the free
 * area like the demos at every one of them, on the intro and on the first
 * prompt, with no sideways scroll, no console error and no failed request.
 * The phone sizes run as touch screens, the desktop sizes as a mouse.
 */
const SIZES = [
  { width: 360, height: 640, touch: true, mobile: true },
  { width: 390, height: 844, touch: true, mobile: true },
  { width: 412, height: 915, touch: true, mobile: true },
  // The owner's third phone size (D-117 bug B-08).
  { width: 430, height: 932, touch: true, mobile: true },
  { width: 450, height: 980, touch: true, mobile: true },
  { width: 1024, height: 768, touch: false, mobile: false },
  { width: 1280, height: 720, touch: false, mobile: false },
  { width: 1440, height: 900, touch: false, mobile: false },
  { width: 1920, height: 1080, touch: false, mobile: false },
  { width: 1920, height: 600, touch: false, mobile: false },
  { width: 2576, height: 801, touch: false, mobile: false },
] as const;

for (const size of SIZES) {
  test.describe(`size ${size.width} by ${size.height}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      hasTouch: size.touch,
      isMobile: size.mobile,
    });

    test(`the intro and the first prompt fit their free area`, async ({
      page,
    }, testInfo) => {
      const problems = trackProblems(page);
      seedState(page);
      await openHome(page);

      // Intro: the scene is up, the board fits, the page does not scroll.
      await expectSettledGeometry(
        page,
        `intro at ${size.width}x${size.height}`,
      );
      expect(await noHorizontalScroll(page)).toBe(true);
      await testInfo.attach(`intro-${size.width}x${size.height}.jpg`, {
        body: await page.screenshot({ type: "jpeg", quality: 70 }),
        contentType: "image/jpeg",
      });

      // First prompt: the dock is at its tallest here, the hardest fit.
      await beginRound(page, size.touch);
      await expectSettledGeometry(
        page,
        `prompt at ${size.width}x${size.height}`,
      );
      expect(await noHorizontalScroll(page)).toBe(true);
      await testInfo.attach(`prompt-${size.width}x${size.height}.jpg`, {
        body: await page.screenshot({ type: "jpeg", quality: 70 }),
        contentType: "image/jpeg",
      });

      expect(
        problems,
        "no console error, page error or failed request",
      ).toEqual([]);
    });
  });
}

test.describe("the on-screen keyboard stand-in", () => {
  test.use({
    viewport: { width: 412, height: 520 },
    hasTouch: true,
    isMobile: true,
  });

  test("the input row and Send stay visible and the network stays inside", async ({
    page,
  }) => {
    seedState(page);
    await openHome(page);
    await beginRound(page, true);

    // A stated stand-in for the real keyboard: the viewport loses its bottom.
    await page.setViewportSize({ width: 412, height: 520 });
    await expect(page.locator(".hb-field")).toBeInViewport();
    await expect(page.locator(".hb-send")).toBeInViewport();
    await expectSettledGeometry(page, "keyboard open at 412x520");
  });
});
