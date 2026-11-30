import type { MascotMood, SceneRenderer } from "@hebbel/contracts";
import { type FakeCanvas, FakeHost, ManualClock } from "./fake-dom";
import { defaultOptions, epochSummary, makePlan, makeState } from "./fixtures";

/** What a renderer under test gets: a fake host and a clock to build itself on. */
export interface ConformanceEnv {
  host: FakeHost;
  clock: ManualClock;
}

export type CreateRenderer = (
  env: ConformanceEnv,
) => SceneRenderer | Promise<SceneRenderer>;

export const REQUIRED_METHODS = [
  "mount",
  "resize",
  "setNetwork",
  "setMascot",
  "playBatch",
  "playEpochEnd",
  "setSpeed",
  "setQuality",
  "snapshot",
  "dispose",
] as const;

export const VALID_IDS = ["canvas"];

export const MOODS: readonly MascotMood[] = [
  "awake",
  "meh",
  "sad",
  "sleep",
  "happy",
  "listen",
  "think",
  "smug",
  "dizzy",
  "dim",
];

/** Every check returns a list of problems. An empty list means it passed. */
export type Problems = string[];

async function mounted(
  create: CreateRenderer,
  host: FakeHost = new FakeHost(),
): Promise<{
  env: ConformanceEnv;
  renderer: SceneRenderer;
}> {
  const env: ConformanceEnv = {
    host,
    clock: new ManualClock(),
  };
  const renderer = await create(env);
  await renderer.mount(env.host.asElement(), { ...defaultOptions });
  renderer.resize(390, 844, 2);
  renderer.setNetwork(makeState());
  renderer.setMascot({ stage: 2, mood: "awake" });
  return { env, renderer };
}

export async function checkMethods(create: CreateRenderer): Promise<Problems> {
  const problems: Problems = [];
  const env: ConformanceEnv = {
    host: new FakeHost(),
    clock: new ManualClock(),
  };
  const renderer = await create(env);
  const bag = renderer as unknown as Record<string, unknown>;
  for (const m of REQUIRED_METHODS) {
    if (typeof bag[m] !== "function") problems.push(`missing method ${m}`);
  }
  if (!VALID_IDS.includes(renderer.id))
    problems.push(`id "${String(renderer.id)}" is not canvas`);
  if (
    typeof bag.onFrameStats !== "undefined" &&
    typeof bag.onFrameStats !== "function"
  ) {
    problems.push("onFrameStats must be a function when present");
  }
  return problems;
}

export type HookName = "route" | "signal" | "backward";

/** The three hooks fire once each, in order, before playBatch resolves, and never together. */
export async function checkHookOrder(
  create: CreateRenderer,
): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  for (const hallucination of [false, true]) {
    const seen: HookName[] = [];
    const frameAt: number[] = [];
    let resolved = false;
    let resolvedAt = -1;
    const run = renderer
      .playBatch(makePlan(hallucination ? "hall" : "frontier", hallucination), {
        onRouteLaid: () => {
          seen.push("route");
          frameAt.push(env.clock.now);
        },
        onSignalArrived: () => {
          seen.push("signal");
          frameAt.push(env.clock.now);
        },
        onBackwardDone: () => {
          seen.push("backward");
          frameAt.push(env.clock.now);
        },
      })
      .then(() => {
        resolved = true;
        resolvedAt = env.clock.now;
      });
    if (seen.length > 0) problems.push("a hook ran before the first frame");
    const frames = await env.clock.until(() => resolved, 4000);
    await run;
    const label = hallucination ? "hallucination" : "normal batch";
    if (frames === null) problems.push(`${label}: playBatch never resolved`);
    if (seen.join(",") !== "route,signal,backward") {
      problems.push(
        `${label}: hooks fired as [${seen.join(",")}], expected [route,signal,backward]`,
      );
    }
    if (resolvedAt - (frameAt[2] ?? Number.POSITIVE_INFINITY) > 48) {
      problems.push(
        `${label}: playBatch resolved ${resolvedAt - (frameAt[2] ?? 0)} ms after onBackwardDone, expected right after`,
      );
    }
    for (let i = 1; i < frameAt.length; i++) {
      if ((frameAt[i] ?? 0) <= (frameAt[i - 1] ?? 0)) {
        problems.push(
          `${label}: hooks ${seen[i - 1]} and ${seen[i]} fired on the same frame`,
        );
      }
    }
  }
  // Hooks are optional.
  let done = false;
  const quiet = renderer.playBatch(makePlan("slop")).then(() => {
    done = true;
  });
  await env.clock.until(() => done, 4000);
  await quiet;
  if (!done) problems.push("playBatch without hooks never resolved");
  renderer.dispose();
  return problems;
}

/**
 * The optional per-layer hook (contract change 4): once per lit segment, in order, all before
 * onRouteLaid, with `steps` the number of distinct layers in `plan.activeEdges`. A renderer
 * that never calls the hook is conformant without it, so the check skips for one.
 */
export async function checkLayerLit(create: CreateRenderer): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  for (const hallucination of [false, true]) {
    const plan = makePlan(hallucination ? "hall" : "fine", hallucination);
    const calls: { step: number; steps: number }[] = [];
    let routeAt = -1;
    let resolved = false;
    const run = renderer
      .playBatch(plan, {
        onLayerLit: (step, steps) => calls.push({ step, steps }),
        onRouteLaid: () => {
          routeAt = calls.length;
        },
      })
      .then(() => {
        resolved = true;
      });
    const frames = await env.clock.until(() => resolved, 6000);
    await run;
    const label = hallucination ? "dead end" : "normal batch";
    if (frames === null) {
      problems.push(`${label}: playBatch never resolved`);
      continue;
    }
    // The hook is optional: a renderer that never calls it skips this check.
    if (calls.length === 0) continue;
    const want = new Set(plan.activeEdges.map((e) => e.layer)).size;
    if (calls.length !== want) {
      problems.push(
        `${label}: onLayerLit fired ${calls.length} times, expected ${want}`,
      );
    }
    calls.forEach((c, i) => {
      if (c.step !== i)
        problems.push(`${label}: call ${i} carried step ${c.step}`);
      if (c.steps !== want)
        problems.push(
          `${label}: call ${i} carried steps ${c.steps}, expected ${want}`,
        );
    });
    if (routeAt !== calls.length) {
      problems.push(
        `${label}: onRouteLaid fired with ${routeAt} layer call(s) before it, expected ${calls.length}`,
      );
    }
  }
  renderer.dispose();
  return problems;
}

/**
 * The optional trace hooks (contract change 5): the connect-back's node calls run in order,
 * strictly increasing from 0, all between the arrival and onBackwardDone, with a constant
 * count of at least 2 and a pan from -1 to 1. A success calls every index and never fizzles;
 * a dead end fizzles once, after the last node and before done, so the last index is never
 * called. Done fires exactly once. A renderer that never calls the hooks is conformant
 * without them, so the check skips for one.
 */
export async function checkTraceHooks(
  create: CreateRenderer,
): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  for (const hallucination of [false, true]) {
    const plan = makePlan(hallucination ? "hall" : "fine", hallucination);
    const seen: { kind: string; index: number; count: number; pan: number }[] =
      [];
    let resolved = false;
    const run = renderer
      .playBatch(plan, {
        onSignalArrived: () =>
          seen.push({ kind: "signal", index: 0, count: 0, pan: 0 }),
        onTraceNode: (index, count, pan) =>
          seen.push({ kind: "node", index, count, pan }),
        onTraceFizzle: () =>
          seen.push({ kind: "fizzle", index: 0, count: 0, pan: 0 }),
        onTraceDone: () =>
          seen.push({ kind: "done", index: 0, count: 0, pan: 0 }),
        onBackwardDone: () =>
          seen.push({ kind: "backward", index: 0, count: 0, pan: 0 }),
      })
      .then(() => {
        resolved = true;
      });
    const frames = await env.clock.until(() => resolved, 6000);
    await run;
    const label = hallucination ? "dead end" : "normal batch";
    if (frames === null) {
      problems.push(`${label}: playBatch never resolved`);
      continue;
    }
    const nodes = seen.filter((s) => s.kind === "node");
    const others = seen.filter((s) => s.kind === "fizzle" || s.kind === "done");
    // The hooks are optional: a renderer that never calls them skips this check.
    if (nodes.length === 0 && others.length === 0) continue;
    const kinds = seen.map((s) => s.kind);
    const signalAt = kinds.indexOf("signal");
    const backAt = kinds.lastIndexOf("backward");
    if (signalAt < 0 || backAt < 0) {
      problems.push(
        `${label}: the trace hooks ran without signal and backward`,
      );
      continue;
    }
    seen.forEach((s, i) => {
      if (
        (s.kind === "node" || s.kind === "fizzle" || s.kind === "done") &&
        (i < signalAt || i > backAt)
      ) {
        problems.push(
          `${label}: a ${s.kind} call fired outside the arrival and onBackwardDone`,
        );
      }
    });
    // The node calls: strictly increasing from 0, at most once each, one count, a pan in range.
    let lastIndex = -1;
    nodes.forEach((s, i) => {
      if (s.index !== i)
        problems.push(
          `${label}: node call ${i} carried index ${s.index}, expected ${i}`,
        );
      if (s.index <= lastIndex)
        problems.push(`${label}: the node indices are not strictly increasing`);
      lastIndex = s.index;
      if (!Number.isInteger(s.count) || s.count < 2)
        problems.push(
          `${label}: node call ${i} carried count ${s.count}, expected at least 2`,
        );
      if (s.pan < -1 || s.pan > 1 || !Number.isFinite(s.pan))
        problems.push(
          `${label}: node call ${i} carried pan ${s.pan}, expected -1 to 1`,
        );
    });
    const counts = new Set(nodes.map((s) => s.count));
    if (counts.size > 1)
      problems.push(`${label}: the node calls disagree about count`);
    const count = nodes[0]?.count ?? 0;
    const fizzles = seen.filter((s) => s.kind === "fizzle");
    const dones = seen.filter((s) => s.kind === "done");
    if (!hallucination) {
      if (fizzles.length > 0)
        problems.push(
          `${label}: onTraceFizzle fired for a batch that reaches the output`,
        );
      if (count >= 2 && nodes.length !== count)
        problems.push(
          `${label}: ${nodes.length} node calls for count ${count}, expected every index`,
        );
    } else {
      if (fizzles.length !== 1)
        problems.push(
          `${label}: onTraceFizzle fired ${fizzles.length} times, expected once`,
        );
      const lastNode = kinds.lastIndexOf("node");
      const fizzleAt = kinds.indexOf("fizzle");
      if (fizzleAt < lastNode)
        problems.push(`${label}: the fizzle fired before the last node`);
      if (count >= 2 && nodes.length >= count)
        problems.push(
          `${label}: the last index fired for a dead end, expected it never called`,
        );
    }
    if (dones.length !== 1)
      problems.push(
        `${label}: onTraceDone fired ${dones.length} times, expected once`,
      );
    const doneAt = kinds.indexOf("done");
    const doneFizzleAt = kinds.indexOf("fizzle");
    if (doneAt >= 0 && doneAt < kinds.lastIndexOf("node"))
      problems.push(`${label}: onTraceDone fired before the last node`);
    if (doneAt >= 0 && doneFizzleAt > doneAt)
      problems.push(`${label}: the fizzle fired after onTraceDone`);
  }
  renderer.dispose();
  return problems;
}

/**
 * One batch at a time: a second playBatch while one runs rejects with an Error, the first one
 * still plays to the end with its hooks in order, and the next batch is accepted afterwards.
 */
export async function checkOneBatchAtATime(
  create: CreateRenderer,
): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  const seen: string[] = [];
  let done = false;
  const first = renderer
    .playBatch(makePlan("fine"), {
      onRouteLaid: () => seen.push("route"),
      onSignalArrived: () => seen.push("signal"),
      onBackwardDone: () => seen.push("backward"),
    })
    .then(() => {
      done = true;
    });
  await env.clock.frames(3);
  let rejection: unknown = null;
  const second = renderer.playBatch(makePlan("slop"), {
    onRouteLaid: () => seen.push("second"),
  });
  second.catch((err: unknown) => {
    rejection = err;
  });
  await env.clock.frames(2);
  if (!(rejection instanceof Error))
    problems.push(
      "a second playBatch while one runs must reject with an Error",
    );
  const frames = await env.clock.until(() => done, 4000);
  await first;
  if (frames === null) problems.push("the first batch never finished");
  if (seen.join(",") !== "route,signal,backward") {
    problems.push(
      `after a rejected second batch the hooks fired as [${seen.join(",")}], expected [route,signal,backward]`,
    );
  }
  let again = false;
  const next = renderer.playBatch(makePlan("slop")).then(() => {
    again = true;
  });
  await env.clock.until(() => again, 4000);
  await next;
  if (!again)
    problems.push("a new batch was not accepted after the first one ended");
  renderer.dispose();
  return problems;
}

async function framesForBatch(
  env: ConformanceEnv,
  renderer: SceneRenderer,
): Promise<number | null> {
  let done = false;
  const run = renderer.playBatch(makePlan("emergent")).then(() => {
    done = true;
  });
  const frames = await env.clock.until(() => done, 6000);
  await run;
  return frames;
}

/** Speed scaling: 3 times faster takes about a third of the frames, and a huge value skips ahead. */
export async function checkSpeedScaling(
  create: CreateRenderer,
): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  renderer.setSpeed(1);
  const normal = await framesForBatch(env, renderer);
  renderer.setSpeed(3);
  const fast = await framesForBatch(env, renderer);
  renderer.setSpeed(1_000_000);
  const skip = await framesForBatch(env, renderer);
  if (normal === null || fast === null || skip === null) {
    problems.push("a batch never finished while measuring speed");
  } else {
    const ratio = normal / Math.max(1, fast);
    if (ratio < 2 || ratio > 4) {
      problems.push(
        `speed 3 took ${fast} frames against ${normal} at speed 1 (ratio ${ratio.toFixed(2)}, expected 2 to 4)`,
      );
    }
    if (skip > 60)
      problems.push(`a very large speed still took ${skip} frames`);
    if (skip >= fast)
      problems.push("a very large speed was not faster than speed 3");
  }
  let threw = false;
  try {
    renderer.setSpeed(0);
  } catch {
    threw = true;
  }
  if (!threw)
    problems.push("setSpeed(0) should reject a non-positive multiplier");
  renderer.dispose();
  return problems;
}

/** dispose releases the animation loop and settles anything still playing. */
export async function checkDispose(create: CreateRenderer): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  if (env.clock.pending < 1)
    problems.push("no animation frame was scheduled after mount");
  let settled = false;
  const running = renderer.playBatch(makePlan("frontier")).then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await env.clock.frames(5);
  renderer.dispose();
  if (env.clock.pending !== 0)
    problems.push(
      `${env.clock.pending} animation frame(s) still scheduled after dispose`,
    );
  await env.clock.frames(3);
  // A renderer that leaves the promise hanging must produce a problem, not hang the test.
  await Promise.race([
    running,
    new Promise<void>((res) => setTimeout(res, 50)),
  ]);
  if (!settled) problems.push("playBatch was left hanging after dispose");
  if (env.clock.pending !== 0)
    problems.push("the loop restarted after dispose");
  for (const c of env.host.created) {
    if (c.listenerCount > 0)
      problems.push(
        `${c.listenerCount} event listener(s) still attached after dispose`,
      );
  }
  try {
    renderer.dispose();
    renderer.setSpeed(2);
    renderer.setQuality("low");
  } catch (err) {
    problems.push(`calls after dispose threw: ${String(err)}`);
  }
  return problems;
}

/** The remaining contract surface works and fails cleanly. */
export async function checkSurface(create: CreateRenderer): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  renderer.setQuality("low");
  renderer.setQuality("high");
  // Draw a frame for every stage and mood, so each face is really painted, not only the last one.
  for (const stage of [0, 1, 2, 3, 4] as const) {
    for (const mood of MOODS) {
      renderer.setMascot({ stage, mood });
      await env.clock.frame();
    }
  }
  renderer.setMascot({ stage: 4, mood: "awake" });
  await env.clock.frames(3);
  let blob: Blob | null = null;
  try {
    blob = await renderer.snapshot();
  } catch (err) {
    problems.push(`snapshot failed: ${String(err)}`);
  }
  if (blob && blob.size === 0) problems.push("snapshot returned an empty blob");
  let done = false;
  const run = renderer.playEpochEnd(epochSummary).then(() => {
    done = true;
  });
  const frames = await env.clock.until(() => done, 4000);
  await run;
  if (frames === null) problems.push("playEpochEnd never resolved");
  let rejected = false;
  const bad = makePlan("fine");
  bad.path = [{ layer: 99, index: 0 }];
  try {
    await renderer.playBatch(bad);
  } catch {
    rejected = true;
  }
  if (!rejected)
    problems.push(
      "playBatch should reject a plan that points outside the network",
    );
  renderer.dispose();
  return problems;
}

/** The main canvas, when the renderer made one. */
function mainCanvas(host: FakeHost): FakeCanvas | undefined {
  return host.children[0];
}

/**
 * The picture fills its host and keeps clear of the interface. It must mount, draw and resize with
 * valid insets, with garbage insets, and when the insets change while it runs. With no WebGL on the
 * fake canvas, mount must still succeed.
 */
export async function checkInsets(create: CreateRenderer): Promise<Problems> {
  const problems: Problems = [];
  const cases: {
    label: string;
    top?: string | number;
    bottom?: string | number;
  }[] = [
    { label: "no insets" },
    { label: "valid insets", top: 64, bottom: 170 },
    { label: "pixel strings", top: "48px", bottom: "120.5px" },
    { label: "garbage insets", top: "auto", bottom: "-40px" },
    { label: "empty and odd insets", top: "", bottom: "calc(1px + 2px)" },
    { label: "huge insets", top: 9000, bottom: 9000 },
  ];
  for (const c of cases) {
    const host = new FakeHost();
    if (c.top !== undefined || c.bottom !== undefined)
      host.setInsets(c.top, c.bottom);
    try {
      const { env, renderer } = await mounted(create, host);
      await env.clock.frames(3);
      host.setInsets(80, 200);
      renderer.resize(360, 640, 3);
      await env.clock.frames(2);
      host.style.setProperty("--hb-vh", "400px");
      await env.clock.frames(2);
      host.style.setProperty("--hb-vh", "garbage");
      await env.clock.frames(2);
      host.setInsets("nonsense", -1);
      renderer.resize(1440, 900, 1);
      await env.clock.frames(2);
      const blob = await renderer.snapshot();
      if (blob.size === 0) problems.push(`${c.label}: empty snapshot`);
      renderer.dispose();
    } catch (err) {
      problems.push(`${c.label}: ${String(err)}`);
    }
  }
  return problems;
}

/** A finger drag turns the picture, and page scroll still works: touch-action pan-y. */
export async function checkDrag(create: CreateRenderer): Promise<Problems> {
  const problems: Problems = [];
  const { env, renderer } = await mounted(create);
  const canvas = mainCanvas(env.host);
  if (canvas) {
    if (canvas.touchAction !== "pan-y")
      problems.push(
        `touch-action is "${canvas.touchAction}", expected pan-y so the page still scrolls`,
      );
    try {
      canvas.fire("pointerdown", { clientX: 100, clientY: 300 });
      for (let i = 1; i <= 8; i++) {
        canvas.fire("pointermove", { clientX: 100 + i * 20, clientY: 300 });
        await env.clock.frame();
      }
      canvas.fire("pointerup", { clientX: 260, clientY: 300 });
      canvas.fire("pointermove", { clientX: 10, clientY: 10 });
      canvas.fire("pointercancel");
      canvas.fire("pointerdown", {
        pointerId: 7,
        pointerType: "mouse",
        button: 2,
      });
      // A very long drag must not break the picture.
      canvas.fire("pointerdown", { clientX: 0, clientY: 0 });
      canvas.fire("pointermove", { clientX: 1e7, clientY: -1e7 });
      canvas.fire("pointermove", { clientX: Number.NaN, clientY: Number.NaN });
      canvas.fire("pointerup");
      await env.clock.frames(3);
      await renderer.snapshot();
    } catch (err) {
      problems.push(`drag threw: ${String(err)}`);
    }
  }
  renderer.dispose();
  return problems;
}
