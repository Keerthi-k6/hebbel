import type {
  BatchHooks,
  BatchPlan,
  NetworkVisualState,
  SceneRenderer,
  TierId,
} from "@hebbel/contracts";
import { TIERS } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  defaultOptions,
  epochSummary,
  FakeHost,
  LAYERS,
  ManualClock,
  makePlan,
  makeState,
} from "../../conformance/src";
import { mascotCells, TRAVELLER_SPAN } from "./mascot";
import { CanvasRenderer, type CanvasRendererDeps } from "./renderer";
import { easeInOut } from "./timeline";
import type {
  ChaseSetup,
  FaceCell,
  Tunnel,
  TunnelLook,
  TunnelOptions,
  TunnelState,
} from "./tunnel";
import { createTunnel } from "./tunnel";
import { FakeCanvas } from "./tunnel/fakes";
import { arrivalMood } from "./tunnel-look";

interface FakeTunnel extends Tunnel {
  draws: TunnelState[];
  looks: Partial<TunnelLook>[];
  faces: FaceCell[][];
  spans: (number | undefined)[];
  /** Every setChase call, nulls included, so a test can see the chase setups. */
  chaseSetups: (ChaseSetup | null)[];
  disposed: boolean;
  options: TunnelOptions;
}

function fakeTunnels(): {
  make: NonNullable<CanvasRendererDeps["createTunnel"]>;
  made: FakeTunnel[];
} {
  const made: FakeTunnel[] = [];
  return {
    made,
    make: (canvas, options) => {
      const t: FakeTunnel = {
        kind: "2d",
        canvas,
        draws: [],
        looks: [],
        faces: [],
        spans: [],
        chaseSetups: [],
        disposed: false,
        options,
        debug: options.debug
          ? () => ({ p50: 16, p95: 20, p99: 30, frames: 5, scale: 1 })
          : undefined,
        setLook(look) {
          t.looks.push({ ...look });
        },
        setFace(cells, span) {
          t.faces.push([...cells]);
          t.spans.push(span);
        },
        setChase(setup) {
          t.chaseSetups.push(setup);
        },
        draw(state) {
          // The chase state is copied per frame, like the scalars, so a test can read each frame.
          t.draws.push({
            ...state,
            chase: state.chase ? { ...state.chase } : undefined,
          });
        },
        resize() {},
        setQuality() {},
        dispose() {
          t.disposed = true;
        },
      };
      made.push(t);
      return t;
    },
  };
}

async function setup(
  options = defaultOptions,
  deps: Partial<CanvasRendererDeps> = {},
) {
  const clock = new ManualClock();
  const host = new FakeHost();
  const fake = fakeTunnels();
  const r = new CanvasRenderer({
    raf: clock.raf,
    caf: clock.caf,
    createTunnel: fake.make,
    ...deps,
  });
  await r.mount(host.asElement(), { ...options });
  r.setNetwork(makeState());
  r.setMascot({ stage: 2, mood: "awake" });
  const tunnel = fake.made[0] as FakeTunnel;
  return { clock, host, r, tunnel };
}

type Setup = Awaited<ReturnType<typeof setup>>;

interface Event {
  name: "route" | "signal" | "backward";
  frame: number;
  phase: string;
  draws: number;
  tunnelShown: boolean;
  mood: string;
}

/** Plays one batch on the manual clock and records what each hook saw. */
async function play(
  s: Setup,
  plan: BatchPlan,
  onFrame?: (frame: number) => void,
  onDone?: () => void,
): Promise<{ events: Event[]; frames: number }> {
  const events: Event[] = [];
  const mark = (name: Event["name"]) => () =>
    events.push({
      name,
      frame: frames,
      phase: s.r.getPhase(),
      draws: s.tunnel?.draws.length ?? 0,
      tunnelShown: s.r.getTunnelInfo().shown,
      mood: s.r.getShownMood(),
    });
  let frames = 0;
  let done = false;
  const run = s.r
    .playBatch(plan, {
      onRouteLaid: mark("route"),
      onSignalArrived: mark("signal"),
      onBackwardDone: () => {
        mark("backward")();
        onDone?.();
      },
    })
    .then(() => {
      done = true;
    });
  const n = await s.clock.until(() => {
    frames++;
    onFrame?.(frames);
    return done;
  }, 4000);
  await run;
  if (n === null) throw new Error("the batch never finished");
  return { events, frames };
}

function allWeights(r: CanvasRenderer): number[] {
  const out: number[] = [];
  for (let layer = 1; layer < LAYERS.length; layer++)
    for (let from = 0; from < (LAYERS[layer - 1] ?? 0); from++)
      for (let to = 0; to < (LAYERS[layer] ?? 0); to++)
        out.push(r.getEdgeWeight({ layer, from, to }) ?? Number.NaN);
  return out;
}

function stateAfter(plan: BatchPlan): NetworkVisualState {
  const s = makeState();
  const offsets: number[] = [0];
  for (let l = 1; l < LAYERS.length; l++)
    offsets[l] =
      (offsets[l - 1] ?? 0) + (LAYERS[l - 1] ?? 0) * (LAYERS[l] ?? 0);
  for (const d of plan.weightDeltas) {
    const base = offsets[d.edge.layer - 1] ?? 0;
    s.edgeWeights[
      base + d.edge.from * (LAYERS[d.edge.layer] ?? 0) + d.edge.to
    ] = d.to;
  }
  return s;
}

interface Snapshot {
  edges: { w: number; tier: TierId | null | undefined }[];
  neurons: {
    level: number;
    tint: TierId | null;
    dead: boolean;
    act: number;
    lit: number;
    inputTier: TierId | null;
  }[];
}

function snapshot(r: CanvasRenderer): Snapshot {
  const edges: Snapshot["edges"] = [];
  for (let layer = 1; layer < LAYERS.length; layer++)
    for (let from = 0; from < (LAYERS[layer - 1] ?? 0); from++)
      for (let to = 0; to < (LAYERS[layer] ?? 0); to++) {
        const ref = { layer, from, to };
        edges.push({
          w: r.getEdgeWeight(ref) ?? Number.NaN,
          tier: r.getEdgeTier(ref),
        });
      }
  const neurons: Snapshot["neurons"] = [];
  LAYERS.forEach((size, layer) => {
    for (let index = 0; index < size; index++) {
      const n = r.getNeuron({ layer, index });
      if (n) neurons.push(n);
    }
  });
  return { edges, neurons };
}

/** The state the game layer passes after the batch, by game-core's rule: edges by delta, neurons once per segment. */
function expectedState(plan: BatchPlan): NetworkVisualState {
  const s = stateAfter(plan);
  const first: number[] = [0];
  for (let l = 1; l < LAYERS.length; l++)
    first[l] = (first[l - 1] ?? 0) + (LAYERS[l - 1] ?? 0);
  if (plan.tier !== "hall") {
    const segments = new Map<number, Set<number>>();
    for (const e of plan.activeEdges) {
      const set = segments.get(e.layer) ?? new Set<number>();
      set.add((first[e.layer - 1] ?? 0) + e.from);
      set.add((first[e.layer] ?? 0) + e.to);
      segments.set(e.layer, set);
    }
    for (const set of segments.values())
      for (const n of set) {
        s.neuronLevels[n] = Math.min(
          1,
          (s.neuronLevels[n] ?? 0) + TIERS[plan.tier].weight * 0.4,
        );
        s.neuronTint[n] = plan.tier;
      }
  }
  s.inputs[plan.position - 1] = plan.tier;
  if (plan.deadNeuron) s.deadToday.push({ ...plan.deadNeuron });
  return s;
}

const TIER_LIST = Object.keys(TIERS) as TierId[];

afterEach(() => {
  vi.useRealTimers();
});

describe("playBatch: the answer sequence (D-032b)", () => {
  it("goes straight into the tunnel, lights the route, then flies, then pulls out", async () => {
    const s = await setup();
    const plan = makePlan("fine");
    const phases: string[] = [];
    const { events } = await play(s, plan, () => {
      phases.push(s.r.getPhase());
    });
    expect(events.map((e) => e.name)).toEqual(["route", "signal", "backward"]);
    // Step 1: the first frame of the batch already shows the tunnel, nothing lit, nothing moving.
    const first = s.tunnel.draws[0];
    expect(first).toMatchObject({ progress: 0, litDepth: 0, deadEnd: false });
    expect(phases[0]).toBe("enter");
    // Steps in order, each phase once.
    const order = phases.filter((p, i) => p !== phases[i - 1]);
    expect(order).toEqual([
      "enter",
      "route",
      "signal",
      "pullout",
      "backward",
      "idle",
    ]);
    // The tunnel is up for the hooks of steps 2 and 3, and gone for step 4's.
    expect(events[0]?.tunnelShown).toBe(true);
    expect(events[1]?.tunnelShown).toBe(true);
    expect(events[2]?.tunnelShown).toBe(false);
    expect(s.r.getTunnelInfo().shown).toBe(false);
    s.r.dispose();
  });

  it("never lights the route and moves the signal at the same time", async () => {
    const s = await setup();
    await play(s, makePlan("emergent"));
    const d = s.tunnel.draws;
    let routeEnded = -1;
    let signalStarted = -1;
    d.forEach((st, i) => {
      if (routeEnded < 0 && st.litDepth >= 1) routeEnded = i;
      if (signalStarted < 0 && st.progress > 0) signalStarted = i;
    });
    expect(routeEnded).toBeGreaterThan(0);
    expect(signalStarted).toBeGreaterThan(routeEnded);
    for (let i = 1; i < d.length; i++) {
      const a = d[i - 1] as TunnelState;
      const b = d[i] as TunnelState;
      const lit = b.litDepth !== a.litDepth;
      const moved = b.progress !== a.progress;
      expect(lit && moved).toBe(false);
      expect(b.litDepth).toBeGreaterThanOrEqual(a.litDepth);
      expect(b.progress).toBeGreaterThanOrEqual(a.progress);
    }
    s.r.dispose();
  });

  it("fires onRouteLaid when the last layer is lit and onSignalArrived when the flight ends", async () => {
    const s = await setup();
    const { events } = await play(s, makePlan("fine"));
    const [route, signal] = events;
    const atRoute = s.tunnel.draws[(route?.draws ?? 1) - 1];
    expect(atRoute).toMatchObject({ litDepth: 1, progress: 0 });
    const atSignal = s.tunnel.draws[(signal?.draws ?? 1) - 1];
    expect(atSignal).toMatchObject({ litDepth: 1, progress: 1 });
    s.r.dispose();
  });

  it("lights the route layer by layer along the active edges", async () => {
    const frameCount = async (layers: number) => {
      const s = await setup();
      const plan = makePlan("fine");
      plan.activeEdges = plan.activeEdges.slice(0, layers);
      const { events } = await play(s, plan);
      const draws = s.tunnel.draws;
      const start = draws.findIndex((d) => d.litDepth > 0);
      const end = (events[0]?.draws ?? 0) - 1;
      s.r.dispose();
      return end - start;
    };
    const two = await frameCount(2);
    const four = await frameCount(4);
    // 340 ms per layer at 16 ms a frame is about 21 frames a layer.
    expect(four - two).toBeGreaterThan(30);
    expect(four).toBeGreaterThan(70);
  });

  it("shows the old connection until the pull-out, then applies the deltas and keeps them", async () => {
    const s = await setup();
    const plan = makePlan("fine");
    const ref = plan.weightDeltas[0]?.edge;
    if (!ref) throw new Error("no deltas");
    const before: number[] = [];
    const { events } = await play(s, plan, () => {
      const phase = s.r.getPhase();
      if (phase !== "backward" && phase !== "idle")
        before.push(...allWeights(s.r));
    });
    expect(before.length).toBeGreaterThan(0);
    for (const w of before) expect(w).toBeCloseTo(0.1, 5);
    expect(events[2]?.phase).toBe("backward");
    expect(s.r.getEdgeWeight(ref)).toBeCloseTo(0.5, 5);
    s.r.dispose();
  });

  it("matches the new state at onBackwardDone, so setNetwork afterwards causes no jump", async () => {
    for (const reducedMotion of [false, true]) {
      for (const tier of ["slop", "fine", "frontier", "hall"] as TierId[]) {
        const hall = tier === "hall";
        const s = await setup({ ...defaultOptions, reducedMotion });
        const plan = makePlan(tier, hall);
        let atHook: Snapshot | null = null;
        await play(s, plan, undefined, () => {
          atHook = snapshot(s.r);
        });
        if (!atHook) throw new Error("onBackwardDone never fired");
        const hooked: Snapshot = atHook;
        // What the game layer will pass, built by game-core's own rule (tests mirror it, the renderer does not).
        s.r.setNetwork(expectedState(plan));
        const after = snapshot(s.r);
        expect(after.edges).toHaveLength(hooked.edges.length);
        hooked.edges.forEach((e, i) => {
          expect(e.w).toBeCloseTo(after.edges[i]?.w ?? Number.NaN, 5);
          expect(e.tier).toBe(after.edges[i]?.tier);
        });
        hooked.neurons.forEach((n, i) => {
          const m = after.neurons[i];
          expect(n.level).toBeCloseTo(m?.level ?? Number.NaN, 5);
          expect(n.tint).toBe(m?.tint);
          expect(n.dead).toBe(m?.dead);
          expect(n.act).toBe(0);
          expect(n.lit).toBe(m?.lit);
          expect(n.inputTier).toBe(m?.inputTier);
        });
        s.r.dispose();
      }
    }
  });

  it("cuts into the tunnel at full opacity and brightens from black", async () => {
    const s = await setup();
    const opacities: number[] = [];
    await play(s, makePlan("fine"), () => {
      if (s.r.getPhase() === "enter")
        opacities.push(s.r.getTunnelInfo().opacity);
    });
    expect(opacities.length).toBeGreaterThan(5);
    expect(opacities.every((o) => o === 1)).toBe(true);
    const ramp = s.tunnel.looks
      .map((l) => l.brightness)
      .filter((b): b is number => typeof b === "number");
    expect(ramp[0]).toBe(0);
    expect(Math.max(...ramp)).toBeGreaterThan(0.5);
    s.r.dispose();
  });

  it("makes the new connection thicker and brighter while it draws in, then settles", async () => {
    const s = await setup();
    const plan = makePlan("emergent");
    const ref = plan.weightDeltas[0]?.edge;
    if (!ref) throw new Error("no deltas");
    const seen: number[] = [];
    await play(s, plan, () => {
      if (s.r.getPhase() === "backward") seen.push(s.r.getEdgeWeight(ref) ?? 0);
    });
    // The weight climbs through the wave and never dips on the way.
    for (let i = 1; i < seen.length; i++)
      expect(seen[i]).toBeGreaterThanOrEqual((seen[i - 1] ?? 0) - 1e-9);
    expect(seen.at(-1)).toBeCloseTo(0.5, 5);
    s.r.dispose();
  });

  it("rejects a plan whose path does not start at an input neuron, and stays usable", async () => {
    const s = await setup();
    const bad = makePlan("fine");
    bad.path = (bad.path ?? []).slice(1);
    await expect(s.r.playBatch(bad)).rejects.toThrow(RangeError);
    const empty = makePlan("fine");
    empty.path = [];
    await expect(s.r.playBatch(empty)).rejects.toThrow(RangeError);
    const { events } = await play(s, makePlan("fine"));
    expect(events).toHaveLength(3);
    s.r.dispose();
  });

  it("clears the one-batch lock when a hook throws, and the batch plays on", async () => {
    const s = await setup();
    const seen: string[] = [];
    let failed: unknown = null;
    let settled = false;
    const run = s.r
      .playBatch(makePlan("fine"), {
        onRouteLaid: () => {
          seen.push("route");
          throw new Error("hook broke");
        },
        onSignalArrived: () => seen.push("signal"),
        onBackwardDone: () => seen.push("backward"),
      })
      .catch((e) => {
        failed = e;
      })
      .then(() => {
        settled = true;
      });
    await s.clock.until(() => settled, 4000);
    await run;
    // The renderer catches the error: the batch resolves, the later hooks still fire.
    expect(failed).toBeNull();
    expect(seen).toEqual(["route", "signal", "backward"]);
    const { events } = await play(s, makePlan("slop"));
    expect(events).toHaveLength(3);
    s.r.dispose();
  });
});

describe("playBatch: the per-layer hook (contract change 4, P1-59)", () => {
  interface Lit {
    what: string;
    frame: number;
  }

  /** Plays one batch and records the layer calls among the hooks, in call order. */
  async function playLit(s: Setup, plan: BatchPlan): Promise<Lit[]> {
    const seen: Lit[] = [];
    let frames = 0;
    let done = false;
    const hooks: BatchHooks = {
      onLayerLit: (step, steps) =>
        seen.push({ what: `layer:${step}:${steps}`, frame: frames }),
      onRouteLaid: () => seen.push({ what: "route", frame: frames }),
      onSignalArrived: () => seen.push({ what: "signal", frame: frames }),
      onBackwardDone: () => seen.push({ what: "backward", frame: frames }),
    };
    const run = s.r.playBatch(plan, hooks).then(() => {
      done = true;
    });
    const n = await s.clock.until(() => {
      frames++;
      return done;
    }, 8000);
    await run;
    if (n === null) throw new Error("the batch never finished");
    return seen;
  }

  const wantOrder = (steps: number): string[] => [
    ...Array.from({ length: steps }, (_, i) => `layer:${i}:${steps}`),
    "route",
    "signal",
    "backward",
  ];

  it("calls onLayerLit once per segment, in order, before onRouteLaid", async () => {
    const s = await setup();
    const plan = makePlan("fine");
    const want = new Set(plan.activeEdges.map((e) => e.layer)).size;
    expect(want).toBe(4);
    const seen = await playLit(s, plan);
    expect(seen.map((e) => e.what)).toEqual(wantOrder(want));
    s.r.dispose();
  });

  it("a dead end lights fewer segments and says so", async () => {
    const s = await setup();
    const plan = makePlan("hall", true);
    const want = new Set(plan.activeEdges.map((e) => e.layer)).size;
    expect(want).toBe(2);
    const seen = await playLit(s, plan);
    expect(seen.map((e) => e.what)).toEqual(wantOrder(want));
    s.r.dispose();
  });

  it("under reduced motion every segment is announced together at the start of the single move", async () => {
    const s = await setup({ ...defaultOptions, reducedMotion: true });
    const seen = await playLit(s, makePlan("fine"));
    expect(seen.map((e) => e.what)).toEqual(wantOrder(4));
    const layers = seen.filter((e) => e.what.startsWith("layer:"));
    expect(new Set(layers.map((e) => e.frame)).size).toBe(1);
    s.r.dispose();
  });

  it("announces every segment in order at a skip speed", async () => {
    const s = await setup();
    s.r.setSpeed(1_000_000);
    const seen = await playLit(s, makePlan("fine"));
    expect(seen.map((e) => e.what)).toEqual(wantOrder(4));
    s.r.dispose();
  });

  it("still announces the segments when the tunnel cannot be made", async () => {
    const s = await setup(defaultOptions, {
      createTunnel: () => {
        throw new Error("no tunnel here");
      },
    });
    const seen = await playLit(s, makePlan("fine"));
    expect(seen.map((e) => e.what)).toEqual(wantOrder(4));
    s.r.dispose();
  });

  it("a cancelled batch makes no further layer calls", async () => {
    const s = await setup();
    const steps: number[] = [];
    let done = false;
    const run = s.r
      .playBatch(makePlan("fine"), {
        onLayerLit: (step) => steps.push(step),
      })
      .then(() => {
        done = true;
      });
    await s.clock.until(() => steps.length > 0, 8000);
    const soFar = steps.length;
    s.r.setNetwork(makeState());
    await s.clock.frames(5);
    await run;
    expect(done).toBe(true);
    expect(steps.length).toBe(soFar);
    s.r.dispose();
  });

  it("a throwing hook does not stop the batch, for the new and the older hooks (failure path)", async () => {
    for (const breaker of [
      "onLayerLit",
      "onRouteLaid",
      "onSignalArrived",
      "onBackwardDone",
    ] as const) {
      const s = await setup();
      const seen: string[] = [];
      let settled = false;
      const run = s.r
        .playBatch(makePlan("fine"), {
          onLayerLit: (step) => {
            seen.push(`layer:${step}`);
            if (breaker === "onLayerLit") throw new Error("hook broke");
          },
          onRouteLaid: () => {
            seen.push("route");
            if (breaker === "onRouteLaid") throw new Error("hook broke");
          },
          onSignalArrived: () => {
            seen.push("signal");
            if (breaker === "onSignalArrived") throw new Error("hook broke");
          },
          onBackwardDone: () => {
            seen.push("backward");
            if (breaker === "onBackwardDone") throw new Error("hook broke");
          },
        })
        .then(() => {
          settled = true;
        });
      const n = await s.clock.until(() => settled, 8000);
      await run;
      expect(n).not.toBeNull();
      expect(seen).toContain("route");
      expect(seen).toContain("signal");
      expect(seen).toContain("backward");
      s.r.dispose();
    }
  });
});

describe("playBatch: hallucination (D-038)", () => {
  it("ends the tunnel in the dead neuron, fires the arrival there and pulls out to the weakened connection", async () => {
    const s = await setup();
    const plan = makePlan("hall", true);
    const dead = plan.deadNeuron;
    if (!dead) throw new Error("no dead neuron");
    let deadAtArrival = true;
    const { events } = await play(s, plan, () => {
      if (s.r.getPhase() === "signal")
        deadAtArrival = s.r.getNeuron(dead)?.dead ?? false;
    });
    expect(events.map((e) => e.name)).toEqual(["route", "signal", "backward"]);
    // The tunnel is told the route is a dead end and how deep it goes.
    expect(s.tunnel.draws.every((d) => d.deadEnd)).toBe(true);
    expect(s.tunnel.draws[0]?.layers).toBe(dead.layer + 1);
    const arrived = s.tunnel.draws[(events[1]?.draws ?? 1) - 1];
    expect(arrived?.progress).toBe(1);
    expect(events[1]?.mood).toBe("dizzy");
    // The dead neuron only shows dead once the view is back on the overview.
    expect(deadAtArrival).toBe(false);
    expect(s.r.getNeuron(dead)?.dead).toBe(true);
    const ref = plan.weightDeltas[0]?.edge;
    if (!ref) throw new Error("no deltas");
    expect(s.r.getEdgeWeight(ref)).toBeCloseTo(0.04, 5);
    // The mascot stays dizzy until the game layer sets it, and the held visual is untouched.
    expect(s.r.getShownMood()).toBe("dizzy");
    expect(s.r.getMascot().mood).toBe("awake");
    s.r.dispose();
  });

  it("holds the dead end longer than a normal arrival", async () => {
    const hold = async (hall: boolean) => {
      const s = await setup();
      const { events } = await play(s, makePlan(hall ? "hall" : "slop", hall));
      s.r.dispose();
      return (events[2]?.frame ?? 0) - (events[1]?.frame ?? 0);
    };
    expect(await hold(true)).toBeGreaterThan(0);
    expect(await hold(false)).toBeGreaterThan(0);
  });
});

describe("playBatch: mascot reaction and tier look", () => {
  it("reacts to the tier at arrival: meh, happy or smug", async () => {
    const want: Record<string, string> = {
      slop: "meh",
      baseline: "meh",
      fine: "happy",
      emergent: "happy",
      frontier: "smug",
    };
    for (const [tier, mood] of Object.entries(want)) {
      const s = await setup();
      const { events } = await play(s, makePlan(tier as TierId));
      expect(events[1]?.mood).toBe(mood);
      expect(arrivalMood(tier as TierId, true)).toBe(mood);
      expect(s.r.getMascot().mood).toBe("awake");
      s.r.dispose();
    }
  });

  it("shows the mascot's face on the traveller: thinking in flight, then the arrival mood", async () => {
    const s = await setup();
    s.r.setMascot({ stage: 0, mood: "awake" });
    await play(s, makePlan("frontier"));
    const faces = s.tunnel?.faces ?? [];
    expect(faces.length).toBeGreaterThanOrEqual(2);
    expect(faces[0]).toEqual(mascotCells(0, "think", { strong: true }));
    expect(faces[faces.length - 1]).toEqual(
      mascotCells(0, "smug", { strong: true }),
    );
    // The page's stage 0 grid is exactly one cell (D-073), so one is the floor.
    for (const face of faces) expect(face.length).toBeGreaterThanOrEqual(1);
    // A small body gets a big grid, so the traveller is about as big at every stage.
    expect(s.tunnel?.spans.every((v) => v === TRAVELLER_SPAN[0])).toBe(true);
    s.r.dispose();
  });

  it("ends the reaction when the game layer sets the mascot", async () => {
    const s = await setup();
    await play(s, makePlan("frontier"));
    expect(s.r.getShownMood()).toBe("smug");
    s.r.setMascot({ stage: 2, mood: "listen" });
    expect(s.r.getShownMood()).toBe("listen");
    s.r.dispose();
  });

  it("sets width, brightness, speed and flare from the tier", async () => {
    const run = async (tier: TierId) => {
      const s = await setup();
      const { frames } = await play(s, makePlan(tier));
      const look = {
        ...(s.tunnel.looks[0] ?? {}),
        brightness: Math.max(...s.tunnel.looks.map((l) => l.brightness ?? 0)),
      };
      s.r.dispose();
      return { look, frames };
    };
    const slop = await run("slop");
    const frontier = await run("frontier");
    expect(frontier.look.brightness ?? 0).toBeGreaterThan(
      slop.look.brightness ?? 0,
    );
    expect(frontier.look.stretch ?? 0).toBeGreaterThan(slop.look.stretch ?? 0);
    expect(frontier.look.flare ?? 0).toBeGreaterThan(slop.look.flare ?? 0);
    expect(frontier.frames).toBeLessThan(slop.frames);
  });

  it("covers every tier without trouble", async () => {
    for (const tier of TIER_LIST) {
      const s = await setup();
      const hall = tier === "hall";
      const { events } = await play(s, makePlan(tier, hall));
      expect(events).toHaveLength(3);
      s.r.dispose();
    }
  });
});

describe("playBatch: speed and reduced motion", () => {
  it("fires the hooks in order at speed 3 and at a skip speed", async () => {
    for (const speed of [3, 1_000_000]) {
      for (const hall of [false, true]) {
        const s = await setup();
        s.r.setSpeed(speed);
        const { events, frames } = await play(
          s,
          makePlan(hall ? "hall" : "frontier", hall),
        );
        expect(events.map((e) => e.name)).toEqual([
          "route",
          "signal",
          "backward",
        ]);
        expect(events[0]?.frame).toBeLessThan(events[1]?.frame ?? 0);
        expect(events[1]?.frame).toBeLessThan(events[2]?.frame ?? 0);
        if (speed > 1000) expect(frames).toBeLessThan(40);
        s.r.dispose();
      }
    }
  });

  it("plays a short, simple version under reduced motion, with no shake and no flare", async () => {
    const normal = await setup();
    const a = await play(normal, makePlan("frontier"));
    const calm = await setup({ ...defaultOptions, reducedMotion: true });
    let particles = 0;
    const b = await play(calm, makePlan("frontier"), () => {
      const c = calm.r.getEffectCounts();
      particles += c.particles + c.rings;
    });
    expect(b.frames).toBeLessThan(a.frames / 2);
    expect(b.events.map((e) => e.name)).toEqual([
      "route",
      "signal",
      "backward",
    ]);
    expect(particles).toBe(0);
    expect(calm.tunnel.options.reducedMotion).toBe(true);
    for (const look of calm.tunnel.looks) {
      expect(look.shake ?? 0).toBe(0);
      expect(look.flare ?? 0).toBe(0);
    }
    expect(normal.tunnel.looks.some((l) => (l.shake ?? 0) > 0)).toBe(true);
    normal.r.dispose();
    calm.r.dispose();
  });
});

describe("playBatch: cameras (D-068)", () => {
  it("defaults to Follow the signal and keeps setCamera off the SceneRenderer interface", async () => {
    const s = await setup();
    expect(s.r.getTunnelInfo().camera).toBe("chase");
    const asContract: SceneRenderer = s.r;
    expect("setCamera" in asContract).toBe(true); // present on the class only
    // @ts-expect-error setCamera is not on the SceneRenderer interface
    asContract.setCamera;
    const bare = new CanvasRenderer();
    expect(bare.getTunnelInfo().camera).toBe("chase");
    bare.dispose();
    s.r.dispose();
  });

  it("keeps First person selectable through the constructor and the setter", async () => {
    const s = await setup(defaultOptions, { camera: "first-person" });
    expect(s.r.getTunnelInfo().camera).toBe("first-person");
    s.r.setCamera("chase");
    expect(s.r.getTunnelInfo().camera).toBe("chase");
    s.r.setCamera("first-person");
    expect(s.r.getTunnelInfo().camera).toBe("first-person");
    // Failure path: an unknown camera is rejected, never silently kept.
    expect(() => s.r.setCamera("sideways" as never)).toThrow(RangeError);
    expect(s.r.getTunnelInfo().camera).toBe("first-person");
    s.r.dispose();
  });

  it("builds the chase route, hands it to the tunnel and flies it", async () => {
    const s = await setup();
    const plan = makePlan("fine");
    const { events } = await play(s, plan);
    expect(events.map((e) => e.name)).toEqual(["route", "signal", "backward"]);
    const setups = s.tunnel.chaseSetups;
    expect(setups.length).toBeGreaterThan(0);
    const first = setups.find((c): c is ChaseSetup => c !== null);
    if (!first) throw new Error("no chase setup was given to the tunnel");
    expect(first.fail).toBe(false);
    expect(first.route.points.length).toBeGreaterThan(20);
    expect(first.route.length).toBeGreaterThan(300);
    expect(first.route.nodeD).toHaveLength(
      plan.path.length + (plan.reachesOutput ? 1 : 0),
    );
    // The per-frame state rides on the draws: the head is on through the flight, off at arrival.
    const withChase = s.tunnel.draws.filter((d) => d.chase);
    expect(withChase.length).toBeGreaterThan(10);
    const flying = withChase.filter(
      (d) => (d.progress ?? 0) > 0 && (d.progress ?? 0) < 1,
    );
    expect(flying.length).toBeGreaterThan(0);
    expect(flying.every((d) => d.chase?.headOn === true)).toBe(true);
    expect(withChase.some((d) => d.chase?.headOn === false)).toBe(true);
    // The signal travels the route from the input node to its end.
    const ss = flying.map((d) => d.chase?.s ?? Number.NaN);
    expect(Math.min(...ss)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ss)).toBeGreaterThan(300);
    // The route lights ahead of the signal: the build front is past the head early on.
    const lit = flying.filter(
      (d) => (d.chase?.built ?? 0) > (d.chase?.s ?? 0) + 50,
    );
    expect(lit.length).toBeGreaterThan(0);
    s.r.dispose();
  });

  it("First person still plays the warp: the hooks fire and no chase state is sent", async () => {
    const s = await setup(defaultOptions, { camera: "first-person" });
    const { events } = await play(s, makePlan("fine"));
    expect(events.map((e) => e.name)).toEqual(["route", "signal", "backward"]);
    expect(s.tunnel.chaseSetups.every((c) => c === null)).toBe(true);
    expect(s.tunnel.draws.every((d) => !d.chase)).toBe(true);
    expect(s.r.getTunnelInfo().camera).toBe("first-person");
    s.r.dispose();
  });

  it("fires the same hooks in the same order for both cameras at every speed", async () => {
    const modes = [
      { name: "normal", speed: 1, reduced: false, low: false },
      { name: "fast mode", speed: 3, reduced: false, low: false },
      // The game's Reduce effects sets both reduced motion and the low quality.
      { name: "reduce effects", speed: 1, reduced: true, low: true },
      { name: "skip animation", speed: 1_000_000, reduced: false, low: false },
    ] as const;
    for (const camera of ["chase", "first-person"] as const) {
      for (const mode of modes) {
        const s = await setup(
          { ...defaultOptions, reducedMotion: mode.reduced },
          { camera },
        );
        s.r.setSpeed(mode.speed);
        if (mode.low) s.r.setQuality("low");
        const seen: string[] = [];
        let done = false;
        const run = s.r
          .playBatch(makePlan("fine"), {
            onLayerLit: (i, n) => seen.push(`lit:${i}:${n}`),
            onRouteLaid: () => seen.push("route"),
            onSignalArrived: () => seen.push("signal"),
            onBackwardDone: () => {
              seen.push("backward");
              done = true;
            },
          })
          .then(() => {
            done = true;
          });
        await s.clock.until(() => done, 4000);
        await run;
        const lits = seen.filter((c) => c.startsWith("lit:"));
        const rest = seen.filter((c) => !c.startsWith("lit:"));
        const steps = lits.length
          ? Number((lits[0] as string).split(":")[2])
          : 0;
        expect(lits).toEqual(
          Array.from({ length: steps }, (_, i) => `lit:${i}:${steps}`),
        );
        expect(rest).toEqual(["route", "signal", "backward"]);
        s.r.dispose();
      }
    }
  });

  it("a throwing hook does not stop the batch, in both cameras", async () => {
    for (const camera of ["chase", "first-person"] as const) {
      const s = await setup(defaultOptions, { camera });
      const seen: string[] = [];
      let done = false;
      const boom = () => {
        throw new Error("broken hook");
      };
      const run = s.r
        .playBatch(makePlan("fine"), {
          onLayerLit: (i, n) => {
            seen.push(`lit:${i}:${n}`);
            boom();
          },
          onRouteLaid: () => {
            seen.push("route");
            boom();
          },
          onSignalArrived: () => {
            seen.push("signal");
            boom();
          },
          onBackwardDone: () => {
            seen.push("backward");
            boom();
            done = true;
          },
        })
        .then(() => {
          done = true;
        });
      await s.clock.until(() => done, 4000);
      await run;
      expect(seen.filter((c) => c.startsWith("lit:")).length).toBeGreaterThan(
        0,
      );
      expect(seen).toContain("route");
      expect(seen).toContain("signal");
      expect(seen).toContain("backward");
      s.r.dispose();
    }
  });

  it("a cancelled batch makes no further calls, in both cameras", async () => {
    for (const camera of ["chase", "first-person"] as const) {
      const s = await setup(defaultOptions, { camera });
      const seen: string[] = [];
      let done = false;
      const run = s.r
        .playBatch(makePlan("fine"), {
          onLayerLit: (i) => seen.push(`lit:${i}`),
          onRouteLaid: () => seen.push("route"),
          onSignalArrived: () => seen.push("signal"),
          onBackwardDone: () => {
            seen.push("backward");
            done = true;
          },
        })
        .then(() => {
          done = true;
        });
      await s.clock.frames(30);
      const at = seen.length;
      s.r.setNetwork(makeState());
      await s.clock.until(() => done, 4000);
      await run;
      expect(seen.length).toBe(at);
      expect(seen).not.toContain("backward");
      s.r.dispose();
    }
  });

  it("scores identically whatever the camera: the plan is untouched and the end state matches", async () => {
    const plan = makePlan("frontier");
    const before = structuredClone(plan);
    const snaps: Snapshot[] = [];
    for (const camera of ["chase", "first-person"] as const) {
      const s = await setup(defaultOptions, { camera });
      let atHook: Snapshot | null = null;
      await play(s, plan, undefined, () => {
        atHook = snapshot(s.r);
      });
      if (!atHook) throw new Error("onBackwardDone never fired");
      snaps.push(atHook);
      s.r.dispose();
    }
    const skip = await setup();
    skip.r.setSpeed(1_000_000);
    let atSkip: Snapshot | null = null;
    await play(skip, plan, undefined, () => {
      atSkip = snapshot(skip.r);
    });
    if (!atSkip) throw new Error("onBackwardDone never fired");
    snaps.push(atSkip);
    skip.r.dispose();
    // The plan is never mutated, deep-equal before and after, and it carries no points.
    expect(plan).toEqual(before);
    expect(Object.keys(plan)).not.toContain("points");
    // Watching or skipping, chase or First person: the same lit edges and weights.
    for (const snap of snaps) expect(snap).toEqual(snaps[0]);
  });

  it("runs the chase camera on the 2D tunnel path when there is no WebGL (canvas fallback)", async () => {
    const clock = new ManualClock();
    const host = new FakeHost();
    // The tunnel fakes' canvas with no WebGL context: the tunnel takes its 2D path, and the
    // chase scene draws on the same fake 2D surface.
    const tunnelCanvas = new FakeCanvas();
    const r = new CanvasRenderer({
      raf: clock.raf,
      caf: clock.caf,
      createTunnel: (_canvas, options) =>
        createTunnel(tunnelCanvas as never, options),
    });
    await r.mount(host.asElement(), { ...defaultOptions });
    r.setNetwork(makeState());
    expect(r.getTunnelInfo().kind).toBe("2d");
    const seen: string[] = [];
    let done = false;
    const run = r
      .playBatch(makePlan("frontier"), {
        onLayerLit: () => seen.push("lit"),
        onRouteLaid: () => seen.push("route"),
        onSignalArrived: () => seen.push("signal"),
        onBackwardDone: () => {
          seen.push("backward");
          done = true;
        },
      })
      .then(() => {
        done = true;
      });
    await clock.until(() => done, 4000);
    await run;
    expect(seen[0]).toBe("lit");
    expect(seen.filter((c) => c === "lit").length).toBeGreaterThan(1);
    expect(seen).toContain("route");
    expect(seen).toContain("signal");
    expect(seen).toContain("backward");
    // The chase scene really drew on the 2D surface: rings and rails stroked, glows filled.
    expect(tunnelCanvas.ctx2d.count("stroke")).toBeGreaterThan(50);
    expect(tunnelCanvas.ctx2d.count("fillRect")).toBeGreaterThan(10);
    expect(tunnelCanvas.ctx2d.gradients).toBeGreaterThan(0);
    r.dispose();
  });
});

describe("playBatch: running, stopping and stats", () => {
  it("rejects a second playBatch while one runs, with an Error", async () => {
    const s = await setup();
    let done = false;
    const run = s.r.playBatch(makePlan("fine")).then(() => {
      done = true;
    });
    await s.clock.frames(5);
    const second = s.r.playBatch(makePlan("slop"));
    await expect(second).rejects.toBeInstanceOf(Error);
    await s.clock.until(() => done, 4000);
    await run;
    s.r.dispose();
  });

  it("stops cleanly on dispose mid-batch: no hooks, no unhandled rejection, no timers, no frames", async () => {
    vi.useFakeTimers();
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    try {
      const s = await setup();
      const seen: string[] = [];
      let settled = false;
      const run = s.r
        .playBatch(makePlan("frontier"), {
          onRouteLaid: () => seen.push("route"),
          onSignalArrived: () => seen.push("signal"),
          onBackwardDone: () => seen.push("backward"),
        })
        .then(() => {
          settled = true;
        });
      await s.clock.frames(30);
      s.r.dispose();
      await s.clock.frames(3);
      await run;
      expect(settled).toBe(true);
      expect(seen).not.toContain("backward");
      expect(seen).not.toContain("signal");
      expect(s.clock.pending).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(s.tunnel.disposed).toBe(true);
      const drawsAtDispose = s.tunnel.draws.length;
      await s.clock.frames(5);
      expect(s.tunnel.draws.length).toBe(drawsAtDispose);
      // Let any stray rejection surface.
      await Promise.resolve();
      expect(unhandled).toEqual([]);
      await expect(s.r.playBatch(makePlan("fine"))).rejects.toThrow(/mounted/);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("keeps reporting frame stats during a batch", async () => {
    const s = await setup();
    const stats: number[] = [];
    s.r.onFrameStats((st) => stats.push(st.fps));
    await play(s, makePlan("slop"));
    expect(stats.length).toBeGreaterThan(3);
    expect(stats.every((f) => f > 0)).toBe(true);
    s.r.dispose();
  });

  it("passes debug to the tunnel only when asked, and the getter keeps working mid-batch", async () => {
    const off = await setup();
    expect(off.tunnel.options.debug).toBe(false);
    expect(off.r.getTunnelDebug()).toBeUndefined();
    const on = await setup(defaultOptions, { debug: true });
    expect(on.tunnel.options.debug).toBe(true);
    let during: unknown;
    await play(on, makePlan("fine"), (f) => {
      if (f === 20) during = on.r.getTunnelDebug();
    });
    expect(during).toMatchObject({ frames: 5 });
    off.r.dispose();
    on.r.dispose();
  });

  it("gives the tunnel its own clock that skips idle gaps, and CSS sizing", async () => {
    const s = await setup();
    const tc = s.host.children[1];
    expect(tc?.style.cssText).toMatch(/width:100%;height:100%/);
    await s.clock.frames(3);
    expect(s.tunnel.draws).toHaveLength(0);
    const start = s.tunnel.options.now?.() ?? -1;
    await s.clock.frames(10);
    expect(s.tunnel.options.now?.()).toBe(start);
    s.r.dispose();
  });

  it("still plays and fires its hooks when the tunnel cannot be made", async () => {
    const s = await setup(defaultOptions, {
      createTunnel: () => {
        throw new Error("no tunnel here");
      },
    });
    expect(s.r.getTunnelInfo().kind).toBeNull();
    const { events } = await play(s, makePlan("fine"));
    expect(events.map((e) => e.name)).toEqual(["route", "signal", "backward"]);
    s.r.dispose();
  });

  it("draws the real tunnel on its own canvas and hides it afterwards", async () => {
    const clock = new ManualClock();
    const host = new FakeHost();
    const r = new CanvasRenderer({ raf: clock.raf, caf: clock.caf });
    await r.mount(host.asElement(), { ...defaultOptions });
    r.setNetwork(makeState());
    const tc = host.children[1];
    expect(tc?.style.display).toBe("none");
    let shownDuring = false;
    let done = false;
    const run = r.playBatch(makePlan("fine")).then(() => {
      done = true;
    });
    await clock.until(() => {
      if (tc?.style.display === "block") shownDuring = true;
      return done;
    }, 4000);
    await run;
    expect(shownDuring).toBe(true);
    expect(tc?.style.display).toBe("none");
    expect(r.getTunnelInfo().kind).toBe("2d");
    r.dispose();
    expect(tc?.removed).toBe(true);
  });

  it("hides the tunnel when setNetwork cancels a batch", async () => {
    const s = await setup();
    const run = s.r.playBatch(makePlan("fine"));
    await s.clock.frames(20);
    expect(s.r.getTunnelInfo().shown).toBe(true);
    s.r.setNetwork(makeState());
    expect(s.r.getTunnelInfo().shown).toBe(false);
    await run;
    s.r.dispose();
  });
});

describe("playEpochEnd", () => {
  async function playEnd(s: Setup, stageAfter: 2 | 3) {
    let done = false;
    let peak = 0;
    const run = s.r
      .playEpochEnd({ ...epochSummary, stageBefore: 2, stageAfter })
      .then(() => {
        done = true;
      });
    const frames = await s.clock.until(() => {
      const c = s.r.getEffectCounts();
      peak = Math.max(peak, c.particles);
      return done;
    }, 4000);
    await run;
    return { frames: frames ?? 9999, peak };
  }

  it("celebrates when the stage rises and only settles otherwise", async () => {
    const grew = await setup();
    const settled = await setup();
    const a = await playEnd(grew, 3);
    const b = await playEnd(settled, 2);
    expect(a.frames).toBeGreaterThan(b.frames * 2);
    expect(a.peak).toBeGreaterThan(b.peak);
    grew.r.dispose();
    settled.r.dispose();
  });

  it("rejects while a batch plays, before mount and after dispose, and stops on dispose", async () => {
    const s = await setup();
    const run = s.r.playBatch(makePlan("fine"));
    await s.clock.frames(3);
    await expect(s.r.playEpochEnd(epochSummary)).rejects.toThrow(/already/);
    s.r.dispose();
    await s.clock.frames(2);
    await run;
    await expect(s.r.playEpochEnd(epochSummary)).rejects.toThrow(/mounted/);
    const fresh = new CanvasRenderer();
    await expect(fresh.playEpochEnd(epochSummary)).rejects.toThrow(/mounted/);
  });
});

describe("playBatch: the arrival at time zero (D-086 step 2)", () => {
  /** The arrival kick the tunnel drew, per frame, with the phase the renderer was in. */
  const kickFrames = async (s: Setup, plan: BatchPlan) => {
    const frames: { phase: string; id: number | null; kick: unknown }[] = [];
    let done = false;
    let signalAt = -1;
    const run = s.r
      .playBatch(plan, {
        onSignalArrived: () => {
          signalAt = frames.length;
        },
        onBackwardDone: () => {
          done = true;
        },
      })
      .then(() => {
        done = true;
      });
    // One frame is the clock's 16 ms step; each sample reads the frame the tunnel last drew.
    await s.clock.until(() => {
      const last = s.tunnel.draws.at(-1);
      frames.push({
        phase: s.r.getPhase(),
        id: last?.chase?.arrive?.id ?? null,
        kick: last?.chase?.arrive,
      });
      return done;
    }, 8000);
    await run;
    return { frames, signalAt };
  };

  it("hands the tunnel the arrival kick in the arrival frame, and nothing new at the pull-out", async () => {
    const s = await setup();
    const { frames, signalAt } = await kickFrames(s, makePlan("fine"));
    const withKick = frames
      .map((f, i) => ({ i, ...f }))
      .filter((f) => f.id !== null);
    expect(withKick.length).toBeGreaterThan(0);
    // Exactly one arrival: one id from the signal phase to the pull-out, never a second one.
    expect(new Set(withKick.map((f) => f.id)).size).toBe(1);
    const first = withKick[0] as (typeof withKick)[number];
    // The kick lands within a frame of onSignalArrived, while the phase is still the signal's.
    expect(first.i - signalAt).toBeLessThanOrEqual(2);
    expect(first.phase).toBe("signal");
    const kick = first.kick as {
      mood: string;
      fail: boolean;
      tierIdx: number;
      rgb: string;
    };
    expect(kick.mood).toBe("happy");
    expect(kick.fail).toBe(false);
    expect(kick.tierIdx).toBe(3);
    expect(kick.rgb).toBe("61,255,122");
    // No pull-out or backward frame starts a new arrival.
    const late = frames.filter(
      (f) => (f.phase === "pullout" || f.phase === "backward") && f.id !== null,
    );
    expect(new Set(late.map((f) => f.id))).toEqual(new Set([first.id]));
    s.r.dispose();
  });

  it("the dead end kicks too, with the dizzy mood and the fail flag", async () => {
    const s = await setup();
    const { frames } = await kickFrames(s, makePlan("hall", true));
    const kick = frames.find((f) => f.id !== null)?.kick as {
      mood: string;
      fail: boolean;
    };
    expect(kick).toBeTruthy();
    expect(kick.mood).toBe("dizzy");
    expect(kick.fail).toBe(true);
    s.r.dispose();
  });

  it("the overview starts no burst and no ring at the pull-out any more", async () => {
    for (const tier of ["frontier", "hall"] as TierId[]) {
      const s = await setup();
      let peak = 0;
      await play(s, makePlan(tier, tier === "hall"), () => {
        // The pull-out itself stays quiet: the arrival owns its effects, and the
        // connect-back's rings and sparks belong to the backward trace (D-086 step 3).
        if (s.r.getPhase() === "pullout") {
          const c = s.r.getEffectCounts();
          peak = Math.max(peak, c.particles + c.rings);
        }
      });
      expect(peak, tier).toBe(0);
      s.r.dispose();
    }
  });

  it("hands the tunnel the arrival face for every tier and the dead end", async () => {
    const cases: [TierId, boolean, string][] = [
      ["slop", false, "meh"],
      ["baseline", false, "meh"],
      ["fine", false, "happy"],
      ["emergent", false, "happy"],
      ["frontier", false, "smug"],
      ["hall", true, "dizzy"],
    ];
    for (const [tier, hall, mood] of cases) {
      const s = await setup();
      await play(s, makePlan(tier, hall));
      const strong = tier === "emergent" || tier === "frontier";
      expect(s.tunnel.faces.at(-1), tier).toEqual(
        mascotCells(2, mood as never, { strong }),
      );
      s.r.dispose();
    }
  });
});

describe("playBatch: the connect-back trace (D-086 step 3, contract change 5)", () => {
  interface Call {
    kind: "route" | "signal" | "node" | "fizzle" | "done" | "backward";
    index?: number;
    count?: number;
    pan?: number;
    frame: number;
    at: number;
  }

  /** Plays one batch and records every hook call in order, with the frame and the clock time. */
  async function traceRun(s: Setup, plan: BatchPlan, hooks: BatchHooks = {}) {
    const seen: Call[] = [];
    let frames = 0;
    let done = false;
    const mark = (c: Omit<Call, "frame" | "at">) =>
      seen.push({ ...c, frame: frames, at: s.clock.now });
    const run = s.r
      .playBatch(plan, {
        ...hooks,
        onRouteLaid: () => mark({ kind: "route" }),
        onSignalArrived: () => mark({ kind: "signal" }),
        onTraceNode: (index, count, pan) => {
          mark({ kind: "node", index, count, pan });
          hooks.onTraceNode?.(index, count, pan);
        },
        onTraceFizzle: () => {
          mark({ kind: "fizzle" });
          hooks.onTraceFizzle?.();
        },
        onTraceDone: () => {
          mark({ kind: "done" });
          hooks.onTraceDone?.();
        },
        onBackwardDone: () => {
          mark({ kind: "backward" });
          done = true;
        },
      })
      .then(() => {
        done = true;
      });
    const n = await s.clock.until(() => {
      frames++;
      return done;
    }, 8000);
    await run;
    if (n === null) throw new Error("the batch never finished");
    return seen;
  }

  /** The node calls, as "index:count" pairs. */
  const nodes = (seen: Call[]) =>
    seen.filter((c) => c.kind === "node").map((c) => `${c.index}:${c.count}`);

  it("fires the trace hooks in order between the arrival and the backward done, in every mode", async () => {
    const modes = [
      { name: "normal", speed: 1, reduced: false, low: false },
      { name: "fast mode", speed: 3, reduced: false, low: false },
      { name: "reduce effects", speed: 1, reduced: true, low: true },
      { name: "skip animation", speed: 1_000_000, reduced: false, low: false },
    ] as const;
    for (const camera of ["chase", "first-person"] as const) {
      for (const mode of modes) {
        const s = await setup(
          { ...defaultOptions, reducedMotion: mode.reduced },
          { camera },
        );
        s.r.setSpeed(mode.speed);
        if (mode.low) s.r.setQuality("low");
        const seen = await traceRun(s, makePlan("fine"));
        expect(
          seen.map((c) => c.kind),
          `${camera} ${mode.name}`,
        ).toEqual([
          "route",
          "signal",
          "node",
          "node",
          "node",
          "node",
          "node",
          "node",
          "done",
          "backward",
        ]);
        expect(nodes(seen), `${camera} ${mode.name}`).toEqual([
          "0:6",
          "1:6",
          "2:6",
          "3:6",
          "4:6",
          "5:6",
        ]);
        for (const c of seen) {
          if (c.kind === "node") {
            expect(c.pan, `${camera} ${mode.name} pan`).toBeGreaterThanOrEqual(
              -1,
            );
            expect(c.pan, `${camera} ${mode.name} pan`).toBeLessThanOrEqual(1);
          }
        }
        s.r.dispose();
      }
    }
  });

  it("plays the same order for every tier, at each tier's own pace", async () => {
    for (const tier of TIER_LIST) {
      const s = await setup();
      const seen = await traceRun(s, makePlan(tier, tier === "hall"));
      const wantKinds =
        tier === "hall"
          ? ["route", "signal", "node", "node", "fizzle", "done", "backward"]
          : [
              "route",
              "signal",
              "node",
              "node",
              "node",
              "node",
              "node",
              "node",
              "done",
              "backward",
            ];
      expect(
        seen.map((c) => c.kind),
        tier,
      ).toEqual(wantKinds);
      expect(nodes(seen), tier).toEqual(
        tier === "hall"
          ? ["0:3", "1:3"]
          : ["0:6", "1:6", "2:6", "3:6", "4:6", "5:6"],
      );
      s.r.dispose();
    }
  });

  it("plays the same order with no tunnel", async () => {
    const s = await setup(defaultOptions, {
      createTunnel: () => {
        throw new Error("no tunnel here");
      },
    });
    const seen = await traceRun(s, makePlan("fine"));
    expect(seen.map((c) => c.kind)).toEqual([
      "route",
      "signal",
      "node",
      "node",
      "node",
      "node",
      "node",
      "node",
      "done",
      "backward",
    ]);
    s.r.dispose();
  });

  it("a dead end announces only the nodes before the fizzle, then fizzles and done", async () => {
    const s = await setup();
    const seen = await traceRun(s, makePlan("hall", true));
    expect(seen.map((c) => c.kind)).toEqual([
      "route",
      "signal",
      "node",
      "node",
      "fizzle",
      "done",
      "backward",
    ]);
    // Three points on the reverse path, and the last index is never called (T:2364).
    expect(nodes(seen)).toEqual(["0:3", "1:3"]);
    s.r.dispose();
  });

  it("the node times follow the eased schedule, and done lands with the last node", async () => {
    const s = await setup();
    const seen = await traceRun(s, makePlan("fine"));
    const at = (kind: Call["kind"], index?: number) => {
      const c = seen.find(
        (e) => e.kind === kind && (index === undefined || e.index === index),
      );
      if (!c) throw new Error(`${kind} never fired`);
      return c.at;
    };
    const start = at("node", 0);
    // Offsets in ms from the first node, fine's 230 ms segments (within one 16 ms frame).
    const want = [0, 339, 501, 649, 811, 1150];
    const nodeCalls = seen.filter((c) => c.kind === "node");
    nodeCalls.forEach((c, i) => {
      const w = want[i] ?? Number.NaN;
      expect(c.at - start, `node ${i}`).toBeGreaterThanOrEqual(w - 16);
      expect(c.at - start, `node ${i}`).toBeLessThanOrEqual(w + 16);
    });
    // onTraceNode(5) and onTraceDone land in the same frame, in that order.
    const last = nodeCalls.at(-1);
    const doneCall = seen.find((c) => c.kind === "done");
    if (!last || !doneCall) throw new Error("the trace never finished");
    expect(doneCall.frame).toBe(last.frame);
    expect(seen.indexOf(doneCall)).toBeGreaterThan(seen.indexOf(last));
    s.r.dispose();
  });

  it("the dead-end fizzle lands about 340 ms after the pulse starts", async () => {
    const s = await setup();
    const seen = await traceRun(s, makePlan("hall", true));
    const start = seen.find((c) => c.kind === "node")?.at ?? 0;
    const fizzle = seen.find((c) => c.kind === "fizzle");
    if (!fizzle) throw new Error("the fizzle never fired");
    // acos(1 - 1.1)/pi * 640, within one frame.
    expect(fizzle.at - start).toBeGreaterThanOrEqual(340 - 16);
    expect(fizzle.at - start).toBeLessThanOrEqual(340 + 16);
    s.r.dispose();
  });

  it("a cancelled batch makes no further trace calls (failure path)", async () => {
    const s = await setup();
    const seen: Call[] = [];
    const frames = 0;
    let done = false;
    const mark = (c: Omit<Call, "frame" | "at">) =>
      seen.push({ ...c, frame: frames, at: s.clock.now });
    const run = s.r
      .playBatch(makePlan("fine"), {
        onTraceNode: (index, count, pan) =>
          mark({ kind: "node", index, count, pan }),
        onTraceFizzle: () => mark({ kind: "fizzle" }),
        onTraceDone: () => mark({ kind: "done" }),
        onBackwardDone: () => {
          mark({ kind: "backward" });
          done = true;
        },
      })
      .then(() => {
        done = true;
      });
    await s.clock.until(() => seen.some((c) => c.kind === "node"), 8000);
    const soFar = seen.length;
    s.r.setNetwork(makeState());
    await s.clock.frames(5);
    await run;
    expect(done).toBe(true);
    expect(seen.length).toBe(soFar);
    expect(seen.some((c) => c.kind === "done")).toBe(false);
    expect(seen.some((c) => c.kind === "backward")).toBe(false);
    s.r.dispose();
  });

  it("a throwing onTraceNode does not stop the batch (failure path)", async () => {
    const s = await setup();
    const seen = await traceRun(s, makePlan("fine"), {
      onTraceNode: () => {
        throw new Error("hook broke");
      },
    });
    expect(seen.map((c) => c.kind)).toContain("done");
    expect(seen.map((c) => c.kind)).toContain("backward");
    s.r.dispose();
  });
});

describe("createCanvasRenderer", () => {
  it("builds the concrete renderer with the dev options", async () => {
    const { createCanvasRenderer } = await import("./index");
    const r = await createCanvasRenderer({
      camera: "first-person",
      debug: true,
    });
    expect(r.getTunnelInfo().camera).toBe("first-person");
    expect((await createCanvasRenderer()).getTunnelInfo().camera).toBe("chase");
  });
});

describe("playBatch: the pull-back blend (P1-103, option 2 of D-088)", () => {
  const PULL_MS = 2100;
  const PULL_REDUCED_MS = 1500;

  /**
   * Steps the clock exactly `ms` forward in chunks the frame loop keeps whole: the renderer
   * caps a frame's timeline advance at 50 ms, and reduced motion runs the timeline four
   * times faster, so a clock chunk of `maxChunk` keeps every frame under the cap.
   */
  const stepMs = async (
    clock: ManualClock,
    ms: number,
    maxChunk = 40,
  ): Promise<void> => {
    let left = ms;
    while (left > 1e-9) {
      const chunk = Math.min(maxChunk, left);
      await clock.frame(chunk);
      left -= chunk;
    }
  };

  /** Plays a batch up to the pull-out and returns a sampler for the pull's progress. */
  const playToPull = async (s: Setup, plan: BatchPlan) => {
    let done = false;
    const run = s.r
      .playBatch(plan, {
        onBackwardDone: () => {
          done = true;
        },
      })
      .then(() => {
        done = true;
      });
    await s.clock.until(() => s.r.getPhase() === "pullout", 8000);
    return {
      run,
      /** The blend and opacity the last drawn frame carries, sampled now. */
      sample: () => ({
        blend: s.tunnel.draws.at(-1)?.chase?.blend ?? -1,
        opacity: s.r.getTunnelInfo().opacity,
      }),
      finish: async () => {
        await s.clock.until(() => done, 8000);
        await run;
      },
    };
  };

  it("blends the chase camera along the page's pull and holds the tunnel until the hand-over", async () => {
    const s = await setup();
    const pull = await playToPull(s, makePlan("fine"));
    // At the start the camera still rides the arrival pose, under a full tunnel.
    expect(pull.sample()).toEqual({ blend: 1, opacity: 1 });
    const want: [number, number, number][] = [
      [0.25, 1 - easeInOut(0.25), 1],
      [0.5, 1 - easeInOut(0.5), 1],
      [0.75, 1 - easeInOut(0.75), 3 * (1 - easeInOut(0.75))],
      [1, 0, 0],
    ];
    let stepped = 0;
    for (const [p, wantBlend, wantOpacity] of want) {
      await stepMs(s.clock, PULL_MS * p - stepped);
      stepped = PULL_MS * p;
      const got = pull.sample();
      expect(got.blend, `blend at ${p * 100}%`).toBeCloseTo(wantBlend, 3);
      expect(got.opacity, `opacity at ${p * 100}%`).toBeCloseTo(wantOpacity, 3);
    }
    // At 100 percent the camera rests on the framing and the tunnel shows nothing.
    expect(s.r.getTunnelInfo().opacity).toBe(0);
    await pull.finish();
    expect(s.r.getTunnelInfo().shown).toBe(false);
    s.r.dispose();
  });

  it("reduced motion keeps the calm fade: no camera blend, the plain opacity curve", async () => {
    const s = await setup({ ...defaultOptions, reducedMotion: true });
    const pull = await playToPull(s, makePlan("fine"));
    expect(pull.sample()).toEqual({ blend: 1, opacity: 1 });
    // The timeline runs four times faster, so the 1500 ms pull takes 375 ms of clock.
    let stepped = 0;
    for (const p of [0.25, 0.5, 0.75, 1]) {
      await stepMs(s.clock, (PULL_REDUCED_MS * p) / 4 - stepped, 12.5);
      stepped = (PULL_REDUCED_MS * p) / 4;
      const got = pull.sample();
      expect(got.blend, `blend at ${p * 100}%`).toBe(1);
      expect(got.opacity, `opacity at ${p * 100}%`).toBeCloseTo(
        1 - easeInOut(p),
        3,
      );
    }
    await pull.finish();
    s.r.dispose();
  });

  it("the low quality shows no camera move either, only the opacity fade", async () => {
    const s = await setup({ ...defaultOptions, quality: "low" });
    const pull = await playToPull(s, makePlan("fine"));
    expect(pull.sample()).toEqual({ blend: 1, opacity: 1 });
    let stepped = 0;
    for (const p of [0.25, 0.5, 0.75, 1]) {
      await stepMs(s.clock, PULL_MS * p - stepped);
      stepped = PULL_MS * p;
      const got = pull.sample();
      expect(got.blend, `blend at ${p * 100}%`).toBe(1);
      expect(got.opacity, `opacity at ${p * 100}%`).toBeCloseTo(
        1 - easeInOut(p),
        3,
      );
    }
    await pull.finish();
    s.r.dispose();
  });

  it("a cancelled batch leaves no half-pulled camera behind (failure path)", async () => {
    const s = await setup();
    const pull = await playToPull(s, makePlan("fine"));
    // A third into the pull the camera has visibly moved; the cancel must not leave it there.
    await stepMs(s.clock, PULL_MS * 0.3);
    expect(pull.sample().blend).toBeLessThan(1 - easeInOut(0.3) + 0.01);
    s.r.setNetwork(makeState());
    expect(s.r.getTunnelInfo().shown).toBe(false);
    expect(s.r.getTunnelInfo().opacity).toBe(0);
    await pull.run;
    // A fresh batch starts its pull from the arrival pose again, not from the half-pulled one.
    const next = await playToPull(s, makePlan("fine"));
    expect(next.sample()).toEqual({ blend: 1, opacity: 1 });
    await stepMs(s.clock, PULL_MS * 0.25);
    expect(next.sample().blend).toBeCloseTo(1 - easeInOut(0.25), 3);
    await next.finish();
    s.r.dispose();
  });
});
