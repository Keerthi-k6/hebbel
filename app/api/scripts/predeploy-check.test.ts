import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  configProblems,
  countFutureDays,
  predeployProblems,
  productionBlock,
  tableKeys,
} from "./predeploy-check.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** A wrangler.toml that passes every rule. Tests break one rule at a time. */
const CLEAN_TOML = `name = "hebbel-api"
main = "src/worker.ts"
workers_dev = false

[[d1_databases]]
binding = "DB"
database_id = "00000000-0000-0000-0000-000000000000"

[vars]
JUDGE_CHAIN = "fixture"
CONTENT_SOURCE = "bundled"
GATE_ENABLED = "1"

[env.production]
name = "play"
workers_dev = true
preview_urls = false

[env.production.vars]
JUDGE_CHAIN = "groq:openai/gpt-oss-20b"
ENVIRONMENT = "production"
CONTENT_SOURCE = "bundled"
GATE_ENABLED = "1"

[[env.production.d1_databases]]
binding = "DB"
database_id = "11111111-2222-3333-4444-555555555555"
`;

const CLEAN_PKG = JSON.stringify({
  scripts: {
    dev: "wrangler dev --var JUDGE_MODE:dev-stub",
    build: "tsc -b",
  },
});

const cleanInput = () => ({
  databaseId: "11111111-2222-3333-4444-555555555555",
  staleBundle: false,
  futureDayCount: 14,
  wranglerToml: CLEAN_TOML,
  packageJson: CLEAN_PKG,
});

describe("productionBlock", () => {
  it("runs from the header to the end of the file", () => {
    const block = productionBlock(CLEAN_TOML);
    expect(block).toContain('name = "play"');
    expect(block).toContain("database_id");
  });

  it("stops at the next table that is not a production subtable", () => {
    const block = productionBlock(`${CLEAN_TOML}\n[env.staging]\nname = "s"\n`);
    expect(block).not.toContain("[env.staging]");
  });

  it("is empty without a production block", () => {
    expect(productionBlock('[vars]\nA = "1"\n')).toBe("");
  });
});

describe("tableKeys", () => {
  it("reads the keys of its own section, not subtables", () => {
    expect(tableKeys(CLEAN_TOML, "[vars]")).toEqual([
      "JUDGE_CHAIN",
      "CONTENT_SOURCE",
      "GATE_ENABLED",
    ]);
    expect(tableKeys(CLEAN_TOML, "[env.production.vars]")).toEqual([
      "JUDGE_CHAIN",
      "ENVIRONMENT",
      "CONTENT_SOURCE",
      "GATE_ENABLED",
    ]);
  });

  it("is null when the table is absent", () => {
    expect(tableKeys(CLEAN_TOML, "[nope]")).toBeNull();
  });
});

describe("configProblems", () => {
  it("a clean config passes", () => {
    expect(
      configProblems({ wranglerToml: CLEAN_TOML, packageJson: CLEAN_PKG }),
    ).toEqual([]);
  });

  it("a non-dev script mentioning the dev stub fails; the dev script may", () => {
    const pkg = JSON.stringify({
      scripts: {
        dev: "wrangler dev --var JUDGE_MODE:dev-stub",
        deploy: "wrangler deploy --env production --var JUDGE_MODE:dev-stub",
      },
    });
    const problems = configProblems({
      wranglerToml: CLEAN_TOML,
      packageJson: pkg,
    });
    expect(problems).toEqual([
      "scripts.deploy must not mention the dev stub flag or mode",
    ]);
  });

  it("a non-dev script mentioning JUDGE_MODE fails", () => {
    const pkg = JSON.stringify({
      scripts: { deploy: "wrangler deploy JUDGE_MODE" },
    });
    expect(
      configProblems({ wranglerToml: CLEAN_TOML, packageJson: pkg }).length,
    ).toBe(1);
  });

  it("wrangler.toml mentioning JUDGE_MODE anywhere fails", () => {
    const toml = `${CLEAN_TOML}# JUDGE_MODE note\n`;
    expect(
      configProblems({ wranglerToml: toml, packageJson: CLEAN_PKG }),
    ).toContain("wrangler.toml must not mention JUDGE_MODE");
  });

  it("each banned string in the production block fails", () => {
    for (const banned of [
      "fixture",
      "local-dev-only-seed",
      "SESSION_SALT_SEED",
      "GROQ_API_KEY",
      "ACCESS_PASSPHRASE",
    ]) {
      const toml = CLEAN_TOML.replace(
        "[env.production]\n",
        `[env.production]\n${banned}_NOTE = "x"\n`,
      );
      const problems = configProblems({
        wranglerToml: toml,
        packageJson: CLEAN_PKG,
      });
      expect(problems).toContain(
        `the production block must not contain ${banned}`,
      );
    }
  });

  it("a production JUDGE_CHAIN without groq: fails", () => {
    const toml = CLEAN_TOML.replace(
      'JUDGE_CHAIN = "groq:openai/gpt-oss-20b"',
      'JUDGE_CHAIN = "openai/gpt-oss-20b"',
    );
    expect(
      configProblems({ wranglerToml: toml, packageJson: CLEAN_PKG }),
    ).toContain("the production JUDGE_CHAIN must name a groq chain");
  });

  it("a missing or true preview_urls fails", () => {
    for (const over of [
      ["preview_urls = false\n", ""],
      ["preview_urls = false", "preview_urls = true"],
    ]) {
      const toml = CLEAN_TOML.replace(over[0], over[1]);
      expect(
        configProblems({ wranglerToml: toml, packageJson: CLEAN_PKG }),
      ).toContain("the production block must set preview_urls = false");
    }
  });

  it("production vars must be the top-level vars plus ENVIRONMENT", () => {
    const missing = CLEAN_TOML.replace(
      'CONTENT_SOURCE = "bundled"\nGATE_ENABLED = "1"\n\n[[env.production',
      'GATE_ENABLED = "1"\n\n[[env.production',
    );
    expect(
      configProblems({ wranglerToml: missing, packageJson: CLEAN_PKG }),
    ).toContain("the production vars are missing CONTENT_SOURCE");
    const extra = CLEAN_TOML.replace(
      "[env.production.vars]\n",
      '[env.production.vars]\nALLOW_FIXTURE_DAY = "1"\n',
    );
    expect(
      configProblems({ wranglerToml: extra, packageJson: CLEAN_PKG }),
    ).toContain("the production vars have an unexpected key ALLOW_FIXTURE_DAY");
  });

  it("a missing production block fails", () => {
    const problems = configProblems({
      wranglerToml: '[vars]\nA = "1"\n',
      packageJson: CLEAN_PKG,
    });
    expect(problems).toContain("wrangler.toml has no [env.production] block");
  });

  it("a missing GATE_ENABLED in the production block fails (P2-19)", () => {
    const toml = CLEAN_TOML.replaceAll('GATE_ENABLED = "1"\n', "");
    expect(
      configProblems({ wranglerToml: toml, packageJson: CLEAN_PKG }),
    ).toContain(
      'the production block must set GATE_ENABLED ("1" gate on, "0" gate off)',
    );
  });

  it('GATE_ENABLED knows both states: "1" and "0" pass, anything else fails', () => {
    for (const value of ["1", "0"]) {
      const toml = CLEAN_TOML.replaceAll(
        'GATE_ENABLED = "1"',
        `GATE_ENABLED = "${value}"`,
      );
      expect(
        configProblems({ wranglerToml: toml, packageJson: CLEAN_PKG }),
      ).toEqual([]);
    }
    const bad = CLEAN_TOML.replaceAll(
      'GATE_ENABLED = "1"',
      'GATE_ENABLED = "on"',
    );
    expect(
      configProblems({ wranglerToml: bad, packageJson: CLEAN_PKG }),
    ).toContain('GATE_ENABLED must be "1" or "0"');
  });

  it("the gate passphrase as a var anywhere in the file fails", () => {
    const top = CLEAN_TOML.replace(
      "[env.production]\n",
      '[env.production]\nACCESS_PASSPHRASE = "x"\n',
    );
    expect(
      configProblems({ wranglerToml: top, packageJson: CLEAN_PKG }),
    ).toContain(
      "ACCESS_PASSPHRASE must be a Worker secret, never a var in wrangler.toml",
    );
    const local = `${CLEAN_TOML}\n[vars]\nACCESS_PASSPHRASE = "x"\n`;
    expect(
      configProblems({ wranglerToml: local, packageJson: CLEAN_PKG }),
    ).toContain(
      "ACCESS_PASSPHRASE must be a Worker secret, never a var in wrangler.toml",
    );
  });
});

describe("countFutureDays", () => {
  const today = "2026-12-01";

  it("counts days dated today or later", () => {
    expect(
      countFutureDays(
        ["2026-11-30.json", "2026-12-01.json", "2026-12-02.json", "readme.txt"],
        today,
      ),
    ).toBe(2);
  });

  it("counts zero with no files", () => {
    expect(countFutureDays([], today)).toBe(0);
  });
});

describe("predeployProblems", () => {
  it("a clean input passes", () => {
    expect(predeployProblems(cleanInput())).toEqual([]);
  });

  it("each placeholder database id fails", () => {
    for (const databaseId of [
      "00000000-0000-0000-0000-000000000000",
      "REPLACE_WITH_D1_ID",
      "",
    ]) {
      const problems = predeployProblems({ ...cleanInput(), databaseId });
      expect(problems.some((p) => p.includes("database_id"))).toBe(true);
    }
  });

  it("a stale bundle fails", () => {
    const problems = predeployProblems({ ...cleanInput(), staleBundle: true });
    expect(problems.some((p) => p.includes("stale"))).toBe(true);
  });

  it("zero future days fails; some future days pass", () => {
    expect(
      predeployProblems({ ...cleanInput(), futureDayCount: 0 }).some((p) =>
        p.includes("no published day"),
      ),
    ).toBe(true);
    expect(predeployProblems({ ...cleanInput(), futureDayCount: 3 })).toEqual(
      [],
    );
  });

  it("config problems are included", () => {
    const problems = predeployProblems({
      ...cleanInput(),
      wranglerToml: '[vars]\nA = "1"\n',
    });
    expect(problems).toContain("wrangler.toml has no [env.production] block");
  });
});

describe("the real config files (criterion 6)", () => {
  it("wrangler.toml and package.json pass every rule", () => {
    const problems = configProblems({
      wranglerToml: readFileSync(join(here, "..", "wrangler.toml"), "utf8"),
      packageJson: readFileSync(join(here, "..", "package.json"), "utf8"),
    });
    expect(problems).toEqual([]);
  });
});
