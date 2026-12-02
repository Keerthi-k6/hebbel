import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCORED_BY } from "@hebbel/contracts";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { statements, useLocalTmp } from "./testkit";

// Bundles the real entry with wrangler (offline dry run) and runs it in workerd, so the
// Worker runtime is exercised end to end: bundling, D1 binding, config and routes.
const apiDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(apiDir, ".cache", "wrangler", "smoke-dist");
// Two instances of the same bundled Worker: production shape (no JUDGE_MODE, no
// ALLOW_FIXTURE_DAY, so the bundled fixture day must NOT be served, D-029) and local-play
// shape (D-047, plus the D-100 dev-only flag the dev script passes) for the endpoint tour.
let mf: Miniflare;
let mfLocal: Miniflare;

const startMf = async (
  bindings: Record<string, string>,
): Promise<Miniflare> => {
  const instance = new Miniflare({
    modules: true,
    scriptPath: join(outDir, "worker.js"),
    compatibilityDate: "2026-08-01",
    d1Databases: { DB: "smoke-db" },
    bindings,
  });
  const db = (await instance.getD1Database("DB")) as unknown as D1Database;
  const sql = readFileSync(join(apiDir, "migrations", "0001_init.sql"), "utf8");
  await db.batch(statements(sql).map((s) => db.prepare(s)));
  return instance;
};

beforeAll(async () => {
  useLocalTmp();
  const build = spawnSync(
    join(apiDir, "..", "node_modules", ".bin", "wrangler"),
    ["deploy", "--dry-run", "--outdir", outDir],
    {
      cwd: apiDir,
      encoding: "utf8",
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: "false",
        WRANGLER_LOG_PATH: join(apiDir, ".cache", "wrangler", "logs"),
        XDG_CONFIG_HOME: join(apiDir, ".cache", "wrangler", "xdg-config"),
        XDG_CACHE_HOME: join(apiDir, ".cache", "wrangler", "xdg-cache"),
        TMPDIR: join(apiDir, ".cache", "tmp"),
        XDG_STATE_HOME: join(apiDir, ".cache", "wrangler", "xdg-state"),
      },
    },
  );
  if (build.status !== 0) throw new Error("wrangler bundle failed");
  const base = {
    SESSION_SALT_SEED: "smoke-seed-not-a-secret",
    JUDGE_CHAIN: "fixture",
    DAILY_JUDGE_BUDGET: "100",
  };
  mf = await startMf(base);
  mfLocal = await startMf({
    ...base,
    JUDGE_MODE: "dev-stub",
    ALLOW_FIXTURE_DAY: "1",
  });
}, 120_000);

afterAll(async () => {
  await mf?.dispose();
  await mfLocal?.dispose();
});

const session = { "x-hebbel-session": "123e4567-e89b-42d3-a456-426614174000" };

describe("Worker in workerd", () => {
  it("production shape: the bundled fixture day is not served (D-029)", async () => {
    const get = async (path: string) => mf.dispatchFetch(`http://local${path}`);
    const health = await get("/api/v1/health");
    expect(health.status).toBe(200);
    // The bundle carries whatever the last content publish left in it: with no
    // published day health says ok:false and "none"; with one, ok and a version.
    // Either is a production shape; the fixture day is the thing that must not serve.
    const h = (await health.json()) as { ok: boolean; contentVersion: string };
    expect(typeof h.ok).toBe("boolean");
    expect(h.contentVersion.length).toBeGreaterThan(0);
    // The fixture day is local-play only: never served in production shape, published
    // days in the bundle or not.
    expect((await get("/api/v1/day/2026-12-01")).status).toBe(404);
    const today = await get("/api/v1/day/today");
    if (today.status === 200) {
      // A published day for today serves, and it is not the fixture day.
      const d = (await today.json()) as { dayId: string };
      expect(d.dayId).not.toBe("2026-12-01");
    } else {
      expect(today.status).toBe(404);
    }
  }, 60_000);

  it("local play: serves every endpoint and the error codes", async () => {
    const get = async (path: string) =>
      mfLocal.dispatchFetch(`http://local${path}`);
    const health = await get("/api/v1/health");
    expect(health.status).toBe(200);
    expect(((await health.json()) as { ok: boolean }).ok).toBe(true);

    // Content-agnostic: the day may be the fixture or a published one.
    const day = (await (await get("/api/v1/day/today")).json()) as {
      dayId: string;
      prompts: { id: string }[];
    };
    expect(day.prompts).toHaveLength(7);
    expect((await get(`/api/v1/day/${day.dayId}`)).status).toBe(200);

    const send = (path: string, body: unknown) =>
      mfLocal.dispatchFetch(`http://local${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...session },
        body: typeof body === "string" ? body : JSON.stringify(body),
      });
    const promptId = day.prompts[0]?.id ?? "";
    const scored = await send("/api/v1/answer", {
      dayId: day.dayId,
      promptId,
      answer: "Python",
      attempt: 1,
    });
    // Content-agnostic: on the fixture day "Python" is listed (exact); on a published
    // day it is not, and the dev-stub judge scores it. Both are a scored reply.
    const scoredBody = (await scored.json()) as {
      kind: string;
      scoredBy: string;
    };
    expect(scoredBody.kind).toBe("scored");
    expect(SCORED_BY).toContain(scoredBody.scoredBy);
    const locked = await send("/api/v1/answer", {
      dayId: day.dayId,
      promptId,
      answer: "Java",
      attempt: 1,
    });
    expect(await locked.json()).toMatchObject({ kind: "locked" });
    const judged = await send("/api/v1/answer", {
      dayId: day.dayId,
      promptId: day.prompts[1]?.id,
      answer: "bananas",
      attempt: 1,
    });
    expect(await judged.json()).toMatchObject({
      kind: "scored",
      tier: "hall",
      scoredBy: "judge",
    });
    const timeout = await send("/api/v1/timeout", {
      dayId: day.dayId,
      promptId: day.prompts[2]?.id,
    });
    expect(((await timeout.json()) as { kind: string }).kind).toBe(
      "signal_lost",
    );
    const report = await send("/api/v1/report", {
      dayId: day.dayId,
      promptId,
      answer: "python",
    });
    expect(report.status).toBe(202);

    expect(
      (
        await send("/api/v1/answer", {
          dayId: day.dayId,
          promptId,
          answer: "x",
          attempt: 1,
          extra: 1,
        })
      ).status,
    ).toBe(400);
    expect(
      (await send("/api/v1/answer", JSON.stringify({ pad: "x".repeat(3000) })))
        .status,
    ).toBe(413);
    expect((await get("/api/v1/nope")).status).toBe(404);
  }, 60_000);
});
