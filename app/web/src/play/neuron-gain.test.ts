import { DEFAULT_TOPOLOGY, TIERS, type TierId } from "@hebbel/contracts";
import {
  applyBatch,
  createNetwork,
  planBatch,
  RULES_VERSION,
  toVisualState,
} from "@hebbel/game-core";
import { CanvasRenderer } from "@hebbel/renderer-canvas";
import { describe, expect, it } from "vitest";

/**
 * The renderer mirrors game-core's neuron gain (weight times 0.4) so that setNetwork(after) causes
 * no jump. game-core does not export the constant, so this test derives the rule by running
 * applyBatch and comparing every neuron with what the renderer draws at onBackwardDone.
 * If either side changes its rule, this fails.
 */

class Canvas {
  width = 300;
  height = 150;
  style: Record<string, string> = {};
  getContext() {
    return new Proxy(
      {},
      {
        get: (_t, p) =>
          p === "createRadialGradient" || p === "createLinearGradient"
            ? () => ({ addColorStop() {} })
            : () => {},
        set: () => true,
      },
    );
  }
  addEventListener() {}
  removeEventListener() {}
  remove() {}
}

function fakeHost() {
  return {
    clientWidth: 390,
    clientHeight: 844,
    style: { getPropertyValue: () => "" },
    ownerDocument: {
      defaultView: {
        getComputedStyle: () => ({ getPropertyValue: () => "" }),
      },
      createElement: () => new Canvas(),
    },
    appendChild() {},
  } as unknown as HTMLElement;
}

/** A manual animation clock. */
function clock() {
  let t = 0;
  let cbs: ((t: number) => void)[] = [];
  return {
    raf: (cb: (t: number) => void) => {
      cbs.push(cb);
      return cbs.length;
    },
    caf: () => {},
    async frame() {
      t += 16;
      const due = cbs;
      cbs = [];
      for (const cb of due) cb(t);
      for (let i = 0; i < 20; i++) await Promise.resolve();
    },
  };
}

const TIER_IDS = Object.keys(TIERS) as TierId[];

describe("renderer and game-core agree on neuron growth", () => {
  it.each(TIER_IDS)("%s: the drawn levels equal applyBatch's", async (tier) => {
    const net = createNetwork(DEFAULT_TOPOLOGY);
    const plan = planBatch("2026-12-01", 3, tier, net, RULES_VERSION);
    const expected = toVisualState(applyBatch(net, plan));
    const c = clock();
    const r = new CanvasRenderer({
      raf: c.raf,
      caf: c.caf,
      // No tunnel: the batch still plays its steps and hooks.
      createTunnel: () => {
        throw new Error("no tunnel in this test");
      },
    });
    await r.mount(fakeHost(), {
      quality: "high",
      reducedMotion: false,
      orientation: "auto",
      devicePixelRatioCap: 1,
    });
    r.setNetwork(toVisualState(net));
    r.setMascot({ stage: 2, mood: "awake" });
    let drawn: number[] | null = null;
    let done = false;
    const play = r
      .playBatch(plan, {
        onBackwardDone: () => {
          drawn = [];
          DEFAULT_TOPOLOGY.layers.forEach((size, layer) => {
            for (let index = 0; index < size; index++)
              drawn?.push(r.getNeuron({ layer, index })?.level ?? Number.NaN);
          });
        },
      })
      .then(() => {
        done = true;
      });
    for (let i = 0; i < 4000 && !done; i++) await c.frame();
    await play;
    expect(done).toBe(true);
    expect(drawn).not.toBeNull();
    expect(drawn).toHaveLength(expected.neuronLevels.length);
    // Not vacuous: the picture really moved from the start (hall leaves neurons alone).
    const start = toVisualState(net).neuronLevels;
    const moved = (drawn as unknown as number[]).some((v, i) => v !== start[i]);
    expect(moved, tier).toBe(tier !== "hall");
    (drawn as unknown as number[]).forEach((level, i) => {
      expect(level).toBeCloseTo(expected.neuronLevels[i] ?? Number.NaN, 5);
    });
    r.dispose();
  });

  it("is not vacuous: every tier but hall changes some neuron, hall changes none", async () => {
    for (const tier of TIER_IDS) {
      // Two batches first, so the levels start above zero and the clamp at 1 is in play.
      let net = createNetwork(DEFAULT_TOPOLOGY);
      for (const pos of [1, 2]) {
        net = applyBatch(
          net,
          planBatch("2026-12-01", pos, "frontier", net, RULES_VERSION),
        );
      }
      const plan = planBatch("2026-12-01", 3, tier, net, RULES_VERSION);
      const next = applyBatch(net, plan);
      const changed = next.neuronLevels.some(
        (v, i) => v !== net.neuronLevels[i],
      );
      expect(changed, tier).toBe(tier !== "hall");
      for (const level of next.neuronLevels) {
        expect(level).toBeLessThanOrEqual(1);
      }
    }
  });
});
