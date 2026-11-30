import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseToml } from "smol-toml";
import { describe, expect, it } from "vitest";

/**
 * Parses and validates app/api/wrangler.toml (P1-113). The production environment must be
 * deployable with one command (playbook/go-live.md step 9) and must never carry the dev
 * flags: no JUDGE_MODE, no fixture chain, no secrets as vars (D-048 Q4, D-067b, runbook
 * step 5). Every check returns null when it passes or a reason string when it fails, so the
 * failure paths below can plant each violation once and watch its check fail.
 */

interface RawConfig {
  text: string;
  parsed: Record<string, unknown>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const tryTable = (v: unknown): Record<string, unknown> | null =>
  isRecord(v) ? v : null;

/** Walks every table and array-of-tables item in the parsed config. */
function walk(
  v: unknown,
  visit: (table: Record<string, unknown>, path: string) => void,
  path = "",
): void {
  if (Array.isArray(v)) {
    v.forEach((item, i) => {
      walk(item, visit, `${path}[${i}]`);
    });
    return;
  }
  if (!isRecord(v)) return;
  visit(v, path);
  for (const [k, child] of Object.entries(v)) {
    walk(child, visit, path === "" ? k : `${path}.${k}`);
  }
}

function loadConfig(text: string): RawConfig {
  const parsed = parseToml(text);
  if (!isRecord(parsed)) throw new Error("wrangler.toml is not a table");
  return { text, parsed };
}

const WRANGLER_TOML = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "wrangler.toml",
);
const real: RawConfig = loadConfig(readFileSync(WRANGLER_TOML, "utf8"));

const productionEnv = (cfg: RawConfig): Record<string, unknown> | null =>
  tryTable(tryTable(cfg.parsed.env)?.production);

/** The local-mode D1 placeholder id; production must have the real one (runbook step 3). */
const LOCAL_D1_PLACEHOLDER = "00000000-0000-0000-0000-000000000000";

/** Wrangler deploys an environment as its own Worker named "<name>-<environment>". */
const PRODUCTION_WORKER_NAME = "hebbel-api-production";

/** Fails when JUDGE_MODE appears anywhere in the parsed config (the dev stub flag). */
export function noJudgeMode(cfg: RawConfig): string | null {
  const hits: string[] = [];
  walk(cfg.parsed, (t, path) => {
    if ("JUDGE_MODE" in t) hits.push(path === "" ? "(top level)" : path);
  });
  return hits.length === 0
    ? null
    : `JUDGE_MODE must never appear in wrangler.toml, found at ${hits.join(", ")}`;
}

/** Fails when a secret appears as a var anywhere in the parsed config. */
export function noSecretVars(cfg: RawConfig): string | null {
  const secrets = ["GROQ_API_KEY", "SESSION_SALT_SEED"] as const;
  const hits: string[] = [];
  walk(cfg.parsed, (t, path) => {
    for (const s of secrets) {
      if (s in t) hits.push(`${path === "" ? "(top level)" : path}.${s}`);
    }
  });
  return hits.length === 0
    ? null
    : `secrets are Worker secrets, never vars (runbook step 5), found ${hits.join(", ")}`;
}

/** The production chain names the Groq provider with a model, never the fixture judge. */
export function productionChain(cfg: RawConfig): string | null {
  const vars = tryTable(productionEnv(cfg)?.vars);
  const chain = vars?.JUDGE_CHAIN;
  if (typeof chain !== "string" || chain === "") {
    return "env.production.vars must set JUDGE_CHAIN";
  }
  if (chain.includes("fixture")) {
    return "production JUDGE_CHAIN must not name the fixture judge";
  }
  if (!/^groq:[A-Za-z0-9._/-]+$/.test(chain)) {
    return "production JUDGE_CHAIN must be groq:<model id> (the model is settled by the golden review, runbook step 7)";
  }
  return null;
}

/** The production assets point at the web build output, so one origin serves site and API. */
export function productionAssets(cfg: RawConfig): string | null {
  const assets = tryTable(productionEnv(cfg)?.assets);
  if (!assets) return "no [env.production.assets] block";
  const dir = assets.directory;
  if (typeof dir !== "string" || dir === "") {
    return "env.production.assets must set directory";
  }
  if (dir !== "../web/dist") {
    return "env.production.assets.directory must point at the web build output (../web/dist)";
  }
  return null;
}

/** The production D1 binding exists, with migrations_dir and a real database_id. */
export function productionD1(cfg: RawConfig): string | null {
  const dbs = productionEnv(cfg)?.d1_databases;
  if (!Array.isArray(dbs) || dbs.length === 0) {
    return "no [[env.production.d1_databases]] binding";
  }
  const db = dbs.find(
    (d): d is Record<string, unknown> => isRecord(d) && d.binding === "DB",
  );
  if (!db) return "no DB binding in env.production.d1_databases";
  if (typeof db.migrations_dir !== "string" || db.migrations_dir === "") {
    return "env.production.d1_databases must set migrations_dir";
  }
  if (
    typeof db.database_id !== "string" ||
    db.database_id === "" ||
    db.database_id === LOCAL_D1_PLACEHOLDER
  ) {
    return "env.production.d1_databases.database_id must be the real id (runbook step 3), not the local placeholder";
  }
  return null;
}

/** Production reads bundled days (runbook step 6, ADR-005). */
export function productionContentSource(cfg: RawConfig): string | null {
  const source = tryTable(productionEnv(cfg)?.vars)?.CONTENT_SOURCE;
  return source === "bundled"
    ? null
    : 'env.production.vars must set CONTENT_SOURCE = "bundled"';
}

/** The production worker name stays recorded in a comment (the runbook's URL placeholder). */
export function workerNameCommented(cfg: RawConfig): string | null {
  return cfg.text.includes(PRODUCTION_WORKER_NAME)
    ? null
    : `the production worker name (${PRODUCTION_WORKER_NAME}) must stay recorded in a comment`;
}

const CHECKS: Record<string, (cfg: RawConfig) => string | null> = {
  noJudgeMode,
  noSecretVars,
  productionChain,
  productionAssets,
  productionD1,
  productionContentSource,
  workerNameCommented,
};

describe("wrangler.toml production config", () => {
  it("passes every production check", () => {
    for (const [name, check] of Object.entries(CHECKS)) {
      expect(check(real), name).toBeNull();
    }
  });
});

describe("config check failure paths", () => {
  /** Plants one violation into the real file text and reloads it. */
  const plant = (from: string, to: string): RawConfig =>
    loadConfig(real.text.replace(from, to));
  const CHAIN = 'JUDGE_CHAIN = "groq:PLACEHOLDER-MODEL-ID"';

  it("fails when the production block contains JUDGE_MODE", () => {
    const cfg = plant(CHAIN, `${CHAIN}\nJUDGE_MODE = "dev-stub"`);
    expect(noJudgeMode(cfg)).not.toBeNull();
  });

  it("fails when the production JUDGE_CHAIN names fixture", () => {
    const cfg = plant(CHAIN, 'JUDGE_CHAIN = "fixture"');
    expect(productionChain(cfg)).not.toBeNull();
  });

  it("fails when SESSION_SALT_SEED appears as a var", () => {
    const cfg = plant(CHAIN, `${CHAIN}\nSESSION_SALT_SEED = "planted"`);
    expect(noSecretVars(cfg)).not.toBeNull();
  });

  it("fails when GROQ_API_KEY appears as a var", () => {
    const cfg = plant(CHAIN, `${CHAIN}\nGROQ_API_KEY = "planted"`);
    expect(noSecretVars(cfg)).not.toBeNull();
  });

  it("fails when the assets directory does not point at the web build output", () => {
    const cfg = plant(
      'directory = "../web/dist"',
      'directory = "../web/build"',
    );
    expect(productionAssets(cfg)).not.toBeNull();
  });

  it("fails when the production assets block is missing", () => {
    const cfg = plant(
      '[env.production.assets]\ndirectory = "../web/dist"\nnot_found_handling = "none"\n',
      "",
    );
    expect(productionAssets(cfg)).not.toBeNull();
  });

  it("fails when the production D1 binding is missing", () => {
    const cfg = plant(
      '[[env.production.d1_databases]]\nbinding = "DB"\ndatabase_name = "hebbel"\ndatabase_id = "PLACEHOLDER"\nmigrations_dir = "migrations"\n',
      "",
    );
    expect(productionD1(cfg)).not.toBeNull();
  });

  it("fails when migrations_dir is missing", () => {
    const cfg = plant(
      'migrations_dir = "migrations"\n\n# One origin',
      "# One origin",
    );
    expect(productionD1(cfg)).not.toBeNull();
  });

  it("fails when the production database_id is still the local placeholder", () => {
    const cfg = plant(
      'database_id = "PLACEHOLDER"',
      `database_id = "${LOCAL_D1_PLACEHOLDER}"`,
    );
    expect(productionD1(cfg)).not.toBeNull();
  });

  it("fails when CONTENT_SOURCE is not bundled", () => {
    const cfg = plant(
      'CONTENT_SOURCE = "bundled"\n\n# PLACEHOLDER',
      'CONTENT_SOURCE = "d1"\n\n# PLACEHOLDER',
    );
    expect(productionContentSource(cfg)).not.toBeNull();
  });

  it("fails when the worker name comment is removed", () => {
    const cfg = loadConfig(
      real.text.replaceAll(PRODUCTION_WORKER_NAME, "renamed-worker"),
    );
    expect(workerNameCommented(cfg)).not.toBeNull();
  });
});
