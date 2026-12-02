// The e2e guard (P2-31). Twice a green suite could not run: an unset
// PLAYWRIGHT_BROWSERS_PATH left Playwright at an empty worktree cache (the
// P2-28 finish wedged for hours), and a vanished @playwright/test turned the
// P2-29 e2e step into a wall of launch errors. This module answers both
// questions before Playwright starts: where the browsers live (always, from
// the repository) and whether the package and the pinned build are actually
// installed. The pure functions carry all the logic and the messages;
// playwright.config.ts and the CLI hook at the bottom only feed them.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Repo-root-relative default (ADR-011): browsers live inside the repository. */
export const DEFAULT_BROWSERS_PATH = "app/.cache/ms-playwright";

/**
 * The absolute browsers directory. `appDir` is the directory holding
 * playwright.config.ts (app/); the repository root is its parent, so a
 * worktree checkout resolves to its own cache and the main checkout to its
 * own. An absolute PLAYWRIGHT_BROWSERS_PATH stands (the dev container's
 * volume); a relative one is repo-root-relative and is re-anchored here,
 * because Playwright would resolve it against its own working directory; an
 * unset or empty one falls back to the in-repository default.
 */
export function resolveBrowsersDir(
  appDir: string,
  envValue: string | undefined,
): string {
  const repoRoot = dirname(appDir);
  if (envValue !== undefined && envValue !== "" && isAbsolute(envValue))
    return envValue;
  return resolve(repoRoot, envValue || DEFAULT_BROWSERS_PATH);
}

export interface BrowserEntry {
  name: string;
  revision: string;
}

/** The browsers.json entries, narrowed from unknown; malformed input yields []. */
export function parseBrowsersJson(raw: string): BrowserEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const browsers = (parsed as { browsers?: unknown }).browsers;
  if (!Array.isArray(browsers)) return [];
  const entries: BrowserEntry[] = [];
  for (const item of browsers) {
    if (typeof item !== "object" || item === null) continue;
    const name = (item as { name?: unknown }).name;
    const revision = (item as { revision?: unknown }).revision;
    if (typeof name === "string" && typeof revision === "string") {
      entries.push({ name, revision });
    }
  }
  return entries;
}

/**
 * The build directories the suites need. Every project runs Chromium, headless
 * by default, which plays through the headless shell, so both pinned builds
 * must be in the cache, as `<name>-<revision>` directories.
 */
export function chromiumBuildDirNames(entries: BrowserEntry[]): string[] {
  return entries
    .filter(
      (entry) =>
        entry.name === "chromium" || entry.name === "chromium-headless-shell",
    )
    .map((entry) => `${entry.name}-${entry.revision}`);
}

export interface E2eGuardInput {
  /** @playwright/test resolves from the checkout's node_modules. */
  packagePresent: boolean;
  /** playwright-core's browsers.json was found and parsed. */
  browsersJsonReadable: boolean;
  browsersDir: string;
  /** Pinned build directories, e.g. ["chromium-1255", "chromium-headless-shell-1255"]. */
  expectedBuilds: string[];
  /** Directory names actually present in browsersDir. */
  presentBuilds: string[];
}

export interface E2eGuardResult {
  ok: boolean;
  /** One line: what is missing, and the exact command that fixes it. */
  line: string;
}

/** The verdict, as one line a caller can print and stop with. */
export function e2eGuard(input: E2eGuardInput): E2eGuardResult {
  if (!input.packagePresent) {
    return {
      ok: false,
      line: "e2e: @playwright/test is missing from node_modules. Fix: npm ci",
    };
  }
  if (!input.browsersJsonReadable) {
    return {
      ok: false,
      line: "e2e: the Playwright install is broken (playwright-core/browsers.json is unreadable). Fix: npm ci",
    };
  }
  const missing = input.expectedBuilds.filter(
    (build) => !input.presentBuilds.includes(build),
  );
  if (missing.length > 0) {
    return {
      ok: false,
      line: `e2e: the pinned browser build ${missing.join(" and ")} is missing at ${input.browsersDir}. Fix: npx playwright install chromium`,
    };
  }
  return {
    ok: true,
    line: `e2e: @playwright/test and the pinned builds ${input.expectedBuilds.join(", ")} are present at ${input.browsersDir}`,
  };
}

/**
 * playwright-core's browsers.json, resolved from the checkout's node_modules
 * (hoisted) or from @playwright/test's own dependencies. Resolved through the
 * package.json subpath, which the exports map always allows, then joined;
 * null when the install is absent or incomplete.
 */
export function findBrowsersJson(appDir: string): string | null {
  const nodeRequire = createRequire(join(appDir, "package.json"));
  let corePkg: string;
  try {
    corePkg = nodeRequire.resolve("playwright-core/package.json");
  } catch {
    try {
      const testPkg = nodeRequire.resolve("@playwright/test/package.json");
      corePkg = createRequire(testPkg).resolve("playwright-core/package.json");
    } catch {
      return null;
    }
  }
  const browsersJson = join(dirname(corePkg), "browsers.json");
  return existsSync(browsersJson) ? browsersJson : null;
}

/** The parsed browsers.json, or null when the file cannot be read. */
export function readBrowsersJson(
  browsersJsonPath: string,
): BrowserEntry[] | null {
  try {
    return parseBrowsersJson(readFileSync(browsersJsonPath, "utf8"));
  } catch {
    return null;
  }
}

/** The full check with the IO done: package, browsers.json, cache contents. */
export function runE2eCheck(appDir: string): E2eGuardResult {
  let packagePresent = false;
  try {
    createRequire(join(appDir, "package.json")).resolve(
      "@playwright/test/package.json",
    );
    packagePresent = true;
  } catch {
    // Reporting this is the guard's job, not throwing.
  }
  const browsersJson = findBrowsersJson(appDir);
  const entries = browsersJson ? readBrowsersJson(browsersJson) : null;
  const browsersDir = resolveBrowsersDir(
    appDir,
    process.env.PLAYWRIGHT_BROWSERS_PATH,
  );
  const presentBuilds = existsSync(browsersDir) ? readdirSync(browsersDir) : [];
  return e2eGuard({
    packagePresent,
    browsersJsonReadable: entries !== null && entries.length > 0,
    browsersDir,
    expectedBuilds: entries ? chromiumBuildDirNames(entries) : [],
    presentBuilds,
  });
}

// The thin CLI hook: `npm run test:e2e` runs this file before `playwright
// test`, so a missing package or build fails in one line instead of a
// webServer wedge or per-test launch errors. Skipped on import, so the config
// and the tests only use the functions above.
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  // app/tools/ops/src -> app/
  const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const verdict = runE2eCheck(appDir);
  if (verdict.ok) console.log(verdict.line);
  else console.error(verdict.line);
  process.exit(verdict.ok ? 0 : 1);
}
