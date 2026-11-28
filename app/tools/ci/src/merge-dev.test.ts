import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { main } from "../merge-dev.mjs";
import {
  checkReviews,
  expandBraces,
  isAllowedFile,
  markAuditDone,
  mergeDev,
  parseAllowedFiles,
  parseFrontMatter,
  parseReview,
  Refusal,
} from "../merge-dev-lib.mjs";
import {
  commitAll,
  git,
  initRepo,
  makeScratch,
  removeScratch,
  write,
} from "./test-helpers";

const ID = "P9-01";

// Git-based tests spawn many git processes and time out at the default 5000 ms when
// several agents share the machine (D-020).
const GIT_TEST_TIMEOUT_MS = 30_000;

function taskFile(risk: string): string {
  return [
    "---",
    `id: ${ID}`,
    "title: Demo",
    `risk: ${risk}`,
    "---",
    "",
    "## Goal",
    "",
    "Demo.",
    "",
    "## Allowed files",
    "",
    "- `src/**` (new)",
    "- `docs/{a,b}/` (new)",
    "- `app/package.json` (scripts only)",
    "",
    "## Checks",
    "",
    "- `npm run ci`",
    "",
  ].join("\n");
}

function reviewSection(
  reviewer: string,
  head: string,
  verdict = "pass",
  findings = "",
): string {
  return [
    `## Review: ${reviewer}`,
    "",
    `- task: ${ID}`,
    `- reviewer: ${reviewer}`,
    "- model: opus",
    `- commit: ${head.slice(0, 12)}`,
    "",
    "### Findings",
    findings || "- [non-blocking] src/a.ts:1 naming nit",
    "",
    `- verdict: ${verdict}`,
    "",
  ].join("\n");
}

function goodReview(head: string): string {
  return `# Reviews for ${ID}\n\n${reviewSection("reviewer", head)}\n${reviewSection("security-reviewer", head)}`;
}

type Setup = {
  risk?: string;
  noTaskFile?: boolean;
  changes?: Record<string, string>;
  review?: ((head: string) => string) | null;
  ci?: "recorded" | "none";
  noBranch?: boolean;
  worktree?: boolean;
  taskDir?: string;
};

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) removeScratch(d);
});

function setup(options: Setup = {}) {
  const dir = makeScratch("merge");
  dirs.push(dir);
  initRepo(dir);
  write(
    dir,
    "app/package.json",
    `${JSON.stringify({ name: "x", scripts: { a: "1" } }, null, 2)}\n`,
  );
  write(dir, "README.md", "readme\n");
  if (!options.noTaskFile)
    write(
      dir,
      `tasks/${options.taskDir ?? "review"}/${ID}-demo.md`,
      taskFile(options.risk ?? "low"),
    );
  commitAll(dir, "base");
  // merge:dev runs from the checkout on dev, so the queue checkout is dev.
  git(dir, "checkout", "-q", "-b", "dev");

  let head = git(dir, "rev-parse", "HEAD");
  if (!options.noBranch) {
    git(dir, "checkout", "-q", "-b", `task/${ID}`);
    for (const [path, content] of Object.entries(
      options.changes ?? { "src/a.ts": "export {};\n" },
    )) {
      write(dir, path, content);
    }
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "--allow-empty", "-m", "task work");
    head = git(dir, "rev-parse", "HEAD");
    git(dir, "checkout", "-q", "dev");
  }
  if (options.worktree) {
    git(
      dir,
      "worktree",
      "add",
      "-q",
      join(dir, ".worktrees", ID),
      `task/${ID}`,
    );
    // the checkout of task/<id> in main is no longer possible, which is the real situation
  }
  if (options.review !== null) {
    write(dir, `ops/reviews/${ID}.md`, (options.review ?? goodReview)(head));
    write(dir, ".gitignore", ".worktrees/\n");
    commitAll(dir, "reviews");
  } else {
    write(dir, ".gitignore", ".worktrees/\n");
    commitAll(dir, "ignore");
  }
  if ((options.ci ?? "recorded") === "recorded") {
    const rec = join(dir, ".git", "hebbel-ci");
    mkdirSync(rec, { recursive: true });
    writeFileSync(
      join(rec, `${head}.json`),
      JSON.stringify({
        sha: head,
        passed: true,
        clean: true,
        recordedAt: "now",
      }),
    );
  }
  return { dir, head };
}

const quiet = { log: () => {} };

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(Refusal);
    return (error as Error).message;
  }
  throw new Error("expected a refusal, but the merge was allowed");
}

describe("merge:dev success path", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  it("merges with --no-ff, cleans up and writes the audit entry", async () => {
    const { dir, head } = setup({ worktree: true });
    const result = await mergeDev({ id: ID, cwd: dir, ...quiet });

    expect(result.ci).toBe("recorded result");
    expect(git(dir, "rev-parse", "--abbrev-ref", "HEAD")).toBe("dev");
    // a merge commit has two parents, and the task head is one of them
    const parents = git(
      dir,
      "rev-list",
      "--parents",
      "-n",
      "1",
      result.mergeCommit,
    ).split(" ");
    expect(parents).toHaveLength(3);
    expect(parents).toContain(head);
    expect(existsSync(join(dir, "src/a.ts"))).toBe(true);
    // worktree and local branch removed
    expect(existsSync(join(dir, ".worktrees", ID))).toBe(false);
    expect(git(dir, "branch", "--list", `task/${ID}`)).toBe("");
    // audit entry appended and committed
    const audit = readFileSync(join(dir, "ops/audit", `${ID}.md`), "utf8");
    expect(audit).toContain("## Merge result");
    expect(audit).toContain(result.mergeCommit);
    expect(git(dir, "log", "-1", "--format=%s")).toBe(
      `audit: merge result for ${ID}`,
    );
    expect(git(dir, "status", "--porcelain")).toBe("");
  });

  it("moves the task file to tasks/done and sets the audit status, in the merge result commit", async () => {
    const { dir } = setup();
    await mergeDev({ id: ID, cwd: dir, ...quiet });
    expect(existsSync(join(dir, `tasks/review/${ID}-demo.md`))).toBe(false);
    expect(existsSync(join(dir, `tasks/done/${ID}-demo.md`))).toBe(true);
    const audit = readFileSync(join(dir, "ops/audit", `${ID}.md`), "utf8");
    expect(audit).toMatch(/^status: done$/m);
    expect(audit).toContain(`moved to tasks/done/${ID}-demo.md`);
    // one commit carries the audit entry and the task move
    const files = git(
      dir,
      "show",
      "--name-only",
      "--no-renames",
      "--format=",
      "HEAD",
    )
      .split("\n")
      .sort();
    expect(files).toEqual(
      [
        `ops/audit/${ID}.md`,
        `tasks/done/${ID}-demo.md`,
        `tasks/review/${ID}-demo.md`,
      ].sort(),
    );
  });

  it("appends to an existing audit entry and deletes the remote branch", async () => {
    const { dir } = setup();
    write(
      dir,
      `ops/audit/${ID}.md`,
      "---\nid: P9-01\nstatus: review\n---\n\n# Audit\n\nstarted\n",
    );
    commitAll(dir, "audit start");
    const remote = makeScratch("remote");
    dirs.push(remote);
    git(remote, "init", "-q", "--bare");
    git(dir, "remote", "add", "origin", remote);
    git(dir, "push", "-q", "origin", `task/${ID}`);
    expect(git(remote, "branch", "--list", `task/${ID}`)).toContain(
      `task/${ID}`,
    );

    await mergeDev({ id: ID, cwd: dir, ...quiet });
    expect(git(remote, "branch", "--list", `task/${ID}`)).toBe("");
    const audit = readFileSync(join(dir, "ops/audit", `${ID}.md`), "utf8");
    expect(audit).toContain("# Audit\n\nstarted\n");
    expect(audit).toMatch(/^status: done$/m);
    expect(audit).not.toMatch(/status: review/);
    expect(audit).toContain("## Merge result");
  });

  it("re-runs CI when no result is recorded, and merges if it passes", async () => {
    const { dir } = setup({ ci: "none" });
    let ran = 0;
    const result = await mergeDev({
      id: ID,
      cwd: dir,
      ...quiet,
      runCi: () => {
        ran++;
        return { passed: true };
      },
    });
    expect(ran).toBe(1);
    expect(result.ci).toBe("re-run");
  });

  it("allows package.json changes that touch only scripts", async () => {
    const { dir } = setup({
      changes: {
        "app/package.json": `${JSON.stringify({ name: "x", scripts: { a: "1", b: "2" } }, null, 2)}\n`,
      },
    });
    await expect(
      mergeDev({ id: ID, cwd: dir, ...quiet }),
    ).resolves.toBeTruthy();
  });
});

describe("merge:dev refusals", { timeout: GIT_TEST_TIMEOUT_MS }, () => {
  it("refuses an invalid task id", async () => {
    const { dir } = setup();
    expect(await refusal(mergeDev({ id: "../x", cwd: dir, ...quiet }))).toMatch(
      /invalid task id/,
    );
    expect(await refusal(mergeDev({ id: "", cwd: dir, ...quiet }))).toMatch(
      /invalid task id/,
    );
  });

  it.each(["main", "master", "release", "Dev", ""])(
    "refuses target %j",
    async (target) => {
      const { dir } = setup();
      expect(
        await refusal(mergeDev({ id: ID, target, cwd: dir, ...quiet })),
      ).toMatch(/only merges into dev/);
      expect(existsSync(join(dir, "src/a.ts"))).toBe(false);
    },
  );

  it("refuses --into main through the command line entry point", async () => {
    const { dir } = setup();
    const cwd = process.cwd();
    process.chdir(dir);
    const errors: string[] = [];
    const original = console.error;
    console.error = (m: string) => errors.push(m);
    try {
      expect(await main([ID, "--into", "main"])).toBe(1);
      expect(await main([])).toBe(2);
    } finally {
      console.error = original;
      process.chdir(cwd);
    }
    expect(errors.join("\n")).toMatch(/refused: .*only merges into dev/);
  });

  it("refuses when the task branch does not exist", async () => {
    const { dir } = setup({ noBranch: true });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /does not exist/,
    );
  });

  it("refuses a dirty working tree", async () => {
    const { dir } = setup();
    write(dir, "README.md", "changed\n");
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /not clean/,
    );
  });

  it.each(["high", "unknown", ""])("refuses risk %j", async (risk) => {
    const { dir } = setup({ risk });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /only low and medium/,
    );
  });

  it("refuses when there is no task file", async () => {
    const { dir } = setup({ noTaskFile: true });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /no task file/,
    );
  });

  it("refuses a branch that changed files outside the allowed list", async () => {
    const { dir } = setup({
      changes: { "src/a.ts": "x\n", "ops/STOP": "", "evil.sh": "rm\n" },
    });
    const message = await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }));
    expect(message).toMatch(/outside the task's allowed files/);
    expect(message).toContain("evil.sh");
  });

  it("refuses a package.json change outside scripts", async () => {
    const { dir } = setup({
      changes: {
        "app/package.json": `${JSON.stringify({ name: "x", scripts: { a: "1" }, dependencies: { evil: "1.0.0" } }, null, 2)}\n`,
      },
    });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /outside "scripts"/,
    );
  });

  it("refuses a branch with no changes", async () => {
    const { dir } = setup({ changes: {} });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /no changes/,
    );
  });

  it("refuses when the review file is missing", async () => {
    const { dir } = setup({ review: null });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /ops\/reviews\/P9-01.md does not exist/,
    );
  });

  it("refuses when one reviewer is missing", async () => {
    const { dir } = setup({
      review: (head) => `# R\n\n${reviewSection("reviewer", head)}`,
    });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /no review from security-reviewer/,
    );
  });

  it("refuses a block verdict", async () => {
    const { dir } = setup({
      review: (head) =>
        `# R\n\n${reviewSection("reviewer", head)}\n${reviewSection("security-reviewer", head, "block")}`,
    });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /security-reviewer: verdict is "block"/,
    );
  });

  it("refuses a pass verdict that still lists a blocking finding", async () => {
    const finding = "- [blocking] src/a.ts:3 unsanitised input";
    const { dir } = setup({
      review: (head) =>
        `# R\n\n${reviewSection("reviewer", head, "pass", finding)}\n${reviewSection("security-reviewer", head)}`,
    });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /reviewer: 1 blocking finding/,
    );
  });

  it("refuses a review of a different commit", async () => {
    const { dir } = setup({
      review: () => goodReview("0123456789abcdef0123456789abcdef01234567"),
    });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /is not the branch head/,
    );
  });

  it("refuses an unfilled review template (verdict: pass | block)", async () => {
    const { dir } = setup({
      review: (head) =>
        goodReview(head).replace(/verdict: pass/g, "verdict: pass | block"),
    });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /verdict is "pass \| block"/,
    );
  });

  it("refuses when CI has no record and the re-run fails", async () => {
    const { dir } = setup({ ci: "none" });
    const message = await refusal(
      mergeDev({
        id: ID,
        cwd: dir,
        ...quiet,
        runCi: () => ({ passed: false, reason: "lint failed" }),
      }),
    );
    expect(message).toMatch(/CI did not pass.*lint failed/);
    expect(git(dir, "branch", "--list", "dev")).toContain("dev");
    expect(existsSync(join(dir, "src/a.ts"))).toBe(false);
  });

  it("refuses when CI has no record and there is no worktree to re-run in", async () => {
    const { dir } = setup({ ci: "none" });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /no worktree/,
    );
  });

  it("does not trust a CI record from a dirty tree", async () => {
    const { dir, head } = setup({ ci: "none" });
    const rec = join(dir, ".git", "hebbel-ci");
    mkdirSync(rec, { recursive: true });
    writeFileSync(
      join(rec, `${head}.json`),
      JSON.stringify({ sha: head, passed: true, clean: false }),
    );
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /no worktree/,
    );
  });

  it.each(["main", `task/${ID}`])(
    "refuses to run from the checkout on %j",
    async (branch) => {
      const { dir } = setup();
      const devBefore = git(dir, "rev-parse", "dev");
      git(dir, "checkout", "-q", branch);
      expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
        new RegExp(`current branch is "${branch}", not dev`),
      );
      expect(git(dir, "rev-parse", "dev")).toBe(devBefore);
      expect(git(dir, "branch", "--list", `task/${ID}`)).toContain(
        `task/${ID}`,
      );
    },
  );

  it("refuses a detached HEAD", async () => {
    const { dir } = setup();
    git(dir, "checkout", "-q", "--detach");
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /current branch is "HEAD", not dev/,
    );
  });

  it("refuses a task file that is not in tasks/review", async () => {
    const { dir } = setup({ taskDir: "doing" });
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /is not in tasks\/review\/: run task:finish first/,
    );
    expect(existsSync(join(dir, "src/a.ts"))).toBe(false);
  });

  it("refuses when the task file is already in tasks/done", async () => {
    const { dir } = setup();
    write(dir, `tasks/done/${ID}-demo.md`, "old\n");
    commitAll(dir, "old copy in done");
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /tasks\/done\/P9-01-demo.md already exists/,
    );
  });

  it("aborts and refuses when the merge conflicts", async () => {
    const { dir } = setup({ changes: { "src/a.ts": "from task\n" } });
    write(dir, "src/a.ts", "from dev\n");
    commitAll(dir, "conflicting change on dev");
    const before = git(dir, "rev-parse", "dev");
    expect(await refusal(mergeDev({ id: ID, cwd: dir, ...quiet }))).toMatch(
      /failed and was aborted/,
    );
    expect(git(dir, "rev-parse", "dev")).toBe(before);
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(git(dir, "branch", "--list", `task/${ID}`)).toContain(`task/${ID}`);
  });
});

describe("audit status", () => {
  it("sets status to done in an existing front matter", () => {
    expect(
      markAuditDone("---\nid: P9-01\nstatus: review\n---\n\nbody\n", ID),
    ).toBe("---\nid: P9-01\nstatus: done\n---\n\nbody\n");
  });

  it("adds a status line when front matter has none", () => {
    expect(markAuditDone("---\nid: P9-01\n---\n\nbody\n", ID)).toBe(
      "---\nid: P9-01\nstatus: done\n---\n\nbody\n",
    );
  });

  it("adds front matter when the entry has none", () => {
    expect(markAuditDone("# Audit\n", ID)).toBe(
      "---\nid: P9-01\nstatus: done\n---\n\n# Audit\n",
    );
  });
});

describe("parsers", () => {
  it("reads front matter", () => {
    expect(parseFrontMatter(taskFile("medium"))).toMatchObject({
      id: ID,
      risk: "medium",
    });
    expect(parseFrontMatter("no front matter")).toEqual({});
  });

  it("expands braces and parses the allowed files section", () => {
    expect(expandBraces("tasks/{todo,doing}/")).toEqual([
      "tasks/todo/",
      "tasks/doing/",
    ]);
    const parsed = parseAllowedFiles(taskFile("low"));
    expect(parsed.patterns).toEqual([
      "src/**",
      "docs/a/",
      "docs/b/",
      "app/package.json",
    ]);
    expect(parsed.scriptsOnly).toEqual(["app/package.json"]);
    expect(isAllowedFile(parsed.patterns, "src/deep/x.ts")).toBe(true);
    expect(isAllowedFile(parsed.patterns, "docs/a/x.md")).toBe(true);
    expect(isAllowedFile(parsed.patterns, "docs/c/x.md")).toBe(false);
    expect(isAllowedFile(parsed.patterns, "app/package-lock.json")).toBe(false);
  });

  it("parses review sections and checks them", () => {
    const head = "a".repeat(40);
    expect(parseReview(goodReview(head)).map((r) => r.reviewer)).toEqual([
      "reviewer",
      "security-reviewer",
    ]);
    expect(checkReviews(goodReview(head), ID, head)).toEqual([]);
    expect(checkReviews(goodReview(head), "P9-02", head).join()).toMatch(
      /is for task P9-01/,
    );
  });
});
