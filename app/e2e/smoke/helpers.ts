import { expect, type Locator, type Page } from "@playwright/test";

/** The dev lab page (P1-47). Fixtures only: no API, no answers. */
export const LAB_PATH = "/dev/lab";

/** The handle the dev lab installs on the window for tools like these tests. */
interface LabHandle {
  playBatch(): Promise<boolean>;
  hookLog(): string[];
  tunnelKind(): string | null;
}

declare global {
  interface Window {
    __hebbelLab?: LabHandle;
  }
}

/** The three batch hooks, in the order the contract fixes. */
export const HOOK_ORDER = [
  "onRouteLaid",
  "onSignalArrived",
  "onBackwardDone",
] as const;

/** Opens the lab and waits for the scene and the window handle. */
export async function openLab(page: Page): Promise<void> {
  await page.goto(LAB_PATH);
  await expect(page.locator(".hb-scene canvas").first()).toBeVisible();
  await page.waitForFunction(() => Boolean(window.__hebbelLab));
}

/**
 * Collects console errors and page errors. The browser's own favicon request may 404
 * (the site ships favicon.svg, not favicon.ico); the task allows exactly that.
 */
export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (/favicon/i.test(message.text())) return;
    if (/favicon/i.test(message.location()?.url ?? "")) return;
    errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

/** Activates a control with a real touch when the project has touch, a click otherwise. */
export async function activate(
  locator: Locator,
  touch: boolean,
): Promise<void> {
  if (touch) await locator.tap();
  else await locator.click();
}

/**
 * Opens the lab drawer and plays one batch from the Play batch button. Returns the
 * hook log, which ends with the controller's own "order ok" line when the batch ran.
 */
export async function playBatch(page: Page, touch: boolean): Promise<string[]> {
  await activate(page.getByRole("button", { name: "Lab", exact: true }), touch);
  // Fast mode halves the animation; the hooks fire in the same order either way.
  await page
    .locator(".lab-panel")
    .getByRole("checkbox", { name: "Fast mode" })
    .check();
  await activate(page.getByRole("button", { name: "Play batch" }), touch);
  await expect
    .poll(() => page.evaluate(() => window.__hebbelLab?.hookLog() ?? []), {
      timeout: 60_000,
    })
    .toContain("playBatch resolved, order ok");
  return page.evaluate(() => window.__hebbelLab?.hookLog() ?? []);
}

/** Asserts the log starts with the three hooks in the contract's order. */
export function expectHookOrder(log: string[]): void {
  expect(log.slice(0, 3)).toEqual([...HOOK_ORDER]);
}

/** A vertical touch swipe over the scene, sent as native touch input so the page scrolls. */
export async function swipeUpOverScene(page: Page): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("the project must set a viewport");
  const x = Math.round(viewport.width / 2);
  const session = await page.context().newCDPSession(page);
  const at = (y: number) => [{ x, y }];
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: at(Math.round(viewport.height * 0.6)),
  });
  for (const fraction of [0.52, 0.44, 0.36, 0.28]) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: at(Math.round(viewport.height * fraction)),
    });
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

/** Interactive elements whose box is smaller than 44 by 44 pixels, described for the report. */
export async function controlsUnder44(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const min = 44;
    const bad: string[] = [];
    const counted = new Set<Element>();
    const nameOf = (el: Element) => {
      const label = (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .slice(0, 24);
      const cls =
        el instanceof HTMLElement && el.className
          ? `.${el.className.split(" ")[0]}`
          : "";
      return `${el.tagName.toLowerCase()}${cls} "${label}"`;
    };
    const elements = document.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, summary",
    );
    for (const el of elements) {
      // A checkbox's tap target is the label row that wraps it, not the 22 px box.
      const target =
        el instanceof HTMLInputElement &&
        (el.type === "checkbox" || el.type === "radio")
          ? (el.closest("label") ?? el)
          : el;
      if (counted.has(target)) continue;
      counted.add(target);
      const style = getComputedStyle(target);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (rect.width < min || rect.height < min) {
        bad.push(
          `${nameOf(target)} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
        );
      }
    }
    return bad;
  });
}
