import type { MascotMood, SceneRenderer } from "@hebbel/contracts";
import { FakeHost, ManualClock } from "./fake-dom";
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

async function mounted(create: CreateRenderer): Promise<{
  env: ConformanceEnv;
  renderer: SceneRenderer;
}> {
  const env: ConformanceEnv = {
    host: new FakeHost(),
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
  for (const mood of MOODS) {
    renderer.setMascot({ stage: 4, mood });
  }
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
