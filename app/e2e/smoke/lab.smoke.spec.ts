import { expect, test } from "@playwright/test";
import {
  activate,
  controlsUnder44,
  expectHookOrder,
  openLab,
  playBatch,
  swipeUpOverScene,
  trackErrors,
} from "./helpers";

/** True in the mobile project, whose taps are real touch input. */
function hasTouch(): boolean {
  return test.info().project.name === "mobile";
}

test.describe("the dev lab smoke checks", () => {
  test("loads with no console error beyond a missing favicon", async ({
    page,
  }) => {
    const errors = trackErrors(page);
    await openLab(page);
    expect(errors).toEqual([]);
  });

  test("has no horizontal scroll", async ({ page }) => {
    await openLab(page);
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(widths.scroll).toBe(widths.viewport);
  });

  test("the scene canvas fills the viewport", async ({ page }) => {
    await openLab(page);
    const box = await page.locator(".hb-scene canvas").first().boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (!box || !viewport) throw new Error("unreachable after the asserts");
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.y).toBeLessThanOrEqual(1);
    expect(box.width).toBeGreaterThanOrEqual(viewport.width - 1);
    expect(box.height).toBeGreaterThanOrEqual(viewport.height - 1);
  });

  test("Play batch runs a batch and the hooks fire in order", async ({
    page,
  }) => {
    await openLab(page);
    const log = await playBatch(page, hasTouch());
    expectHookOrder(log);
  });

  test("a vertical swipe over the scene scrolls the page", async ({ page }) => {
    test.skip(!hasTouch(), "a swipe needs touch");
    await openLab(page);
    await swipeUpOverScene(page);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(0);
  });

  test("every interactive control is at least 44 by 44", async ({ page }) => {
    await openLab(page);
    expect(await controlsUnder44(page)).toEqual([]);
    // The game controls first: from the top, the gallery below the fold cannot
    // intercept the click on their summary.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator("summary.hb-drawer-sum").click();
    expect(await controlsUnder44(page)).toEqual([]);
    // Then the lab drawer, which holds the rest of the controls.
    await activate(
      page.getByRole("button", { name: "Lab", exact: true }),
      hasTouch(),
    );
    expect(await controlsUnder44(page)).toEqual([]);
  });
});
