import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import type { ApiEnv } from "./env";

const MIGRATION = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "migrations",
    "0001_init.sql",
  ),
  "utf8",
);

/** Splits a migration into statements. Comment lines are dropped; no statement here contains a semicolon in text. */
export function statements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Miniflare writes temp files under os.tmpdir(). Keep them inside the repository. */
export function useLocalTmp(): void {
  const dir = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    ".cache",
    "tmp",
  );
  mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
}

export interface TestDb {
  db: D1Database;
  dispose(): Promise<void>;
}

/** A real D1 database from Miniflare (workerd), in memory, with the migration applied. */
export async function openDb(): Promise<TestDb> {
  useLocalTmp();
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok'); } }",
    compatibilityDate: "2026-08-01",
    d1Databases: { DB: "test-db" },
  });
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  await db.batch(statements(MIGRATION).map((s) => db.prepare(s)));
  return { db, dispose: () => mf.dispose() };
}

export const BASE_ENV = {
  SESSION_SALT_SEED: "test-seed-not-a-secret",
  JUDGE_CHAIN: "fixture",
  DAILY_JUDGE_BUDGET: "1500",
} as const;

export function testEnv(
  db: D1Database,
  over: Record<string, string> = {},
): ApiEnv {
  return { ...BASE_ENV, ...over, DB: db } as unknown as ApiEnv;
}

export async function resetDb(db: D1Database): Promise<void> {
  const tables = [
    "answer_counts",
    "score_cache",
    "bank",
    "submissions",
    "locks",
    "reports",
    "judge_budget",
  ];
  await db.batch(tables.map((t) => db.prepare(`DELETE FROM ${t}`)));
}

export const sessionId = (n: number): string =>
  `123e4567-e89b-42d3-a456-${String(n).padStart(12, "0")}`;

export function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`http://local${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
