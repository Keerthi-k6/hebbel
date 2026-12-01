import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Parses and validates app/api/wrangler.toml (P1-113). The production environment must be
 * deployable with one command (playbook/go-live.md step 9) and must never carry the dev
 * flags: no JUDGE_MODE, no dev-stub variable, no fixture chain, no secrets as vars (D-048
 * Q4, D-067b, runbook step 5). The reader is a small line-based scanner, not a TOML parser:
 * it knows section headers and simple `key = "value"` lines, which is all this file and
 * these checks need (D-100: no TOML dependency). Every check returns null when it passes or
 * a reason string when it fails, so the failure paths below can plant each violation once
 * and watch its check fail.
 */

/** One section: its header path ("env.production.vars") and its key/value entries. */
interface Section {
  path: string;
  entries: Map<string, string>;
}

interface RawConfig {
  text: string;
  sections: Section[];
}

const HEADER = /^\[\[?([^\]]+)\]\]?$/;
const KEY_VALUE = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/;

/** Reads a simple value: a double-quoted string, or the first bare token. */
function readValue(raw: string): string {
  const v = raw.trim();
  const quoted = /^"([^"]*)"/.exec(v);
  return quoted?.[1] ?? v.split(/\s+/)[0] ?? "";
}

function readSections(text: string): Section[] {
  const sections: Section[] = [{ path: "", entries: new Map() }];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const header = HEADER.exec(line);
    if (header?.[1] !== undefined) {
      sections.push({ path: header[1].trim(), entries: new Map() });
      continue;
    }
    const pair = KEY_VALUE.exec(line);
    const current = sections[sections.length - 1];
    if (pair?.[1] !== undefined && current) {
      current.entries.set(pair[1], readValue(pair[2] ?? ""));
    }
  }
  return sections;
}

function loadConfig(text: string): RawConfig {
  return { text, sections: readSections(text) };
}

const WRANGLER_TOML = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "wrangler.toml",
);
const real: RawConfig = loadConfig(readFileSync(WRANGLER_TOML, "utf8"));

const PRODUCTION = "env.production";
const isProductionSection = (path: string): boolean =>
  path === PRODUCTION || path.startsWith(`${PRODUCTION}.`);
const isVarsSection = (path: string): boolean =>
  path === "vars" || path === `${PRODUCTION}.vars`;

const findSection = (cfg: RawConfig, path: string): Section | null =>
  cfg.sections.find((s) => s.path === path) ?? null;

const entry = (cfg: RawConfig, path: string, key: string): string | null =>
  findSection(cfg, path)?.entries.get(key) ?? null;

/** The local-mode D1 placeholder id; production must have the real one (runbook step 3). */
const LOCAL_D1_PLACEHOLDER = "00000000-0000-0000-0000-000000000000";

/** The production worker name and its private URL (D-099). */
const PRODUCTION_NAME = "play";
const PRODUCTION_URL = "https://play.hebbel.workers.dev";

/** Fails when the dev flags appear: a JUDGE_MODE key anywhere, or a dev-stub value in the top-level vars or the production environment. */
export function noDevFlags(cfg: RawConfig): string | null {
  for (const s of cfg.sections) {
    if (s.entries.has("JUDGE_MODE")) {
      return `JUDGE_MODE must never appear in wrangler.toml, found in [${s.path || "top level"}]`;
    }
    if (isVarsSection(s.path) || isProductionSection(s.path)) {
      for (const value of s.entries.values()) {
        if (value === "dev-stub") {
          return `the dev-stub value must never appear as a var, found in [${s.path}]`;
        }
      }
    }
  }
  return null;
}

/** Fails when a secret appears as a var anywhere in the file. */
export function noSecretVars(cfg: RawConfig): string | null {
  const secrets = ["GROQ_API_KEY", "SESSION_SALT_SEED"] as const;
  for (const s of cfg.sections) {
    for (const secret of secrets) {
      if (s.entries.has(secret)) {
        return `secrets are Worker secrets, never vars (runbook step 5), found ${secret} in [${s.path || "top level"}]`;
      }
    }
  }
  return null;
}

/** The production environment is named play (D-099). */
export function productionName(cfg: RawConfig): string | null {
  const name = entry(cfg, PRODUCTION, "name");
  if (name === null) return `[${PRODUCTION}] must set name`;
  if (name !== PRODUCTION_NAME) {
    return `[${PRODUCTION}] name must be ${PRODUCTION_NAME} (D-099)`;
  }
  return null;
}

/** The production chain names the Groq provider with a model, never the fixture judge. */
export function productionChain(cfg: RawConfig): string | null {
  const chain = entry(cfg, `${PRODUCTION}.vars`, "JUDGE_CHAIN");
  if (chain === null) {
    return `[${PRODUCTION}.vars] must set JUDGE_CHAIN`;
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
  const section = findSection(cfg, `${PRODUCTION}.assets`);
  if (!section) return `no [${PRODUCTION}.assets] section`;
  const dir = section.entries.get("directory") ?? null;
  if (dir === null || dir === "") {
    return `[${PRODUCTION}.assets] must set directory`;
  }
  if (dir !== "../web/dist") {
    return `[${PRODUCTION}.assets] directory must point at the web build output (../web/dist)`;
  }
  return null;
}

/** The production D1 binding exists, with migrations_dir and a real database_id. */
export function productionD1(cfg: RawConfig): string | null {
  const section = findSection(cfg, `${PRODUCTION}.d1_databases`);
  if (!section) return `no [[${PRODUCTION}.d1_databases]] binding`;
  if ((section.entries.get("binding") ?? "") !== "DB") {
    return `[${PRODUCTION}.d1_databases] must bind DB`;
  }
  const migrations = section.entries.get("migrations_dir") ?? null;
  if (migrations === null || migrations === "") {
    return `[${PRODUCTION}.d1_databases] must set migrations_dir`;
  }
  const id = section.entries.get("database_id") ?? null;
  if (id === null || id === "" || id === LOCAL_D1_PLACEHOLDER) {
    return `[${PRODUCTION}.d1_databases] database_id must be the real id (runbook step 3), not the local placeholder`;
  }
  return null;
}

/** Production reads bundled days (runbook step 6, ADR-005). */
export function productionContentSource(cfg: RawConfig): string | null {
  return entry(cfg, `${PRODUCTION}.vars`, "CONTENT_SOURCE") === "bundled"
    ? null
    : `[${PRODUCTION}.vars] must set CONTENT_SOURCE = "bundled"`;
}

/** The private URL stays recorded in a comment (D-099, the runbook's URL placeholder). */
export function workerUrlCommented(cfg: RawConfig): string | null {
  return cfg.text.includes(PRODUCTION_URL)
    ? null
    : `the production URL (${PRODUCTION_URL}) must stay recorded in a comment`;
}

const CHECKS: Record<string, (cfg: RawConfig) => string | null> = {
  noDevFlags,
  noSecretVars,
  productionName,
  productionChain,
  productionAssets,
  productionD1,
  productionContentSource,
  workerUrlCommented,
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
  const CHAIN = 'JUDGE_CHAIN = "groq:openai/gpt-oss-20b"';

  it("fails when the production block contains JUDGE_MODE", () => {
    const cfg = plant(CHAIN, `${CHAIN}\nJUDGE_MODE = "dev-stub"`);
    expect(noDevFlags(cfg)).not.toBeNull();
  });

  it("fails when a dev-stub variable appears in the production environment", () => {
    const cfg = plant(CHAIN, `${CHAIN}\nSOME_FLAG = "dev-stub"`);
    expect(noDevFlags(cfg)).not.toBeNull();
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

  it("fails when the production name is wrong", () => {
    const cfg = plant('name = "play"', 'name = "wrong"');
    expect(productionName(cfg)).not.toBeNull();
  });

  it("fails when the production name is missing", () => {
    const cfg = plant('[env.production]\nname = "play"', "[env.production]");
    expect(productionName(cfg)).not.toBeNull();
  });

  it("fails when the assets directory does not point at the web build output", () => {
    const cfg = plant(
      'directory = "../web/dist"',
      'directory = "../web/build"',
    );
    expect(productionAssets(cfg)).not.toBeNull();
  });

  it("fails when the production assets section is missing", () => {
    // The planted text is the real [env.production.assets] block (P2-02); keep it
    // in sync when the block changes, so the plant still removes the section.
    const cfg = plant(
      '[env.production.assets]\nbinding = "ASSETS"\ndirectory = "../web/dist"\nnot_found_handling = "404-page"\nrun_worker_first = true\n',
      "",
    );
    expect(productionAssets(cfg)).not.toBeNull();
  });

  it("fails when the production D1 binding is missing", () => {
    const cfg = plant(
      '[[env.production.d1_databases]]\nbinding = "DB"\ndatabase_name = "hebbel"\ndatabase_id = "623f2819-0009-45aa-88ef-5fa34b3b312b"\nmigrations_dir = "migrations"\n',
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
      'database_id = "623f2819-0009-45aa-88ef-5fa34b3b312b"',
      `database_id = "${LOCAL_D1_PLACEHOLDER}"`,
    );
    expect(productionD1(cfg)).not.toBeNull();
  });

  it("fails when CONTENT_SOURCE is not bundled", () => {
    const cfg = plant(
      'CONTENT_SOURCE = "bundled"\n\n# The production D1 database',
      'CONTENT_SOURCE = "d1"\n\n# The production D1 database',
    );
    expect(productionContentSource(cfg)).not.toBeNull();
  });

  it("fails when the production URL comment is removed", () => {
    const cfg = loadConfig(
      real.text.replaceAll(PRODUCTION_URL, "https://redacted.invalid"),
    );
    expect(workerUrlCommented(cfg)).not.toBeNull();
  });
});
