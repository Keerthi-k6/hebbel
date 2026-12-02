import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  chromiumBuildDirNames,
  type E2eGuardInput,
  e2eGuard,
  parseBrowsersJson,
  resolveBrowsersDir,
  runE2eCheck,
} from "./e2e-check.ts";

const BROWSERS_JSON = JSON.stringify({
  comment: "Playwright's own pinned-build list, shape only",
  browsers: [
    { name: "chromium", revision: "1255", browserType: "chromium" },
    {
      name: "chromium-headless-shell",
      revision: "1255",
      browserType: "chromium",
    },
    { name: "firefox", revision: "1490", browserType: "firefox" },
  ],
});

describe("resolveBrowsersDir", () => {
  const APP_DIR = "/repo/app";

  it("falls back to the in-repository default when the variable is unset", () => {
    expect(resolveBrowsersDir(APP_DIR, undefined)).toBe(
      "/repo/app/.cache/ms-playwright",
    );
  });

  it("treats an empty variable as unset", () => {
    expect(resolveBrowsersDir(APP_DIR, "")).toBe(
      "/repo/app/.cache/ms-playwright",
    );
  });

  it("re-anchors a repo-root-relative value (the shell profile's form)", () => {
    expect(resolveBrowsersDir(APP_DIR, "app/.cache/ms-playwright")).toBe(
      "/repo/app/.cache/ms-playwright",
    );
  });

  it("lets an absolute value stand (the dev container's volume)", () => {
    expect(resolveBrowsersDir(APP_DIR, "/abs/cache")).toBe("/abs/cache");
  });

  it("resolves from a worktree checkout to that worktree's cache", () => {
    expect(resolveBrowsersDir("/repo/.worktrees/P2-31/app", undefined)).toBe(
      "/repo/.worktrees/P2-31/app/.cache/ms-playwright",
    );
  });

  it("accepts the config's trailing-slash directory form", () => {
    expect(resolveBrowsersDir("/repo/app/", undefined)).toBe(
      "/repo/app/.cache/ms-playwright",
    );
  });
});

describe("parseBrowsersJson and chromiumBuildDirNames", () => {
  it("reads the chromium entries and skips the other browsers", () => {
    expect(chromiumBuildDirNames(parseBrowsersJson(BROWSERS_JSON))).toEqual([
      "chromium-1255",
      "chromium-headless-shell-1255",
    ]);
  });

  it("yields nothing for malformed input (failure path)", () => {
    expect(parseBrowsersJson("not json")).toEqual([]);
    expect(parseBrowsersJson("{}")).toEqual([]);
    expect(
      parseBrowsersJson(JSON.stringify({ browsers: ["chromium", null] })),
    ).toEqual([]);
  });
});

describe("e2eGuard", () => {
  const base: E2eGuardInput = {
    packagePresent: true,
    browsersJsonReadable: true,
    browsersDir: "/repo/app/.cache/ms-playwright",
    expectedBuilds: ["chromium-1255", "chromium-headless-shell-1255"],
    presentBuilds: ["chromium-1255", "chromium-headless-shell-1255"],
  };

  it("passes when the package and both pinned builds are present", () => {
    const result = e2eGuard(base);
    expect(result.ok).toBe(true);
    expect(result.line).toContain("chromium-1255");
    expect(result.line).toContain(base.browsersDir);
  });

  it("names the package and npm ci when @playwright/test is missing", () => {
    const result = e2eGuard({ ...base, packagePresent: false });
    expect(result.ok).toBe(false);
    expect(result.line).toContain("@playwright/test");
    expect(result.line).toContain("npm ci");
  });

  it("names the broken install when browsers.json is unreadable", () => {
    const result = e2eGuard({ ...base, browsersJsonReadable: false });
    expect(result.ok).toBe(false);
    expect(result.line).toContain("browsers.json");
    expect(result.line).toContain("npm ci");
  });

  it("names the missing build, its path and the install command", () => {
    const result = e2eGuard({ ...base, presentBuilds: ["chromium-1255"] });
    expect(result.ok).toBe(false);
    expect(result.line).toContain("chromium-headless-shell-1255");
    expect(result.line).toContain(base.browsersDir);
    expect(result.line).toContain("npx playwright install chromium");
  });
});

describe("runE2eCheck", () => {
  const created: string[] = [];
  const savedEnv = process.env.PLAYWRIGHT_BROWSERS_PATH;

  /** A fake checkout: a repo root with app/ inside, node_modules and,
   * optionally, the browser cache. The default browsers path resolves through
   * app/'s parent, so the temp dir stands in for the repository root. */
  function fixture(withBuild: boolean, withPackage = true): string {
    const root = mkdtempSync(path.join(tmpdir(), "hebbel-e2e-check-"));
    created.push(root);
    const app = path.join(root, "app");
    mkdirSync(app, { recursive: true });
    if (withPackage) {
      mkdirSync(path.join(app, "node_modules", "@playwright", "test"), {
        recursive: true,
      });
      writeFileSync(
        path.join(app, "node_modules", "@playwright", "test", "package.json"),
        JSON.stringify({ name: "@playwright/test", version: "1.65.1" }),
      );
      mkdirSync(path.join(app, "node_modules", "playwright-core"), {
        recursive: true,
      });
      writeFileSync(
        path.join(app, "node_modules", "playwright-core", "package.json"),
        JSON.stringify({ name: "playwright-core", version: "1.65.1" }),
      );
      writeFileSync(
        path.join(app, "node_modules", "playwright-core", "browsers.json"),
        BROWSERS_JSON,
      );
    }
    if (withBuild) {
      mkdirSync(path.join(app, ".cache", "ms-playwright", "chromium-1255"), {
        recursive: true,
      });
      mkdirSync(
        path.join(
          app,
          ".cache",
          "ms-playwright",
          "chromium-headless-shell-1255",
        ),
        {
          recursive: true,
        },
      );
    }
    return app;
  }

  afterEach(() => {
    for (const dir of created.splice(0))
      rmSync(dir, { recursive: true, force: true });
    if (savedEnv === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    else process.env.PLAYWRIGHT_BROWSERS_PATH = savedEnv;
  });

  it("reports ok on a complete fixture install", () => {
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    const app = fixture(true);
    const result = runE2eCheck(app);
    expect(result.ok).toBe(true);
    expect(result.line).toContain("chromium-1255");
  });

  it("fails with the install command when the cache lacks the build", () => {
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    const result = runE2eCheck(fixture(false));
    expect(result.ok).toBe(false);
    expect(result.line).toContain("chromium-headless-shell-1255");
    expect(result.line).toContain("npx playwright install chromium");
  });

  it("fails with npm ci when the package is missing", () => {
    delete process.env.PLAYWRIGHT_BROWSERS_PATH;
    const result = runE2eCheck(fixture(false, false));
    expect(result.ok).toBe(false);
    expect(result.line).toContain("@playwright/test");
    expect(result.line).toContain("npm ci");
  });
});
