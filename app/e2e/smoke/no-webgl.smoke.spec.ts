import { chromium, expect, test } from "@playwright/test";
import { expectHookOrder, openLab, playBatch } from "./helpers";

test("with WebGL disabled the tunnel kind reads 2d and the batch still completes", async ({
  browser,
}) => {
  test.skip(
    browser.browserType().name() !== "chromium",
    "the disable flags are Chromium's",
  );
  const fallback = await chromium.launch({
    args: ["--disable-webgl", "--disable-webgl2", "--disable-3d-apis"],
  });
  try {
    const context = await fallback.newContext(test.info().project.use);
    const page = await context.newPage();
    await openLab(page);
    const kind = await page.evaluate(
      () => window.__hebbelLab?.tunnelKind() ?? null,
    );
    expect(kind).toBe("2d");
    const log = await playBatch(page, test.info().project.name === "mobile");
    expectHookOrder(log);
  } finally {
    await fallback.close();
  }
});
