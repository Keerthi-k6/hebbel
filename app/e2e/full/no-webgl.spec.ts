import { randomUUID } from "node:crypto";
import { chromium, expect, test } from "@playwright/test";
import {
  beginRound,
  continueRound,
  hasTouch,
  openHome,
  openRecap,
  roundHeading,
  seedState,
  send,
  tunnelCanvas,
  typeAnswer,
  waitCard,
} from "./helpers";

/** One listed answer per prompt, so the round is deterministic. */
const ANSWERS = [
  "Python",
  "Pinecone",
  "MMLU",
  "Nvidia",
  "Llama",
  "Cursor",
  "CUDA",
] as const;

test("with WebGL disabled the 2D tunnel plays and the round completes", async ({
  browser,
}) => {
  test.skip(
    browser.browserType().name() !== "chromium",
    "the disable flags are Chromium's",
  );
  test.setTimeout(300_000);
  // Normal speed, so the tunnel's showing window is easy to catch.
  const fallback = await chromium.launch({
    args: ["--disable-webgl", "--disable-webgl2", "--disable-3d-apis"],
  });
  try {
    const context = await fallback.newContext(test.info().project.use);
    const page = await context.newPage();
    seedState(page, { sessionId: randomUUID(), fastMode: false });
    await openHome(page);

    // WebGL is really gone: a fresh canvas gets no WebGL context, so the
    // renderer's tunnel can only have taken its 2D backend.
    const contexts = await page.evaluate(() => {
      const c = document.createElement("canvas");
      return {
        gl2: c.getContext("webgl2"),
        gl: c.getContext("webgl"),
      };
    });
    expect(contexts.gl2).toBeNull();
    expect(contexts.gl).toBeNull();

    await beginRound(page, hasTouch());
    await expect(page.locator(".hb-scene canvas")).toHaveCount(2);

    for (const [i, answer] of ANSWERS.entries()) {
      await expect(roundHeading(page, i + 1)).toBeVisible();
      await typeAnswer(page, answer, hasTouch());
      await send(page, hasTouch());
      if (i === 0) {
        // The tunnel canvas shows while the batch plays — the 2D one, since
        // there is no WebGL to be had.
        await expect(tunnelCanvas(page)).toBeVisible({ timeout: 30_000 });
      }
      await waitCard(page);
      await continueRound(page, hasTouch());
    }

    // The round completes: the result screen, then the recap.
    await openRecap(page, hasTouch());
  } finally {
    await fallback.close();
  }
});
