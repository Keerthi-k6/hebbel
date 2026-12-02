import { TIERS, type TierId } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import type { MascotStage } from "../components/Mascot";
import {
  checkPlan,
  type PaintContext,
  PICTURE_HEIGHT,
  PICTURE_WIDTH,
  type PictureCanvas,
  paintPlan,
  planSharePicture,
  renderSharePicture,
  type SharePictureSpec,
} from "./share-picture";

const TIERS_ALL = Object.keys(TIERS) as TierId[];
const STAGES: readonly MascotStage[] = [0, 1, 2, 3, 4];

/** A recording 2D context. */
function fakeCtx() {
  const rects: {
    x: number;
    y: number;
    w: number;
    h: number;
    fill: string;
    alpha: number;
  }[] = [];
  const ctx: PaintContext = {
    fillStyle: "",
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    fillRect(x, y, w, h) {
      rects.push({
        x,
        y,
        w,
        h,
        fill: String(this.fillStyle),
        alpha: this.globalAlpha,
      });
    },
  };
  return { ctx, rects };
}

function fakeCanvas(
  opts: { ctx?: PaintContext | null; blob?: Blob | null } = {},
) {
  const made = fakeCtx();
  const canvas: PictureCanvas = {
    width: 0,
    height: 0,
    getContext: () => (opts.ctx === undefined ? made.ctx : opts.ctx),
    toBlob: (done) =>
      done(
        opts.blob === undefined
          ? new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })
          : opts.blob,
      ),
  };
  return { canvas, rects: made.rects };
}

describe("the share picture's mascot (B-20)", () => {
  for (const tier of TIERS_ALL) {
    it(`${tier}: the mascot lies inside the frame and is centred, at every stage`, () => {
      for (const stage of STAGES) {
        const plan = planSharePicture({ tier, timedOut: false, stage });
        expect(checkPlan(plan), `${tier} stage ${stage}`).toEqual([]);
        const { x0, y0, x1, y1 } = plan.box;
        expect(x0).toBeGreaterThanOrEqual(0);
        expect(y0).toBeGreaterThanOrEqual(0);
        expect(x1).toBeLessThanOrEqual(PICTURE_WIDTH);
        expect(y1).toBeLessThanOrEqual(PICTURE_HEIGHT);
        expect(Math.abs((x0 + x1) / 2 - PICTURE_WIDTH / 2)).toBeLessThanOrEqual(
          1,
        );
        expect(
          Math.abs((y0 + y1) / 2 - PICTURE_HEIGHT / 2),
        ).toBeLessThanOrEqual(1);
      }
    });
  }

  it("a run that ends on a timeout is centred too, at every stage", () => {
    for (const stage of STAGES) {
      const plan = planSharePicture({ tier: "hall", timedOut: true, stage });
      expect(checkPlan(plan), `timeout stage ${stage}`).toEqual([]);
    }
  });

  it("the painted rectangles are the plan's cells, all inside the frame (never an empty picture)", () => {
    for (const tier of TIERS_ALL) {
      const spec: SharePictureSpec = { tier, timedOut: false, stage: 4 };
      const plan = planSharePicture(spec);
      const { ctx, rects } = fakeCtx();
      paintPlan(ctx, plan);
      const mascot = rects.filter((r) => r.alpha === 1).slice(1);
      expect(mascot.length, tier).toBe(plan.cells.length);
      expect(mascot.length, tier).toBeGreaterThan(10);
      for (const r of mascot) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(PICTURE_WIDTH);
        expect(r.y + r.h).toBeLessThanOrEqual(PICTURE_HEIGHT);
      }
      expect(ctx.imageSmoothingEnabled).toBe(false);
    }
  });

  it("the face differs by tier, so a hallucination shows its own mascot", () => {
    const hall = planSharePicture({ tier: "hall", timedOut: false, stage: 3 });
    const frontier = planSharePicture({
      tier: "frontier",
      timedOut: false,
      stage: 3,
    });
    expect(JSON.stringify(hall.cells)).not.toBe(JSON.stringify(frontier.cells));
  });

  it("the picture carries no text: the plan is rectangles only, never the answers", () => {
    const plan = planSharePicture({ tier: "fine", timedOut: false, stage: 3 });
    expect(Object.keys(plan).sort()).toEqual([
      "background",
      "box",
      "cells",
      "height",
      "tint",
      "width",
    ]);
  });
});

describe("the checks catch a bad picture (failure paths)", () => {
  it("catches a mascot pushed to the top edge, the bug as B-20 showed it", () => {
    const plan = planSharePicture({
      tier: "frontier",
      timedOut: false,
      stage: 4,
    });
    const planted = {
      ...plan,
      cells: plan.cells.map((c) => ({ ...c, y: c.y - 120 })),
      box: { ...plan.box, y0: plan.box.y0 - 120, y1: plan.box.y1 - 120 },
    };
    expect(checkPlan(planted).length).toBeGreaterThan(0);
  });

  it("catches an off-centre mascot", () => {
    const plan = planSharePicture({ tier: "fine", timedOut: false, stage: 3 });
    const planted = {
      ...plan,
      box: { ...plan.box, x0: plan.box.x0 + 40, x1: plan.box.x1 + 40 },
    };
    expect(checkPlan(planted)).toContain("mascot is off centre sideways");
  });

  it("catches an empty plan", () => {
    const plan = planSharePicture({ tier: "fine", timedOut: false, stage: 3 });
    expect(checkPlan({ ...plan, cells: [] })).toContain("no cells");
  });
});

describe("renderSharePicture", () => {
  it("draws and returns a png", async () => {
    const f = fakeCanvas();
    const blob = await renderSharePicture(
      { tier: "hall", timedOut: false, stage: 2 },
      () => f.canvas,
    );
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBeGreaterThan(0);
    expect(f.canvas.width).toBe(PICTURE_WIDTH);
    expect(f.canvas.height).toBe(PICTURE_HEIGHT);
    expect(f.rects.length).toBeGreaterThan(10);
  });

  it("rejects when there is no 2d context (failure path)", async () => {
    const f = fakeCanvas({ ctx: null });
    await expect(
      renderSharePicture(
        { tier: "fine", timedOut: false, stage: 3 },
        () => f.canvas,
      ),
    ).rejects.toThrow("no 2d context");
  });

  it("rejects when the export gives nothing or a zero-byte blob (failure path)", async () => {
    for (const blob of [null, new Blob([], { type: "image/png" })]) {
      const f = fakeCanvas({ blob });
      await expect(
        renderSharePicture(
          { tier: "fine", timedOut: false, stage: 3 },
          () => f.canvas,
        ),
      ).rejects.toThrow("could not export");
    }
  });

  it("rejects without a document and no canvas factory (failure path)", async () => {
    // The test environment may or may not have a DOM; a throwing factory stands in for it.
    await expect(
      renderSharePicture({ tier: "fine", timedOut: false, stage: 3 }, () => {
        throw new Error("no document");
      }),
    ).rejects.toThrow("no document");
  });
});
