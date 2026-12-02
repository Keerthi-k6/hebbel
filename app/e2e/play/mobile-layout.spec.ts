import { expect, test } from "@playwright/test";
import { noHorizontalScroll, openHome, skipOutsidePlay } from "./helpers";

skipOutsidePlay();

/**
 * The phone pass (D-117 bugs B-04 to B-08): the owner's sizes are 360, 390 and
 * 430 px wide on a phone and 1280 and 1440 px wide on a laptop. The play
 * geometry suite owns the in-run fit at its own size list (430 included); this
 * spec owns the page around the game: the title screen's header and actions,
 * the grey note against the mascot, the signal cards' text containment, and
 * the dock never over content.
 */
const WIDTHS = [
  { width: 360, height: 740, touch: true },
  { width: 390, height: 844, touch: true },
  { width: 430, height: 932, touch: true },
  { width: 1280, height: 720, touch: false },
  { width: 1440, height: 900, touch: false },
] as const;

const PHONE = "(max-width: 680px)";

for (const size of WIDTHS) {
  test.describe(`layout at ${size.width} by ${size.height}`, () => {
    test.use({
      viewport: { width: size.width, height: size.height },
      hasTouch: size.touch,
      isMobile: size.touch,
    });

    test("the header, the actions and the note read clean (B-04, B-05)", async ({
      page,
    }) => {
      await openHome(page);
      expect(await noHorizontalScroll(page)).toBe(true);

      // Header: the brand and the nav's three keys each sit on one aligned
      // row (equal centres), whatever wrapped where.
      const rows = await page.evaluate(() => {
        const centres = (els: Element[]) =>
          els.map((el) => {
            const b = el.getBoundingClientRect();
            return {
              top: b.top,
              bottom: b.bottom,
              mid: (b.top + b.bottom) / 2,
            };
          });
        const brand = document.querySelector(".hb-brand");
        // Direct keys only: the menu dialog's own links live inside the nav
        // too and must not count into the bar's row.
        const navKeys = [
          ...document.querySelectorAll(
            ".hb-sitenav > a, .hb-sitenav .hb-menukey",
          ),
        ];
        const nav = centres(navKeys);
        const misaligned = nav.some(
          (r) => Math.abs(r.mid - (nav[0]?.mid ?? 0)) > 2,
        );
        const brandRow = brand ? centres([brand])[0] : null;
        return {
          misaligned,
          navOnOneRow: new Set(nav.map((r) => Math.round(r.mid))).size === 1,
          // The brand either shares the bar's single row (laptop) or sits on
          // its own row beside the nav's (phone): never a ragged in-between.
          brandClearOfNav:
            brandRow === null ||
            nav.length === 0 ||
            Math.abs(brandRow.mid - (nav[0]?.mid ?? 0)) <= 2 ||
            nav.every((r) => r.top >= brandRow.bottom - 2) ||
            nav.every((r) => r.bottom <= brandRow.top + 2),
        };
      });
      expect(rows.misaligned, "nav keys share one row centre").toBe(false);
      expect(rows.navOnOneRow, "the nav keys sit on one row").toBe(true);
      expect(rows.brandClearOfNav, "the brand row clears the nav row").toBe(
        true,
      );

      // Actions: on a phone the three stack as one aligned column; on a
      // laptop they may share a row, but their boxes never overlap.
      const actions = await page.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll(
            ".hb-titleactions .hb-titleprimary, .hb-titleactions .hb-titleplain",
          ),
        ].map((el) => {
          const b = el.getBoundingClientRect();
          return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
        });
        const overlap = boxes.some((a, i) =>
          boxes.some(
            (b, j) =>
              j > i &&
              a.left < b.right - 1 &&
              b.left < a.right - 1 &&
              a.top < b.bottom - 1 &&
              b.top < a.bottom - 1,
          ),
        );
        const alignedColumn =
          new Set(boxes.map((b) => Math.round(b.left))).size === 1 &&
          new Set(boxes.map((b) => Math.round(b.right))).size === 1;
        return { overlap, alignedColumn, count: boxes.length };
      });
      expect(actions.count, "the three actions are on the page").toBe(3);
      expect(actions.overlap, "the action boxes never overlap").toBe(false);
      if (size.width <= 430) {
        expect(
          actions.alignedColumn,
          "on a phone the three actions share both edges",
        ).toBe(true);
      }

      // The grey note: the new copy, and its box never intersects the
      // mascot station's box (B-05).
      const note = page.locator(".hb-titleparty .hb-titlenote");
      await expect(note).toHaveText("Not available yet.");
      const clear = await page.evaluate(() => {
        const note = document.querySelector(".hb-titleparty .hb-titlenote");
        const station = document.querySelector(".hb-titlestation");
        if (!note || !station) return "missing";
        const a = note.getBoundingClientRect();
        const b = station.getBoundingClientRect();
        const apart =
          a.right <= b.left + 1 ||
          b.right <= a.left + 1 ||
          a.bottom <= b.top + 1 ||
          b.bottom <= a.top + 1;
        return apart ? "apart" : "overlap";
      });
      expect(clear, "the note and the mascot never overlap").toBe("apart");

      // The dock's Controls row never covers the intro's text (B-08).
      const dock = await page.evaluate(() => {
        const dock = document.querySelector(".hb-dock");
        const intro = document.querySelector(".hb-titleintro");
        if (!dock || !intro) return "missing";
        const d = dock.getBoundingClientRect();
        const i = intro.getBoundingClientRect();
        return d.top >= i.bottom - 1 ? "clear" : "over";
      });
      expect(dock, "the control bar never sits over the intro").toBe("clear");
    });

    test("the signal cards hold their text and the recap reads clean (B-06, B-07, B-08)", async ({
      page,
    }) => {
      await openHome(page);
      const gallery = page.locator(".hb-gallery");
      await gallery.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      expect(await noHorizontalScroll(page)).toBe(true);

      // Every card's lines sit inside the card with breathing room: no
      // border through the last line, no neighbour's box through the text.
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        for (const card of document.querySelectorAll(
          ".hb-gallery .hb-reveal",
        )) {
          const cb = card.getBoundingClientRect();
          const tier = card.querySelector(".hb-rtier")?.textContent ?? "";
          for (const el of card.querySelectorAll(
            ".hb-rtier, .hb-rans, .hb-rline, .hb-rpts",
          )) {
            const b = el.getBoundingClientRect();
            const inside =
              b.top >= cb.top + 2 &&
              b.bottom <= cb.bottom - 4 &&
              b.left >= cb.left + 2 &&
              b.right <= cb.right - 2;
            if (!inside) {
              out.push(
                `${tier} ${el.className}: card ${Math.round(cb.top)}..${Math.round(cb.bottom)} line ${Math.round(b.top)}..${Math.round(b.bottom)}`,
              );
            }
          }
        }
        return out;
      });
      expect(bad, "every card line sits inside its card").toEqual([]);

      // The recap frame below the cards keeps its strip inside the frame.
      const recap = await page.evaluate(() => {
        const frame = document.querySelector(".hb-rec-frame");
        if (!frame) return "absent";
        const fb = frame.getBoundingClientRect();
        const strip = frame.querySelector(".hb-strip");
        if (!strip) return "clear";
        const sb = strip.getBoundingClientRect();
        return sb.bottom <= fb.bottom - 2 ? "clear" : "over";
      });
      expect(recap, "the recap strip stays inside its frame").not.toBe("over");
    });
  });
}
