import {
  AnswerRequestSchema,
  type AnswerResponse,
  AnswerResponseSchema,
  API_BASE_PATH,
  type Day,
  DayIdSchema,
  GetDayResponseSchema,
  type HealthResponse,
  HealthResponseSchema,
  type Prompt,
  ReportRequestSchema,
  type ScoringDeps,
  SESSION_HEADER,
  SessionIdSchema,
  TimeoutRequestSchema,
  type TimeoutResponse,
  TimeoutResponseSchema,
} from "@hebbel/contracts";
import { normalise, scoreAnswer } from "@hebbel/scoring";
import { type Context, Hono } from "hono";
import {
  type ContentSet,
  type DayClock,
  dayIdAt,
  findDay,
  loadContent,
  openDays,
  secondsToReset,
} from "./content/days";
import {
  closestAnswerSuggestion,
  DEV_STUB_MODEL,
  devStubEnabled,
  devStubShare,
} from "./devstub";
import { type ApiConfig, type ApiEnv, readConfig } from "./env";
import { createGate, GATE_PATH, gateProblems } from "./gate";
import { fail, readJsonBody } from "./http";
import { buildJudge, type JudgeSetup } from "./judge";
import { logEvent, type ObsStage, routePattern, stageOf } from "./obs";
import { createOgApp } from "./og/handler";
import { productionConfigProblems } from "./prodguard";
import { projectScored, publicReason, type StoredResult } from "./project";
import { buildRarity, listedKey, unlistedKey } from "./rarity";
import { FixedWindowLimiter } from "./ratelimit";
import { cleanNote } from "./sanitise";
import { hashSession } from "./session";
import { handleStats, STATS_ROUTE } from "./stats/handler";
import { createBank, createBudget, createScoreCache } from "./storage/d1";
import {
  closeLock,
  getLock,
  insertReport,
  recordNoSignal,
  recordScored,
} from "./storage/sessions";

export const TIMER_SECONDS = 25;

/**
 * D-100 item 3: the dev-only fixture flag. Read from the raw env because the config schema
 * strips unknown keys. The local dev script alone sets it, with `wrangler dev --var
 * ALLOW_FIXTURE_DAY:1`; it must never appear in wrangler.toml or a deploy script (the app
 * tests fail if it leaks). Only the exact value "1" turns it on.
 */
const fixtureFlagOn = (env: object): boolean =>
  (env as Record<string, unknown>).ALLOW_FIXTURE_DAY === "1";

/**
 * P2-30: the dev-only day pin. Read from the raw env like fixtureFlagOn, because the config
 * schema strips unknown keys. The local dev script alone sets it, with `wrangler dev --var
 * PIN_FIXTURE_DAY:1`; it must never appear in wrangler.toml or a deploy script (the app
 * tests fail if it leaks). Only the exact value "1" turns it on. When on, the fixture day
 * is today whatever is published, so the local e2e suite plays a day it controls. It is
 * gated on the local-play signal below, which production closes (P2-07), so a planted flag
 * in a production deploy changes nothing.
 */
const dayPinOn = (env: object): boolean =>
  (env as Record<string, unknown>).PIN_FIXTURE_DAY === "1";

/**
 * P2-07: read from the raw env like fixtureFlagOn, because the config schema strips unknown
 * keys. When this is true the fixture day never stands in, whatever the local-play signals
 * say (D-029): even a planted dev flag in a production deploy cannot reopen it.
 */
const isProductionEnv = (env: object): boolean =>
  (env as Record<string, unknown>).ENVIRONMENT === "production";

export interface AppOptions {
  content?: ContentSet;
  now?: () => Date;
  /** Replaces the judge built from JUDGE_CHAIN. Tests use it to count provider calls. */
  judge?: (env: ApiEnv, cfg: ApiConfig) => JudgeSetup;
}

interface Runtime {
  cfg: ApiConfig;
  judge: JudgeSetup;
  sessionLimiter: FixedWindowLimiter;
  ipLimiter: FixedWindowLimiter;
  /** P2-61: the stats route's own limiters, so reading stats never spends answer calls. */
  statsSessionLimiter: FixedWindowLimiter;
  statsIpLimiter: FixedWindowLimiter;
  /**
   * D-047 local-play signal, widened by D-100 item 3: the fixture day stands in when the
   * keyless dev stub is on (JUDGE_MODE=dev-stub, a fixture chain and no Groq key) OR the
   * explicit dev-only flag is set, and only when no published day covers the date — openDays
   * and findDay apply that last condition. The flag keeps keyed local play alive (D-099b):
   * with a Groq key in the dev vars the stub signal is off by design, but the dev script
   * still sets the flag, so there is a day to play. Production never sees the flag (a test
   * fails if it leaks into wrangler.toml or a deploy script), so the guard stays closed
   * there and the empty-day path holds (D-029). P2-07 closes the gate unconditionally when
   * the raw env has ENVIRONMENT === "production", so the empty-day path no longer depends
   * on the flag staying out of a deploy config.
   */
  localPlay: boolean;
  /**
   * P2-30: the dev-only day pin, on only when the raw env carries PIN_FIXTURE_DAY=1 and
   * local play is on (which production closes). openDays and findDay then serve the fixture
   * day as today whatever is published, so the local e2e suite plays a day it controls.
   */
  pinFixture: boolean;
}

// biome-ignore lint/suspicious/noExplicitAny: the route path type differs per handler; the helpers do not use it
type Ctx = Context<AppEnv, any, any>;

type AppEnv = { Bindings: ApiEnv; Variables: { rt: Runtime; t0: number } };

const clientIp = (req: Request): string =>
  req.headers.get("cf-connecting-ip") ?? "unknown";

/**
 * The ASSETS binding (production only, wrangler.toml). The contracts env type is frozen,
 * so the binding is read from the raw env like the other production-only keys.
 */
const assetsBinding = (
  env: ApiEnv,
): { fetch(req: Request): Promise<Response> } | undefined =>
  (env as Record<string, unknown>).ASSETS as
    | { fetch(req: Request): Promise<Response> }
    | undefined;

export function createApp(opts: AppOptions = {}): Hono<AppEnv> {
  const now = opts.now ?? (() => new Date());
  let content: ContentSet | null = null;
  const runtimes = new WeakMap<object, Runtime>();

  const getContent = (): ContentSet => {
    content ??= opts.content ?? loadContent();
    return content;
  };
  const runtimeFor = (env: ApiEnv): Runtime => {
    const hit = runtimes.get(env);
    if (hit) return hit;
    const cfg = readConfig(env);
    const localPlay =
      (devStubEnabled(env, cfg.config.JUDGE_CHAIN) || fixtureFlagOn(env)) &&
      !isProductionEnv(env);
    const rt: Runtime = {
      cfg,
      judge: (opts.judge ?? buildJudge)(env, cfg),
      localPlay,
      pinFixture: dayPinOn(env) && localPlay,
      sessionLimiter: new FixedWindowLimiter(
        cfg.config.RATE_LIMIT_SESSION_PER_MIN,
        60_000,
        () => now().getTime(),
      ),
      ipLimiter: new FixedWindowLimiter(
        cfg.config.RATE_LIMIT_IP_PER_MIN,
        60_000,
        () => now().getTime(),
      ),
      statsSessionLimiter: new FixedWindowLimiter(
        cfg.config.RATE_LIMIT_SESSION_PER_MIN,
        60_000,
        () => now().getTime(),
      ),
      statsIpLimiter: new FixedWindowLimiter(
        cfg.config.RATE_LIMIT_IP_PER_MIN,
        60_000,
        () => now().getTime(),
      ),
    };
    runtimes.set(env, rt);
    // P2-07: one no_day_open line per isolate start when nothing is open, so an empty
    // production deploy is visible in the log even with no request to /day/today. No
    // request produced this line, so the route field marks the source instead.
    if (
      openDays(getContent(), clockOf(rt), rt.localPlay, rt.pinFixture).today ===
      null
    ) {
      logEvent({ event: "no_day_open", route: "startup", status: 404, ms: 0 });
    }
    return rt;
  };
  const clockOf = (rt: Runtime): DayClock => ({
    now: now(),
    resetUtcOffsetMinutes: rt.cfg.config.RESET_UTC_OFFSET_MINUTES,
    graceMinutes: rt.cfg.config.DAY_GRACE_MINUTES,
  });

  const app = new Hono<AppEnv>();

  // P2-19: the passphrase gate runs before every route and before the request log below,
  // so a gated request produces exactly one log line (the gate's own) and never a route
  // response. It is inert unless the raw env says production (gate.ts); with the gate on
  // but the passphrase secret missing it only calls next(), and the guard below fails
  // every route closed.
  const passphraseGate = createGate({ now });
  app.use("*", (c, next) => passphraseGate(c.env, c.req.raw, next));

  app.use("*", async (c, next) => {
    // P2-04: one request line per response, logged in `finally` so the early guard returns
    // are covered too. On an error the 500 status is already on c.res when this runs
    // (Hono's onError resolves `next` with the error response), and onError adds an `error`
    // line with the error class.
    const started = performance.now();
    c.set("t0", started);
    try {
      // P2-01: in production the guard fails every route closed, health included, while a
      // production rule is broken. P2-19 adds the gate rule (the passphrase secret missing
      // while the gate is on). The problem texts name fields, never values, so the log
      // carries no secret and no accepted answer.
      const problems = [
        ...productionConfigProblems(c.env),
        ...gateProblems(c.env),
      ];
      if (problems.length > 0) {
        console.error("production config problems:", problems.join("; "));
        return fail(c, 500, "internal", "The service is not configured.");
      }
      try {
        c.set("rt", runtimeFor(c.env));
      } catch {
        return fail(c, 500, "internal", "The service is not configured.");
      }
      await next();
      c.header("x-content-type-options", "nosniff");
      if (!c.res.headers.has("cache-control")) {
        c.header("cache-control", "no-store");
      }
    } finally {
      logEvent({
        event: "request",
        route: routePattern(c.req.path),
        status: c.res.status,
        ms: Math.round(performance.now() - started),
      });
    }
  });

  // P2-19: with the whole origin behind the gate, the Worker runs first for every request
  // (run_worker_first in wrangler.toml) and serves the built site through the ASSETS
  // binding once the gate and the guards above have passed. The API, the share-image
  // route and the gate path stay on the routes below. Without the binding (local dev,
  // tests) nothing changes: the 404 below answers, as before.
  app.use("*", async (c, next) => {
    const assets = assetsBinding(c.env);
    if (!assets) return next();
    const path = c.req.path;
    if (
      path === GATE_PATH ||
      path === API_BASE_PATH ||
      path.startsWith(`${API_BASE_PATH}/`) ||
      path.startsWith("/og/")
    ) {
      return next();
    }
    return assets.fetch(c.req.raw);
  });

  const api = new Hono<AppEnv>();

  const publicDay = (day: Day) =>
    GetDayResponseSchema.parse({
      dayId: day.dayId,
      number: day.number,
      prompts: day.prompts.map((p) => ({
        id: p.id,
        position: p.position,
        text: p.text,
        category: p.category,
      })),
      timerSeconds: TIMER_SECONDS,
      contentVersion: day.contentVersion,
    });

  api.get("/day/today", (c) => {
    const rt = c.get("rt");
    const started = performance.now();
    const { today } = openDays(
      getContent(),
      clockOf(rt),
      rt.localPlay,
      rt.pinFixture,
    );
    if (!today) {
      logEvent({
        event: "no_day_open",
        route: routePattern(c.req.path),
        status: 404,
        ms: Math.round(performance.now() - started),
      });
      return fail(c, 404, "not_found", "No day is open.");
    }
    c.header(
      "cache-control",
      `public, max-age=${Math.min(300, secondsToReset(clockOf(rt)))}`,
    );
    return c.json(publicDay(today));
  });

  api.get("/day/:dayId", (c) => {
    const rt = c.get("rt");
    const started = performance.now();
    const id = DayIdSchema.safeParse(c.req.param("dayId"));
    if (!id.success) return fail(c, 400, "bad_request", "Invalid day id.");
    const found = findDay(
      getContent(),
      id.data,
      clockOf(rt),
      rt.localPlay,
      rt.pinFixture,
    );
    if (found.kind === "not_found")
      return fail(c, 404, "not_found", "No such day.");
    if (found.kind === "not_open") {
      logEvent({
        event: "no_day_open",
        route: routePattern(c.req.path),
        status: 404,
        ms: Math.round(performance.now() - started),
      });
      return fail(c, 404, "day_not_open", "That day is not open.");
    }
    c.header(
      "cache-control",
      `public, max-age=${Math.min(300, secondsToReset(clockOf(rt)))}`,
    );
    return c.json(publicDay(found.day));
  });

  /** Shared gate for the three POST endpoints: session header and rate limits. */
  const gate = (c: Ctx) => {
    const rt = c.get("rt");
    const session = SessionIdSchema.safeParse(c.req.header(SESSION_HEADER));
    if (!session.success) {
      return {
        res: fail(c, 400, "bad_request", "Missing or invalid session header."),
      };
    }
    for (const result of [
      rt.sessionLimiter.hit(session.data),
      rt.ipLimiter.hit(clientIp(c.req.raw)),
    ]) {
      if (!result.ok) {
        return {
          res: fail(c, 429, "rate_limited", "Slow down.", result.retryAfterSec),
        };
      }
    }
    return { sessionId: session.data, rt };
  };

  /** Reads and validates a body. */
  const body = async <T>(
    c: Ctx,
    schema: {
      safeParse(v: unknown): { success: true; data: T } | { success: false };
    },
  ): Promise<{ data: T } | { res: Response }> => {
    const raw = await readJsonBody(c.req.raw);
    if (!raw.ok) return { res: fail(c, raw.status, raw.code, raw.message) };
    const parsed = schema.safeParse(raw.json);
    if (!parsed.success) {
      return { res: fail(c, 400, "bad_request", "Invalid request body.") };
    }
    return { data: parsed.data };
  };

  const resolvePrompt = (
    c: Ctx,
    rt: Runtime,
    dayId: string,
    promptId: string,
  ): { day: Day; prompt: Prompt } | { res: Response } => {
    const found = findDay(
      getContent(),
      dayId,
      clockOf(rt),
      rt.localPlay,
      rt.pinFixture,
    );
    if (found.kind === "not_found")
      return { res: fail(c, 404, "not_found", "No such day.") };
    if (found.kind === "not_open") {
      return { res: fail(c, 404, "day_not_open", "That day is not open.") };
    }
    const prompt = found.day.prompts.find((p) => p.id === promptId);
    if (!prompt) return { res: fail(c, 404, "not_found", "No such prompt.") };
    return { day: found.day, prompt };
  };

  api.post("/answer", async (c) => {
    const started = performance.now();
    const g = gate(c);
    if ("res" in g) return g.res;
    const { rt, sessionId } = g;
    const b = await body(c, AnswerRequestSchema);
    if ("res" in b) return b.res;
    const req = b.data;
    const r = resolvePrompt(c, rt, req.dayId, req.promptId);
    if ("res" in r) return r.res;
    const { day, prompt } = r;
    const db = c.env.DB;
    const cfg = rt.cfg.config;
    const at = now().toISOString();

    // P2-04: one answer line per /answer outcome that has a prompt and a stage. Early
    // failures (gate, body, unknown prompt) only get the request line: they have no
    // prompt and no stage the closed enum could hold.
    const answerEvent = (
      stage: ObsStage,
      status: number,
      extra: {
        reason?: string;
        provider?: string;
        model?: string;
        judgeMs?: number;
      } = {},
    ): void => {
      logEvent({
        event: "answer",
        route: routePattern(c.req.path),
        status,
        ms: Math.round(performance.now() - started),
        dayId: day.dayId,
        promptId: prompt.id,
        stage,
        ...extra,
      });
    };

    const sessionHash = await hashSession(
      cfg.SESSION_SALT_SEED,
      day.dayId,
      sessionId,
    );

    const scoredResponse = async (stored: StoredResult) => {
      const rarity = await buildRarity(
        db,
        prompt,
        cfg.RARITY_MIN_SAMPLES,
        stored.countKey,
      );
      const projected = projectScored(
        prompt,
        stored,
        stored.devStub
          ? {
              ...rarity,
              estimated: true,
              sharePct: devStubShare(stored.countKey.slice(2)),
            }
          : rarity,
        day.contentVersion,
      );
      // B-03: a wrong answer (hall — an accepted answer never scores hall) names no
      // accepted answer. The top list is the accepted answers by share, so it stays off
      // the reply: the client gets what it needs to draw the card (tier, points, the
      // player's own share line, the explanation), never the list. The schema keeps top
      // required, so the list goes out empty rather than the field going away.
      if (stored.tier === "hall") {
        return { ...projected, rarity: { ...projected.rarity, top: [] } };
      }
      return projected;
    };
    const send = (res: AnswerResponse) =>
      c.json(AnswerResponseSchema.parse(res));

    // One scored attempt per prompt per session: check the lock before any scoring or budget.
    const lock = await getLock(db, prompt.id, sessionHash);
    if (lock?.status === "scored" && lock.result) {
      answerEvent("locked", 200);
      return send({
        kind: "locked",
        previous: await scoredResponse(lock.result as StoredResult),
      });
    }
    if (lock?.status === "timeout") {
      answerEvent("locked", 400);
      return fail(c, 400, "bad_request", "That prompt has timed out.");
    }
    if (lock && lock.noSignalCount >= cfg.NO_SIGNAL_ATTEMPTS) {
      const reason = publicReason(lock.lastReason ?? "unrecognised");
      answerEvent("no_signal", 200, { reason });
      return send({
        kind: "no_signal",
        attemptsLeft: 0,
        reason,
      });
    }

    // P2-04: time the judge chain so the answer line can carry judgeMs. The wrapper only
    // measures; it never changes the verdict.
    let judgeMs: number | undefined;
    const deps: ScoringDeps = {
      normalise,
      cache: createScoreCache(db),
      bank: createBank(db, prompt, rt.cfg.policy.unlistedMaxTier),
      judge: {
        judge: async (request) => {
          const t0 = performance.now();
          try {
            return await rt.judge.chain.judge(request);
          } finally {
            judgeMs = Math.round(performance.now() - t0);
          }
        },
      },
      budget: createBudget(db, dayIdAt(now(), 0), cfg.DAILY_JUDGE_BUDGET),
      policy: rt.cfg.policy,
      now,
    };
    const outcome = await scoreAnswer({ prompt, rawAnswer: req.answer }, deps);

    if (outcome.status === "no_signal") {
      const reason = publicReason(outcome.reason);
      if (reason === "judge_unavailable" || reason === "budget_exhausted") {
        // D-043: an outage is not the player's attempt. Report the reason and the current
        // remaining count, and write nothing to the lock row.
        answerEvent("no_signal", 200, { reason });
        return send({
          kind: "no_signal",
          attemptsLeft: Math.max(
            0,
            cfg.NO_SIGNAL_ATTEMPTS - (lock?.noSignalCount ?? 0),
          ),
          reason,
        });
      }
      const count = await recordNoSignal(
        db,
        prompt.id,
        sessionHash,
        reason,
        at,
      );
      if (count === null) {
        // Lost a race with a scoring request: the prompt is closed now.
        const again = await getLock(db, prompt.id, sessionHash);
        if (again?.status === "scored" && again.result) {
          answerEvent("locked", 200);
          return send({
            kind: "locked",
            previous: await scoredResponse(again.result as StoredResult),
          });
        }
        answerEvent("locked", 400);
        return fail(c, 400, "bad_request", "That prompt is closed.");
      }
      // Contract change 6: the counted reply may name the closest listed answer as a
      // spelling suggestion. Only the dev-stub-enabled path (local play) computes it; the
      // production judge path stays untouched (the real judge is meant to resolve
      // misspellings, D-060 item 3b). The outage replies above never carry it, and a
      // reply with no attempts left does not either.
      const attemptsLeft = Math.max(0, cfg.NO_SIGNAL_ATTEMPTS - count);
      const suggestion =
        rt.localPlay && attemptsLeft > 0
          ? closestAnswerSuggestion(
              outcome.normalised,
              prompt.answers.map((a) => ({ display: a.display, tier: a.tier })),
            )
          : null;
      answerEvent("no_signal", 200, { reason });
      return send({
        kind: "no_signal",
        attemptsLeft,
        reason,
        ...(suggestion === null ? {} : { suggestion }),
      });
    }

    const isDevStub =
      outcome.provenance.scoredBy === "judge" &&
      outcome.provenance.model === DEV_STUB_MODEL;
    const stored: StoredResult = {
      tier: outcome.tier,
      matchedId: outcome.matched?.id ?? null,
      scoredBy: outcome.provenance.scoredBy,
      countKey: outcome.matched
        ? listedKey(outcome.matched.id)
        : unlistedKey(outcome.normalised),
      ...(isDevStub ? { devStub: true } : {}),
    };
    const won = await closeLock(
      db,
      prompt.id,
      sessionHash,
      "scored",
      JSON.stringify(stored),
      at,
    );
    if (!won) {
      const again = await getLock(db, prompt.id, sessionHash);
      if (again?.status === "scored" && again.result) {
        answerEvent("locked", 200);
        return send({
          kind: "locked",
          previous: await scoredResponse(again.result as StoredResult),
        });
      }
      answerEvent("locked", 400);
      return fail(c, 400, "bad_request", "That prompt is closed.");
    }
    await recordScored(db, {
      promptId: prompt.id,
      countKey: stored.countKey,
      // D-045b: a stub-scored answer never enters a public list.
      shown:
        !isDevStub && (outcome.matched !== null || outcome.tier !== "hall"),
      norm: outcome.normalised,
      result: outcome.tier,
      sessionHash,
      at,
    });
    const { provider, model } = outcome.provenance;
    answerEvent(stageOf(outcome.provenance.scoredBy), 200, {
      ...(provider === undefined ? {} : { provider }),
      ...(model === undefined ? {} : { model }),
      ...(judgeMs === undefined ? {} : { judgeMs }),
    });
    return send(await scoredResponse(stored));
  });

  api.post("/timeout", async (c) => {
    const g = gate(c);
    if ("res" in g) return g.res;
    const { rt, sessionId } = g;
    const b = await body(c, TimeoutRequestSchema);
    if ("res" in b) return b.res;
    const r = resolvePrompt(c, rt, b.data.dayId, b.data.promptId);
    if ("res" in r) return r.res;
    const { day, prompt } = r;
    const cfg = rt.cfg.config;
    const sessionHash = await hashSession(
      cfg.SESSION_SALT_SEED,
      day.dayId,
      sessionId,
    );
    // A timeout closes an open prompt. On a scored or timed-out prompt it changes nothing.
    await closeLock(
      c.env.DB,
      prompt.id,
      sessionHash,
      "timeout",
      null,
      now().toISOString(),
    );
    const res: TimeoutResponse = TimeoutResponseSchema.parse({
      kind: "signal_lost",
      rarity: await buildRarity(c.env.DB, prompt, cfg.RARITY_MIN_SAMPLES, null),
      ...(prompt.explanation ? { explanation: prompt.explanation } : {}),
    });
    return c.json(res);
  });

  api.post("/report", async (c) => {
    const g = gate(c);
    if ("res" in g) return g.res;
    const { rt, sessionId } = g;
    const b = await body(c, ReportRequestSchema);
    if ("res" in b) return b.res;
    const r = resolvePrompt(c, rt, b.data.dayId, b.data.promptId);
    if ("res" in r) return r.res;
    const n = normalise(b.data.answer);
    if (!n.ok) return fail(c, 400, "bad_request", "Invalid answer.");
    const cfg = rt.cfg.config;
    await insertReport(c.env.DB, {
      promptId: r.prompt.id,
      norm: n.norm,
      // P2-07: the note is cleaned before storage; the schema enforced the length limit
      // on the raw note before this. A note made only of hostile characters stores null.
      note: b.data.note === undefined ? null : cleanNote(b.data.note),
      sessionHash: await hashSession(
        cfg.SESSION_SALT_SEED,
        r.day.dayId,
        sessionId,
      ),
      at: now().toISOString(),
    });
    c.header("cache-control", "no-store");
    return c.body(null, 202);
  });

  api.get("/health", async (c) => {
    const rt = c.get("rt");
    const { today } = openDays(
      getContent(),
      clockOf(rt),
      rt.localPlay,
      rt.pinFixture,
    );
    let dbOk = true;
    try {
      await c.env.DB.prepare("SELECT 1").first();
    } catch {
      dbOk = false;
    }
    const res: HealthResponse = HealthResponseSchema.parse({
      ok: dbOk && today !== null,
      contentVersion: today?.contentVersion ?? "none",
      judge: rt.judge.providers,
    });
    return c.json(res);
  });

  api.get(STATS_ROUTE, (c) => {
    const rt = c.get("rt");
    return handleStats(c, {
      db: c.env.DB,
      content: getContent(),
      clock: clockOf(rt),
      localPlay: rt.localPlay,
      pinFixture: rt.pinFixture,
      seed: rt.cfg.config.SESSION_SALT_SEED,
      minSamples: rt.cfg.config.RARITY_MIN_SAMPLES,
      ipLimiter: rt.statsIpLimiter,
      sessionLimiter: rt.statsSessionLimiter,
      ip: clientIp(c.req.raw),
    });
  });

  app.route(API_BASE_PATH, api);

  // D-050: the share-image route rides on the same origin. It handles only GET /og/strip.svg
  // and takes tier ids and a number, so no answer text can reach it; everything else falls
  // through to the API routes and the 404 below.
  app.route("/", createOgApp());

  app.notFound((c) => fail(c, 404, "not_found", "Not found."));
  app.onError((err, c) => {
    // Log the error class only: messages can carry request data.
    const name = err instanceof Error ? err.name : "unknown";
    console.error("api error", name);
    logEvent({
      event: "error",
      route: routePattern(c.req.path),
      status: 500,
      ms: Math.round(performance.now() - c.get("t0")),
      reason: name,
    });
    return fail(c, 500, "internal", "Something went wrong.");
  });

  return app;
}
