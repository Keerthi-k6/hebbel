import {
  type BatchPlan,
  type NeuronRef,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  applyBatch,
  applyDay,
  createNetwork,
  fromCache,
  planBatch,
  rebuild,
  rulesVersion,
  stageFor,
  startEpoch,
  toCache,
  toVisualState,
} from "./index";

const DEMO_ROUND: TierId[] = [
  "slop",
  "fine",
  "hall",
  "emergent",
  "baseline",
  "emergent",
  "frontier",
];

function playDay(day: string, tiers: TierId[]) {
  let s = startEpoch(createNetwork());
  tiers.forEach((t, i) => {
    s = applyBatch(s, planBatch(day, i + 1, t, s, rulesVersion));
  });
  return s;
}

describe("planBatch", () => {
  const s = createNetwork();
  it("is deterministic", () => {
    const a = planBatch("2026-11-28", 3, "emergent", s, rulesVersion);
    const b = planBatch("2026-11-28", 3, "emergent", s, rulesVersion);
    expect(a).toEqual(b);
  });
  it("changes with the day and the rules version", () => {
    const a = planBatch("2026-11-28", 3, "frontier", s, rulesVersion);
    const b = planBatch("2026-11-29", 3, "frontier", s, rulesVersion);
    const c = planBatch("2026-11-28", 3, "frontier", s, "other");
    expect(a.activeEdges).not.toEqual(b.activeEdges);
    expect(a.activeEdges).not.toEqual(c.activeEdges);
  });
  it("widens the route with rarer tiers", () => {
    const sizes = (
      ["slop", "baseline", "fine", "emergent", "frontier"] as const
    ).map(
      (t) => planBatch("2026-11-28", 1, t, s, rulesVersion).activeEdges.length,
    );
    expect(sizes).toEqual([...sizes].sort((x, y) => x - y));
    expect(sizes[0]).toBeLessThan(sizes[4] as number);
  });
  it("reaches the output for a real answer", () => {
    const p = planBatch("2026-11-28", 2, "fine", s, rulesVersion);
    expect(p.reachesOutput).toBe(true);
    expect(p.deadNeuron).toBeNull();
    expect(p.path).toHaveLength(5);
    expect(p.path[0]).toEqual({ layer: 0, index: 1 });
    expect(p.path[4]?.layer).toBe(4);
  });
  it("stops a hallucination at layer 2 with a dead neuron", () => {
    const p = planBatch("2026-11-28", 3, "hall", s, rulesVersion);
    expect(p.reachesOutput).toBe(false);
    expect(p.path).toHaveLength(3);
    expect(p.deadNeuron).toEqual(p.path[2]);
    expect(Math.max(...p.activeEdges.map((e) => e.layer))).toBe(2);
  });
  it("only uses edges that exist and path edges are active", () => {
    const p = planBatch("2026-11-28", 7, "frontier", s, rulesVersion);
    for (let i = 1; i < p.path.length; i++) {
      const a = p.path[i - 1] as NeuronRef;
      const b = p.path[i] as NeuronRef;
      expect(
        p.activeEdges.some(
          (e) => e.layer === b.layer && e.from === a.index && e.to === b.index,
        ),
      ).toBe(true);
    }
  });
  it("rejects a bad position or tier", () => {
    expect(() => planBatch("d", 0, "fine", s, rulesVersion)).toThrow(
      RangeError,
    );
    expect(() => planBatch("d", 8, "fine", s, rulesVersion)).toThrow(
      RangeError,
    );
    expect(() => planBatch("d", 1, "nope" as TierId, s, rulesVersion)).toThrow(
      RangeError,
    );
  });
});

describe("applyBatch", () => {
  it("grows edges by weight*0.55+0.05, neurons by weight*0.4, loss by factor", () => {
    const s = startEpoch(createNetwork());
    const plan = planBatch("2026-11-28", 1, "fine", s, rulesVersion);
    const next = applyBatch(s, plan);
    for (const d of plan.weightDeltas) {
      expect(d.to).toBeCloseTo(Math.min(1, d.from + 0.45 * 0.55 + 0.05), 6);
    }
    expect(next.loss).toBeCloseTo(s.loss * TIERS.fine.lossFactor, 10);
    expect(plan.lossAfter).toBeCloseTo(next.loss, 10);
    const inNode = next.neuronLevels[0] as number;
    expect(inNode).toBeCloseTo(0.45 * 0.4, 6);
    expect(next.inputs[0]).toBe("fine");
  });
  it("does not change the input state", () => {
    const s = startEpoch(createNetwork());
    const before = new Float32Array(s.edgeWeights);
    applyBatch(s, planBatch("d", 1, "frontier", s, rulesVersion));
    expect(s.edgeWeights).toEqual(before);
    expect(s.loss).toBe(2.31);
  });
  it("multiplies hallucination routes by 0.4, raises loss and marks a dead neuron", () => {
    const s = startEpoch(createNetwork());
    const plan = planBatch("d", 3, "hall", s, rulesVersion);
    const next = applyBatch(s, plan);
    for (const d of plan.weightDeltas) {
      expect(d.to).toBeCloseTo(d.from * 0.4, 6);
    }
    expect(next.loss).toBeCloseTo(2.31 * 1.12, 10);
    expect(next.deadToday).toEqual([plan.deadNeuron]);
    expect(Array.from(next.neuronLevels).every((v) => v === 0)).toBe(true);
  });
  it("caps weights at 1", () => {
    let s = startEpoch(createNetwork());
    for (let i = 0; i < 30; i++) {
      s = applyBatch(s, planBatch("d", 1, "frontier", s, rulesVersion));
    }
    expect(Math.max(...s.edgeWeights)).toBe(1);
    expect(Math.max(...s.neuronLevels)).toBe(1);
  });
  it("rejects a plan outside the topology and leaves nothing half applied", () => {
    const s = createNetwork();
    const plan: BatchPlan = {
      ...planBatch("d", 1, "fine", s, rulesVersion),
      activeEdges: [{ layer: 1, from: 0, to: 99 }],
    };
    expect(() => applyBatch(s, plan)).toThrow(RangeError);
    expect(() =>
      applyBatch(s, { ...plan, position: 9, activeEdges: [] }),
    ).toThrow(RangeError);
  });
});

describe("demo round", () => {
  it("loss falls from 2.31 to about 0.59", () => {
    const s = playDay("2026-11-28", DEMO_ROUND);
    expect(s.loss).toBeGreaterThan(0.58);
    expect(s.loss).toBeLessThan(0.6);
    expect(s.epoch).toBe(1);
    expect(s.deadToday).toHaveLength(1);
  });
  it("keeps weights and levels within 0..1 over many days", () => {
    const history = Array.from({ length: 60 }, (_, d) => ({
      dayId: `2026-01-${String((d % 28) + 1).padStart(2, "0")}-${d}`,
      tiers: DEMO_ROUND,
    }));
    const s = rebuild(history);
    for (const v of [...s.edgeWeights, ...s.neuronLevels]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it("rebuild equals incremental", () => {
    const history = [
      { dayId: "2026-11-26", tiers: DEMO_ROUND },
      { dayId: "2026-11-27", tiers: [...DEMO_ROUND].reverse() },
      { dayId: "2026-11-28", tiers: DEMO_ROUND },
    ];
    let inc = createNetwork();
    for (const d of history) inc = applyDay(inc, d.dayId, d.tiers);
    const re = rebuild(history);
    expect(re).toEqual(inc);
    expect(re.epoch).toBe(3);
  });
  it("is deterministic across runs", () => {
    const h = [{ dayId: "2026-11-28", tiers: DEMO_ROUND }];
    expect(rebuild(h)).toEqual(rebuild(h));
  });
});

describe("cache and base", () => {
  it("round-trips within one byte of quantisation", () => {
    const s = rebuild([{ dayId: "2026-11-28", tiers: DEMO_ROUND }]);
    const back = fromCache(toCache(s), s.epoch);
    s.edgeWeights.forEach((v, i) => {
      expect(Math.abs(v - (back.edgeWeights[i] as number))).toBeLessThanOrEqual(
        1 / 255,
      );
    });
    expect(back.loss).toBe(s.loss);
  });
  it("rebuilds from a base plus later history close to the full replay", () => {
    const day = (d: string) => ({ dayId: d, tiers: DEMO_ROUND });
    const full = rebuild([day("2026-11-01"), day("2026-11-02")]);
    const folded = rebuild([day("2026-11-02")], {
      base: toCache(rebuild([day("2026-11-01")])),
      baseEpoch: 1,
    });
    expect(folded.epoch).toBe(full.epoch);
    expect(folded.loss).toBeCloseTo(full.loss, 10);
    full.edgeWeights.forEach((v, i) => {
      expect(Math.abs(v - (folded.edgeWeights[i] as number))).toBeLessThan(
        0.02,
      );
    });
  });
  it("rejects a cache that does not match its topology", () => {
    const cache = toCache(createNetwork());
    expect(() => fromCache({ ...cache, topology: [2, 2] })).toThrow(RangeError);
  });
  it("exposes a visual state copy", () => {
    const s = createNetwork();
    const v = toVisualState(s);
    v.edgeWeights[0] = 1;
    expect(s.edgeWeights[0]).not.toBe(1);
  });
});

describe("stageFor", () => {
  it("uses the thresholds 0, 1, 500, 2000, 6000", () => {
    const cases: [number, number][] = [
      [0, 0],
      [0.5, 0],
      [1, 1],
      [499, 1],
      [500, 2],
      [1999, 2],
      [2000, 3],
      [5999, 3],
      [6000, 4],
      [99999, 4],
    ];
    for (const [pts, stage] of cases) expect(stageFor(pts)).toBe(stage);
  });
  it("throws on a non-finite total", () => {
    expect(() => stageFor(Number.NaN)).toThrow(RangeError);
  });
});

describe("rulesVersion", () => {
  it("is a non-empty string", () => {
    expect(rulesVersion.length).toBeGreaterThan(0);
  });
});
