import type { BatchHooks, BatchPlan, EpochSummary } from "@hebbel/contracts";
import type { LabRenderer } from "./labController";

type HookKey = "onRouteLaid" | "onSignalArrived" | "onBackwardDone";

export interface FakeLab extends LabRenderer {
  calls: string[];
  speeds: number[];
  /** Resolves the playBatch in flight. */
  finish(): void;
  /** Makes the named method throw. */
  failOn: string | null;
  rejectBatch: Error | null;
  hooksToFire: HookKey[];
}

/** A renderer stand-in for tests. playBatch waits for finish() so tests can look mid-batch. */
export function fakeLab(): FakeLab {
  let release: (() => void) | null = null;
  const state = { failOn: null as string | null };
  const check = (name: string) => {
    if (state.failOn === name) throw new Error(`${name} broke`);
  };
  const f: FakeLab = {
    calls: [],
    speeds: [],
    get failOn() {
      return state.failOn;
    },
    set failOn(v) {
      state.failOn = v;
    },
    rejectBatch: null,
    hooksToFire: ["onRouteLaid", "onSignalArrived", "onBackwardDone"],
    finish: () => release?.(),
    setNetwork() {
      f.calls.push("setNetwork");
      check("setNetwork");
    },
    setMascot(m) {
      f.calls.push(`setMascot:${m.stage}:${m.mood}`);
      check("setMascot");
    },
    async playBatch(_plan: BatchPlan, hooks?: BatchHooks) {
      f.calls.push("playBatch");
      for (const h of f.hooksToFire) hooks?.[h]?.();
      if (f.rejectBatch) throw f.rejectBatch;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    async playEpochEnd(_s: EpochSummary) {
      f.calls.push("playEpochEnd");
    },
    setSpeed(n) {
      f.speeds.push(n);
    },
    setQuality(q) {
      f.calls.push(`setQuality:${q}`);
    },
    setCamera(c) {
      f.calls.push(`setCamera:${c}`);
      check("setCamera");
    },
    devShowExpressions(on) {
      f.calls.push(`sheet:${on}`);
    },
  };
  return f;
}
