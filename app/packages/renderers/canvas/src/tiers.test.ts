import { TIERS } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { NEUTRAL_RGB, TIER_STYLE } from "./tiers";

/**
 * The overview palette, pinned to the reference page's code (D-089 item 1). The page's
 * TIERS table (docs/demo/hebbel-terminal.html T:608-614) colours the lit route, the tunnel
 * rails and the lit nodes; the renderer reads the same values through TIER_STYLE, in the
 * chase camera (tunnel-look's rgbOf) and on the overview (renderer.ts) alike.
 */
const PAGE_TIERS: Record<string, string> = {
  hall: "255,79,216",
  slop: "170,150,118",
  baseline: "47,191,106",
  fine: "61,255,122",
  emergent: "77,226,255",
  frontier: "255,233,160",
};

describe("the overview palette (D-089 item 1)", () => {
  it("covers exactly the page's tiers", () => {
    const tiers = Object.keys(TIER_STYLE).sort();
    expect(tiers).toEqual(Object.keys(PAGE_TIERS).sort());
    expect(tiers).toEqual(Object.keys(TIERS).sort());
  });

  it("pins every tier's colour to the page's TIERS.rgb, value for value", () => {
    for (const [tier, want] of Object.entries(PAGE_TIERS)) {
      const got = TIER_STYLE[tier as keyof typeof TIER_STYLE]?.rgb;
      if (got === undefined)
        throw new Error(`the style table has no row for ${tier}`);
      expect(got, `${tier} rgb`).toBe(want);
    }
  });

  it("pins the green phosphor of the page's fine tier, the tunnel's signature green", () => {
    // The page's --green/#3dff7a (T:9) is the same colour as the fine tier's rgb (T:613):
    // rgb(61,255,122). It is also the page's mascot glow, tag texture and burst colour
    // (T:770, T:922, T:2529).
    expect(TIER_STYLE.fine?.rgb).toBe("61,255,122");
    const [r = "", g = "", b = ""] = TIER_STYLE.fine?.rgb.split(",") ?? [];
    expect([Number(r), Number(g), Number(b)]).toEqual([0x3d, 0xff, 0x7a]);
  });

  it("pins the neutral network colour to the page's code (T:1008, T:1417, T:1772)", () => {
    // var e = {... cur: "157,230,255" ...}; bAdd(e.rgb || "157,230,255", ...);
    // ctx.fillStyle = "rgba(" + (n.rgb || "157,230,255") + "," + ...;
    expect(NEUTRAL_RGB).toBe("157,230,255");
  });
});
