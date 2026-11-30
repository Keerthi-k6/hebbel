import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { runRetention, scheduledRetention } from "./retention";
import { openDb, resetDb, type TestDb, testEnv } from "./testkit";
import worker from "./worker";

let kit: TestDb;
beforeAll(async () => {
  kit = await openDb();
});
afterAll(async () => {
  await kit.dispose();
});
beforeEach(async () => {
  await resetDb(kit.db);
});

// Fixed now: the cutoff for a 30-day window is 2026-11-01T12:00:00.000Z.
const NOW = new Date("2026-12-01T12:00:00.000Z");
const CUTOFF = "2026-11-01T12:00:00.000Z";
const OLD = "2026-10-15T08:00:00.000Z";
const NEW = "2026-11-20T08:00:00.000Z";

const insert = async (
  table: string,
  at: string,
  key: string,
): Promise<void> => {
  const sql =
    table === "locks"
      ? `INSERT INTO locks (prompt_id, session_hash, status, created_at) VALUES ('p', ?, 'open', ?)`
      : table === "submissions"
        ? `INSERT INTO submissions (prompt_id, norm, result, session_hash, created_at) VALUES ('p', 'x', 'scored', ?, ?)`
        : `INSERT INTO reports (prompt_id, norm, session_hash, created_at) VALUES ('p', 'x', ?, ?)`;
  await kit.db.prepare(sql).bind(key, at).run();
};

const countRows = async (table: string): Promise<number> => {
  const row = await kit.db
    .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
    .first<{ n: number }>();
  return row?.n ?? 0;
};

describe("runRetention", () => {
  it("deletes old rows from all three tables and keeps newer ones", async () => {
    for (const table of ["submissions", "locks", "reports"]) {
      await insert(table, OLD, `old-${table}`);
      await insert(table, NEW, `new-${table}`);
    }
    expect(await runRetention(kit.db, NOW, 30)).toEqual({
      submissions: 1,
      locks: 1,
      reports: 1,
    });
    for (const table of ["submissions", "locks", "reports"]) {
      const left = await kit.db
        .prepare(`SELECT created_at FROM ${table}`)
        .all<{ created_at: string }>();
      expect(left.results.map((r) => r.created_at)).toEqual([NEW]);
    }
  });

  it("keeps the boundary row exactly at the cutoff", async () => {
    await insert("submissions", "2026-11-01T11:59:59.999Z", "before");
    await insert("submissions", CUTOFF, "boundary");
    expect(await runRetention(kit.db, NOW, 30)).toEqual({
      submissions: 1,
      locks: 0,
      reports: 0,
    });
    const left = await kit.db
      .prepare("SELECT session_hash FROM submissions")
      .all<{ session_hash: string }>();
    expect(left.results.map((r) => r.session_hash)).toEqual(["boundary"]);
  });

  it("reports zero counts on an empty database", async () => {
    expect(await runRetention(kit.db, NOW, 30)).toEqual({
      submissions: 0,
      locks: 0,
      reports: 0,
    });
  });

  it("leaves counts, cache, bank and judge budget rows alone", async () => {
    await kit.db
      .prepare(
        "INSERT INTO answer_counts (prompt_id, norm, sessions, shown) VALUES ('p', 'a:1', 3, 1)",
      )
      .run();
    await kit.db
      .prepare(
        "INSERT INTO score_cache (prompt_id, norm, tier, scored_by, outcome_json, created_at) VALUES ('p', 'zig', 'fine', 'judge', '{}', 't')",
      )
      .run();
    await kit.db
      .prepare(
        "INSERT INTO bank (prompt_id, norm, kind) VALUES ('p', 'zig', 'scored')",
      )
      .run();
    await kit.db
      .prepare(
        "INSERT INTO judge_budget (budget_day, used) VALUES ('2026-12-01', 2)",
      )
      .run();
    await runRetention(kit.db, NOW, 30);
    expect(await countRows("answer_counts")).toBe(1);
    expect(await countRows("score_cache")).toBe(1);
    expect(await countRows("bank")).toBe(1);
    expect(await countRows("judge_budget")).toBe(1);
  });
});

describe("scheduledRetention", () => {
  const controller = {
    scheduledTime: NOW.getTime(),
    cron: "17 3 * * *",
    noRetry: () => {},
  } as unknown as ScheduledController;

  it("logs one JSON line with exactly the three counts", async () => {
    await insert("submissions", OLD, "old");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await scheduledRetention(testEnv(kit.db), NOW);
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
        submissions: 1,
        locks: 0,
        reports: 0,
      });
    } finally {
      log.mockRestore();
    }
  });

  it("skips and logs retention_skipped when the production guard reports problems", async () => {
    await insert("submissions", OLD, "old");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      // Production shape with a missing Groq key: the guard fails the run closed.
      await scheduledRetention(
        testEnv(kit.db, { ENVIRONMENT: "production" }),
        NOW,
      );
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
        event: "retention_skipped",
      });
    } finally {
      log.mockRestore();
    }
    expect(await countRows("submissions")).toBe(1);
  });

  it("logs a database error by class only and does not throw", async () => {
    const broken = {
      batch: () => Promise.reject(new TypeError("d1 down")),
    } as unknown as D1Database;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await expect(
        scheduledRetention(testEnv(broken), NOW),
      ).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({
        event: "retention_error",
        reason: "TypeError",
      });
    } finally {
      log.mockRestore();
    }
  });
});

describe("worker entry and cron wiring", () => {
  it("exposes a scheduled handler next to fetch and no other named exports", async () => {
    expect(typeof worker.fetch).toBe("function");
    expect(typeof worker.scheduled).toBe("function");
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "worker.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/export (const|function|class|let)/);
  });

  it("declares one daily cron, only under the production environment", () => {
    const toml = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "wrangler.toml"),
      "utf8",
    );
    const crons = toml.match(/crons\s*=\s*\[[^\]]*\]/g) ?? [];
    expect(crons).toHaveLength(1);
    expect(crons[0]).toBe('crons = ["17 3 * * *"]');
    const trigger = toml.indexOf("[env.production.triggers]");
    expect(trigger).toBeGreaterThanOrEqual(0);
    expect(toml.indexOf("crons")).toBeGreaterThan(trigger);
    // Daily at a fixed off-peak minute: minute hour * * *.
    expect(crons[0]).toMatch(/^crons = \["\d{1,2} \d{1,2} \* \* \*"\]$/);
  });
});
