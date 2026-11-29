import type {
  AnswerResponse,
  BatchHooks,
  BatchPlan,
  EpochSummary,
  MascotVisual,
  NetworkVisualState,
  SceneRenderer,
  TierId,
} from "@hebbel/contracts";
import { day } from "@hebbel/contracts/src/fixtures";
import { createMemoryStorage, type StateStorage } from "@hebbel/game-core";
import { type Mock, vi } from "vitest";
import type { ApiClient } from "../game/api";
import {
  createSessionController,
  type SessionController,
} from "../game/session";
import { PlayDirector } from "./director";
import { readTotals } from "./saved";

export const T0 = Date.parse("2026-12-01T12:00:00Z");
const RARITY = { estimated: false, sharePct: 4, top: [] };
const POINTS: Record<TierId, number> = {
  hall: 0,
  slop: 5,
  baseline: 20,
  fine: 45,
  emergent: 70,
  frontier: 100,
};

export function publicDay() {
  return {
    dayId: "2026-12-01",
    number: 12,
    prompts: day().prompts.map((p) => ({
      id: p.id,
      position: p.position,
      text: p.text,
      category: p.category,
    })),
    timerSeconds: 25,
    contentVersion: "v1",
  };
}

export function scoredResp(tier: TierId): AnswerResponse {
  return {
    kind: "scored",
    tier,
    points: POINTS[tier],
    weight: 0.3,
    lossFactor: 1,
    display: "Shown name",
    rarity: RARITY,
    scoredBy: "bank",
    contentVersion: "v1",
  };
}

export type Call = string;

/** A renderer that logs its calls and plays only when the test says so. It rejects overlap, like the real one. */
export interface FakeScene {
  r: SceneRenderer;
  fake: {
    setNetwork: Mock<(s: NetworkVisualState) => void>;
    setMascot: Mock<(m: MascotVisual) => void>;
    playBatch: Mock<(plan: BatchPlan, h?: BatchHooks) => Promise<void>>;
    playEpochEnd: Mock<(s: EpochSummary) => Promise<void>>;
    setSpeed: Mock<(n: number) => void>;
    setQuality: Mock<(q: string) => void>;
    dispose: Mock<() => void>;
  };
  log: Call[];
  networks: NetworkVisualState[];
  mascots: MascotVisual[];
  finish(): void;
  stats(frameMs: number): void;
  readonly playing: boolean;
}

export function fakeRenderer(): FakeScene {
  const log: Call[] = [];
  const networks: NetworkVisualState[] = [];
  const mascots: MascotVisual[] = [];
  let busy = false;
  let resolveBatch: (() => void) | null = null;
  let hooks: BatchHooks | undefined;
  let statsCb: ((s: { fps: number; frameMs: number }) => void) | undefined;
  const r = {
    id: "canvas" as const,
    mount: vi.fn(async () => {}),
    resize: vi.fn(),
    setNetwork: vi.fn((s: NetworkVisualState) => {
      log.push("setNetwork");
      networks.push(s);
      // Like the real renderer: a new network cancels the play in progress.
      if (resolveBatch) {
        const f = resolveBatch;
        resolveBatch = null;
        busy = false;
        f();
      }
    }),
    setMascot: vi.fn((m: MascotVisual) => {
      log.push(`setMascot:${m.mood}`);
      mascots.push(m);
    }),
    playBatch: vi.fn((_plan: BatchPlan, h?: BatchHooks) => {
      if (busy) return Promise.reject(new Error("already playing"));
      busy = true;
      hooks = h;
      log.push("playBatch");
      return new Promise<void>((resolve) => {
        resolveBatch = () => {
          log.push("playBatch:resolved");
          resolve();
        };
      });
    }),
    playEpochEnd: vi.fn((_s: EpochSummary) => {
      if (busy) return Promise.reject(new Error("already playing"));
      busy = true;
      log.push("playEpochEnd");
      return new Promise<void>((resolve) => {
        resolveBatch = () => {
          log.push("playEpochEnd:resolved");
          resolve();
        };
      });
    }),
    setSpeed: vi.fn((n: number) => log.push(`setSpeed:${n}`)),
    setQuality: vi.fn((q: string) => log.push(`setQuality:${q}`)),
    snapshot: vi.fn(),
    onFrameStats: vi.fn((cb: typeof statsCb) => {
      statsCb = cb;
    }),
    dispose: vi.fn(),
  };
  return {
    r: r as unknown as SceneRenderer,
    fake: r as unknown as FakeScene["fake"],
    log,
    networks,
    mascots,
    /** Ends the current play the way the real renderer does: the last thing is the backward hook. */
    finish() {
      hooks?.onRouteLaid?.();
      hooks?.onSignalArrived?.();
      hooks?.onBackwardDone?.();
      const f = resolveBatch;
      resolveBatch = null;
      busy = false;
      f?.();
    },
    stats(frameMs: number) {
      statsCb?.({ fps: 1000 / frameMs, frameMs });
    },
    get playing() {
      return busy;
    },
  };
}

export async function flush(n = 10): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

export interface Harness {
  controller: SessionController;
  director: PlayDirector;
  api: {
    getToday: Mock<ApiClient["getToday"]>;
    getDay: Mock<ApiClient["getDay"]>;
    answer: Mock<ApiClient["answer"]>;
    timeout: Mock<ApiClient["timeout"]>;
  };
  storage: StateStorage;
  timers: { fn: () => void; ms: number; cancelled: boolean }[];
  advance(ms: number): void;
}

export function setup(
  opts: {
    storage?: StateStorage;
    reducedMotion?: boolean;
    timer?: (fn: () => void, ms: number) => () => void;
  } = {},
): Harness {
  let now = T0;
  const storage = opts.storage ?? createMemoryStorage();
  const api = {
    getToday: vi.fn(async () => publicDay()),
    getDay: vi.fn(async () => publicDay()),
    answer: vi.fn<ApiClient["answer"]>(async () => scoredResp("baseline")),
    timeout: vi.fn<ApiClient["timeout"]>(async () => ({
      kind: "signal_lost" as const,
      rarity: RARITY,
    })),
    report: vi.fn(),
    health: vi.fn(),
  };
  const controller = createSessionController({
    api: () => api as unknown as ApiClient,
    storage,
    clock: () => now,
    newSessionId: () => "11111111-1111-4111-8111-111111111111",
    ticker: () => () => {},
  });
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const director = new PlayDirector({
    controller,
    readTotals: () => readTotals(storage),
    reducedMotion: opts.reducedMotion ?? false,
    timer:
      opts.timer ??
      ((fn, ms) => {
        const t = { fn, ms, cancelled: false };
        timers.push(t);
        return () => {
          t.cancelled = true;
        };
      }),
  });
  return {
    controller,
    director,
    api,
    storage,
    timers,
    advance(ms: number) {
      now += ms;
    },
  };
}
