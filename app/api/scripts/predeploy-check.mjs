// Pre-deploy guard for the production environment (P2-01, playbook/go-live.md step 5).
// Pure checks over wrangler.toml, package.json and the bundled content. It never runs
// wrangler, so it cannot touch login state, and it takes no XDG or cache redirects for the
// same reason. Exit 0 only when a production deploy is safe to attempt. The owner runs it
// as `npm run predeploy:check` from app/api/ before `wrangler deploy --env production`.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "./build-content.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = join(here, "..");
const repoRoot = join(here, "..", "..", "..");

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";
const PLACEHOLDER_ID = "REPLACE_WITH_D1_ID";
const PROD_HEADER = "[env.production]";
const ENVIRONMENT_KEY = "ENVIRONMENT";
/** Strings that must never appear in the production block (values or comments). */
const BANNED_IN_PRODUCTION = [
  "fixture",
  "local-dev-only-seed",
  "SESSION_SALT_SEED",
  "GROQ_API_KEY",
  "ACCESS_PASSPHRASE",
];
/** The gate passphrase is a Worker secret, never a var anywhere in the file (P2-19). */
const GATE_SECRET_KEY = "ACCESS_PASSPHRASE";
/** The gate switch: "1" on, "0" off (go-live step 14); anything else is a mistake. */
const GATE_SWITCH_KEY = "GATE_ENABLED";
const GATE_SWITCH_VALUES = new Set(["1", "0"]);

/** The dotted path of a `[table]` or `[[array of tables]]` header line, else null. */
const headerPath = (line) => {
  const m = /^\[\[?([^\]]+)\]\]?$/.exec(line.trim());
  return m?.[1].trim() ?? null;
};

/**
 * The text of the [env.production] section: from its header to the next table that is not
 * one of its subtables, or the end of the file. Empty when there is no block.
 */
export function productionBlock(toml) {
  const lines = toml.split("\n");
  const start = lines.findIndex((l) => l.trim() === PROD_HEADER);
  if (start === -1) return "";
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const path = headerPath(lines[i]);
    if (
      path !== null &&
      path !== "env.production" &&
      !path.startsWith("env.production.")
    ) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

/** The keys of a `[table]` section, its own entries only; null when the table is absent. */
export function tableKeys(toml, header) {
  const lines = toml.split("\n");
  const start = lines.findIndex((l) => l.trim() === header);
  if (start === -1) return null;
  const keys = [];
  for (let i = start + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith("[") && t.endsWith("]")) break;
    const m = t.match(/^([A-Za-z0-9_]+)\s*=/);
    if (m) keys.push(m[1]);
  }
  return keys;
}

/**
 * The config rules of acceptance criterion 6, shared with the file test. Returns one
 * problem per broken rule; the texts name fields and scripts, never values.
 */
export function configProblems({ wranglerToml, packageJson }) {
  const problems = [];
  const pkg = JSON.parse(packageJson);
  for (const [name, script] of Object.entries(pkg.scripts ?? {})) {
    if (name === "dev") continue;
    if (script.includes("dev-stub") || script.includes("JUDGE_MODE")) {
      problems.push(
        `scripts.${name} must not mention the dev stub flag or mode`,
      );
    }
  }
  if (wranglerToml.includes("JUDGE_MODE")) {
    problems.push("wrangler.toml must not mention JUDGE_MODE");
  }
  const block = productionBlock(wranglerToml);
  if (block === "") {
    problems.push("wrangler.toml has no [env.production] block");
    return problems;
  }
  for (const banned of BANNED_IN_PRODUCTION) {
    if (block.includes(banned)) {
      problems.push(`the production block must not contain ${banned}`);
    }
  }
  const chain = block.match(/^JUDGE_CHAIN\s*=\s*"([^"]*)"/m);
  if (!chain || !chain[1].includes("groq:")) {
    problems.push("the production JUDGE_CHAIN must name a groq chain");
  }
  if (!/^preview_urls\s*=\s*false\s*$/m.test(block)) {
    problems.push("the production block must set preview_urls = false");
  }
  // P2-19: the deploy path must know both gate states. The switch is present with the
  // value "1" (gate on, the private phase) or "0" (gate off, the public phase); a missing
  // or foreign value fails the deploy the same way the other production rules do.
  const gateSwitch = block.match(
    new RegExp(`^${GATE_SWITCH_KEY}\\s*=\\s*"([^"]*)"`, "m"),
  );
  if (!gateSwitch) {
    problems.push(
      'the production block must set GATE_ENABLED ("1" gate on, "0" gate off)',
    );
  } else if (!GATE_SWITCH_VALUES.has(gateSwitch[1])) {
    problems.push('GATE_ENABLED must be "1" or "0"');
  }
  if (new RegExp(`^\\s*${GATE_SECRET_KEY}\\s*=`, "m").test(wranglerToml)) {
    problems.push(
      `${GATE_SECRET_KEY} must be a Worker secret, never a var in wrangler.toml`,
    );
  }
  const topVars = tableKeys(wranglerToml, "[vars]");
  const prodVars = tableKeys(wranglerToml, "[env.production.vars]");
  if (!topVars || !prodVars) {
    problems.push("wrangler.toml must have [vars] and [env.production.vars]");
  } else {
    const expected = new Set([...topVars, ENVIRONMENT_KEY]);
    const actual = new Set(prodVars);
    for (const k of expected) {
      if (!actual.has(k)) problems.push(`the production vars are missing ${k}`);
    }
    for (const k of actual) {
      if (!expected.has(k)) {
        problems.push(`the production vars have an unexpected key ${k}`);
      }
    }
  }
  return problems;
}

/** Published days dated today (UTC) or later, from day file names like 2026-12-01.json. */
export function countFutureDays(fileNames, today) {
  return fileNames.filter(
    (f) => f.endsWith(".json") && f.slice(0, -".json".length) >= today,
  ).length;
}

/** The full pre-deploy check: the config rules plus the deploy blockers. */
export function predeployProblems({
  databaseId,
  staleBundle,
  futureDayCount,
  wranglerToml,
  packageJson,
}) {
  const problems = [];
  if (
    !databaseId ||
    databaseId === ZERO_UUID ||
    databaseId === PLACEHOLDER_ID
  ) {
    problems.push(
      "the production database_id is still a placeholder; paste the real id from `wrangler d1 create hebbel` (go-live step 4)",
    );
  }
  if (staleBundle) {
    problems.push(
      "the content bundle is stale; run npm run content:build -w @hebbel/api",
    );
  }
  if (futureDayCount === 0) {
    problems.push(
      "no published day is dated today or later; publish and bundle the next days (go-live step 2)",
    );
  }
  problems.push(...configProblems({ wranglerToml, packageJson }));
  return problems;
}

function run() {
  const wranglerToml = readFileSync(join(apiDir, "wrangler.toml"), "utf8");
  const packageJson = readFileSync(join(apiDir, "package.json"), "utf8");
  const generated = join(apiDir, "src", "content", "bundled.generated.ts");
  const staleBundle =
    !existsSync(generated) || readFileSync(generated, "utf8") !== render();
  const daysDir = join(repoRoot, "content", "days");
  const files = existsSync(daysDir) ? readdirSync(daysDir) : [];
  const today = new Date().toISOString().slice(0, 10);
  const future = countFutureDays(files, today);
  const databaseId =
    productionBlock(wranglerToml).match(/database_id\s*=\s*"([^"]*)"/)?.[1] ??
    "";
  const problems = predeployProblems({
    databaseId,
    staleBundle,
    futureDayCount: future,
    wranglerToml,
    packageJson,
  });
  console.log(`published days dated ${today} or later: ${future}`);
  if (future > 0 && future < 5) {
    console.warn(
      "fewer than five future days are bundled; generate and publish the next batch soon (go-live step 2)",
    );
  }
  for (const p of problems) console.error(`predeploy:check: ${p}`);
  if (problems.length > 0) {
    console.error(
      `predeploy:check failed with ${problems.length} problem(s); fix them before deploying`,
    );
    process.exit(1);
  }
  console.log("predeploy:check passed");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run();
}
