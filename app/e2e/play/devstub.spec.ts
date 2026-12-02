import { expect, test } from "@playwright/test";
import {
  beginRound,
  continueRound,
  openHome,
  openRecap,
  roundHeading,
  seedState,
  send,
  skipOutsidePlay,
  typeAnswer,
  waitCard,
} from "./helpers";

skipOutsidePlay();

test.use({
  viewport: { width: 412, height: 915 },
  hasTouch: true,
  isMobile: true,
});

test.describe("the dev stub judge", () => {
  test("an unlisted answer scores with the dev-stub line for all seven prompts", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    seedState(page);
    await openHome(page);
    await beginRound(page, true);

    // The stub is on with the Worker's dev script (JUDGE_MODE=dev-stub, the
    // fixture chain, no key): any answer the bank cannot match still gets a
    // tier, marked as an estimate. Nothing here is a real judgement.
    for (let n = 1; n <= 7; n++) {
      await expect(roundHeading(page, n)).toBeVisible();
      await typeAnswer(page, "fortranish99", true);
      await send(page, true);
      const sheet = await waitCard(page);
      const text = (await sheet.textContent()) ?? "";
      expect(text, `prompt ${n}: the card carries the dev-stub line`).toContain(
        "Dev stub:",
      );
      expect(
        text,
        `prompt ${n}: the card says the numbers are estimates`,
      ).toContain("estimate");
      await continueRound(page, true);
    }

    // The round closes: seven stub-scored answers reach the result screen, then the recap.
    await openRecap(page, true);
  });
});
