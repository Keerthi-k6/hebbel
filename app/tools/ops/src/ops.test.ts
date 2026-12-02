import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { finishTask } from "./finish.ts";
import {
  type Git,
  OpsError,
  parseChecks,
  parseFrontmatter,
  setSection,
} from "./lib.ts";
import { writeMetrics } from "./metrics.ts";
import { pruneWorktrees, worktreeWarning } from "./prune.ts";
import { startTask } from "./start.ts";

let root: string;

// Scratch-repo tests spawn git and touch the disk; they time out at the default 5000 ms
// when several agents share the machine (D-020, D-047b).
const SCRATCH_TEST_TIMEOUT_MS = 30_000;

function task(
  folder: string,
  id: string,
  extra = "",
  checks = "`echo ok`",
): void {
  const dir = join(root, "tasks", folder);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${id}-thing.md`),
    `---\nid: ${id}\ntitle: Thing ${id}\nmodel: sonnet\ndepends_on: [${extra}]\n---\n\n## Checks\n\n${checks}\n\n## Out of scope\n\n- nothing\n`,
  );
}

const where = (folder: string, id: string): boolean =>
  existsSync(join(root, "tasks", folder, `${id}-thing.md`));

function fakeGit(calls: string[][] = [], worktrees = ""): Git {
  return (args) => {
    calls.push(args);
    if (args[0] === "rev-parse") return "abc123";
    if (args[0] === "worktree" && args[1] === "list") return worktrees;
    return "";
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hebbel-ops-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("task:start", { timeout: SCRATCH_TEST_TIMEOUT_MS }, () => {
  it("refuses an unknown id and an invalid id", () => {
    expect(() => startTask(root, "P9-99", { git: fakeGit() })).toThrow(
      /Unknown task id/,
    );
    expect(() => startTask(root, "nope", { git: fakeGit() })).toThrow(
      /Invalid task id/,
    );
    expect(() => startTask(root, undefined, { git: fakeGit() })).toThrow(
      OpsError,
    );
  });

  it("refuses a task that is not in todo", () => {
    task("doing", "P1-01");
    task("review", "P1-02");
    expect(() => startTask(root, "P1-01", { git: fakeGit() })).toThrow(
      /not tasks\/todo/,
    );
    expect(() => startTask(root, "P1-02", { git: fakeGit() })).toThrow(
      /not tasks\/todo/,
    );
  });

  it("refuses when a dependency is not done, and changes nothing", () => {
    task("todo", "P1-01");
    task("review", "P1-02");
    task("todo", "P1-03", "P1-01, P1-02");
    const calls: string[][] = [];
    expect(() => startTask(root, "P1-03", { git: fakeGit(calls) })).toThrow(
      /unmet dependencies.*P1-01, P1-02/,
    );
    expect(calls).toHaveLength(0);
    expect(where("todo", "P1-03")).toBe(true);
    expect(existsSync(join(root, "ops", "audit", "P1-03.md"))).toBe(false);
  });

  it("refuses a dependency that does not exist at all", () => {
    task("todo", "P1-03", "P1-99");
    expect(() => startTask(root, "P1-03", { git: fakeGit() })).toThrow(/P1-99/);
  });

  it("starts a task: worktree, branch, move and audit entry", () => {
    task("done", "P1-01");
    task("todo", "P1-02", "P1-01");
    const calls: string[][] = [];
    startTask(root, "P1-02", {
      git: fakeGit(calls),
      agent: "builder-core",
      now: () => "2026-11-28T10:00:00Z",
    });
    expect(calls[0]).toEqual([
      "worktree",
      "add",
      "-b",
      "task/P1-02",
      join(root, ".worktrees", "P1-02"),
    ]);
    expect(where("doing", "P1-02")).toBe(true);
    const { data } = parseFrontmatter(
      readFileSync(join(root, "ops", "audit", "P1-02.md"), "utf8"),
    );
    expect(data).toMatchObject({
      id: "P1-02",
      agent: "builder-core",
      model: "sonnet",
      started: "2026-11-28T10:00:00Z",
      status: "doing",
      base: "abc123",
    });
  });

  it("records the agent and model from HEBBEL_AGENT and HEBBEL_MODEL", () => {
    task("todo", "P1-01");
    const saved = {
      agent: process.env.HEBBEL_AGENT,
      model: process.env.HEBBEL_MODEL,
    };
    process.env.HEBBEL_AGENT = "builder-api";
    process.env.HEBBEL_MODEL = "haiku";
    try {
      startTask(root, "P1-01", { git: fakeGit() });
    } finally {
      for (const [key, value] of [
        ["HEBBEL_AGENT", saved.agent],
        ["HEBBEL_MODEL", saved.model],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    const { data } = parseFrontmatter(
      readFileSync(join(root, "ops", "audit", "P1-01.md"), "utf8"),
    );
    expect(data).toMatchObject({ agent: "builder-api", model: "haiku" });
  });

  it("leaves the task in todo when git refuses", () => {
    task("todo", "P1-01");
    const failing: Git = () => {
      throw new Error("fatal: branch exists");
    };
    expect(() => startTask(root, "P1-01", { git: failing })).toThrow(
      /branch exists/,
    );
    expect(where("todo", "P1-01")).toBe(true);
  });

  it("refuses to overwrite an existing audit entry", () => {
    task("todo", "P1-01");
    mkdirSync(join(root, "ops", "audit"), { recursive: true });
    writeFileSync(join(root, "ops", "audit", "P1-01.md"), "x");
    expect(() => startTask(root, "P1-01", { git: fakeGit() })).toThrow(
      /already exists/,
    );
  });
});

describe("task:finish", { timeout: SCRATCH_TEST_TIMEOUT_MS }, () => {
  const start = (id: string): void => {
    task("todo", id, "", "`echo one`\n`echo two`");
    startTask(root, id, { git: fakeGit(), now: () => "2026-11-28T10:00:00Z" });
  };

  it("refuses an unknown id", () => {
    expect(() => finishTask(root, "P9-99", { git: fakeGit() })).toThrow(
      /Unknown task id/,
    );
  });

  it("refuses a task that is not in doing", () => {
    task("todo", "P1-01");
    task("review", "P1-02");
    task("done", "P1-03");
    for (const id of ["P1-01", "P1-02", "P1-03"]) {
      expect(() => finishTask(root, id, { git: fakeGit() })).toThrow(
        /not tasks\/doing/,
      );
    }
  });

  it("refuses a doing task that has no audit entry", () => {
    task("doing", "P1-01");
    expect(() => finishTask(root, "P1-01", { git: fakeGit() })).toThrow(
      /No audit entry/,
    );
  });

  it("records passing checks and moves the task to review", () => {
    start("P1-01");
    const ran: string[] = [];
    finishTask(root, "P1-01", {
      git: fakeGit(),
      runner: (command) => {
        ran.push(command);
        return { code: 0, output: "" };
      },
      now: () => "2026-11-28T10:30:00Z",
    });
    expect(ran).toEqual(["echo one", "echo two"]);
    expect(where("review", "P1-01")).toBe(true);
    const text = readFileSync(join(root, "ops", "audit", "P1-01.md"), "utf8");
    expect(parseFrontmatter(text).data).toMatchObject({
      status: "review",
      finished: "2026-11-28T10:30:00Z",
    });
    expect(text).toContain("- pass: `echo one`");
  });

  it("keeps the task in doing and counts a retry when a check fails", () => {
    start("P1-01");
    expect(() =>
      finishTask(root, "P1-01", {
        git: fakeGit(),
        runner: (c) => ({ code: c === "echo two" ? 2 : 0, output: "boom" }),
      }),
    ).toThrow(/Checks failed/);
    expect(where("doing", "P1-01")).toBe(true);
    const text = readFileSync(join(root, "ops", "audit", "P1-01.md"), "utf8");
    expect(parseFrontmatter(text).data).toMatchObject({
      status: "doing",
      retries: "1",
    });
    expect(text).toContain("FAIL (exit 2): `echo two`");
    expect(text).toContain("boom");
  });
});

describe("metrics", { timeout: SCRATCH_TEST_TIMEOUT_MS }, () => {
  it("aggregates audit entries and skips the template", () => {
    const dir = join(root, "ops", "audit");
    mkdirSync(dir, { recursive: true });
    const entry = (
      id: string,
      status: string,
      finished: string,
      interventions: number,
    ): void =>
      writeFileSync(
        join(dir, `${id}.md`),
        `---\nid: ${id}\nagent: a\nmodel: sonnet\nstarted: 2026-11-28T10:00:00Z\nfinished: ${finished}\nstatus: ${status}\ninterventions: ${interventions}\nretries: 1\ntokens: 1000\nescaped_defects: 0\nblocked_changes: 2\n---\n`,
      );
    entry("P1-01", "done", "2026-11-28T10:30:00Z", 1);
    entry("P1-02", "doing", "", 0);
    writeFileSync(join(dir, "TEMPLATE.md"), "---\nid: P1-xx\n---\n");
    writeMetrics(root);
    const out = readFileSync(join(root, "playbook", "metrics.md"), "utf8");
    expect(out).toContain("| Audit entries | 2 |");
    expect(out).toContain("| Tasks done | 1 |");
    expect(out).toContain("| Average minutes per finished task | 30.0 |");
    expect(out).toContain("| Interventions per task | 0.50 |");
    expect(out).toContain("| Blocked bad changes | 4 |");
    expect(out).not.toContain("P1-xx");
  });
});

describe("worktrees:prune", { timeout: SCRATCH_TEST_TIMEOUT_MS }, () => {
  const listing = (ids: string[]): string =>
    ids
      .map(
        (id) =>
          `worktree ${join(root, ".worktrees", id)}\nHEAD abc\nbranch refs/heads/task/${id}\n`,
      )
      .join("\n");

  it("removes worktrees of done and abandoned tasks only", () => {
    task("done", "P1-01");
    task("doing", "P1-02");
    task("review", "P1-03");
    task("doing", "P1-04");
    mkdirSync(join(root, "ops", "audit"), { recursive: true });
    writeFileSync(
      join(root, "ops", "audit", "P1-04.md"),
      "---\nid: P1-04\nstatus: abandoned\n---\n",
    );
    const calls: string[][] = [];
    const lines = pruneWorktrees(root, {
      git: fakeGit(
        calls,
        listing(["P1-01", "P1-02", "P1-03", "P1-04", "P1-05"]),
      ),
    });
    const removed = calls.filter((c) => c[1] === "remove").map((c) => c[2]);
    expect(removed).toEqual([
      join(root, ".worktrees", "P1-01"),
      join(root, ".worktrees", "P1-04"),
      join(root, ".worktrees", "P1-05"),
    ]);
    expect(calls.filter((c) => c[0] === "branch").map((c) => c[2])).toEqual([
      "task/P1-01",
      "task/P1-04",
      "task/P1-05",
    ]);
    expect(lines).toHaveLength(3);
  });

  it("ignores worktrees outside .worktrees and does nothing in a dry run", () => {
    task("done", "P1-01");
    const outside = `worktree ${join(root, "elsewhere")}\nHEAD abc\nbranch refs/heads/task/P1-01\n`;
    const calls: string[][] = [];
    expect(pruneWorktrees(root, { git: fakeGit(calls, outside) })).toEqual([
      "Nothing to prune.",
    ]);
    pruneWorktrees(root, {
      git: fakeGit(calls, listing(["P1-01"])),
      dryRun: true,
    });
    expect(
      calls.filter((c) => c[1] === "remove" || c[0] === "branch"),
    ).toHaveLength(0);
  });

  it("warns above three task worktrees", () => {
    expect(
      worktreeWarning(root, fakeGit([], listing(["P1-01", "P1-02", "P1-03"]))),
    ).toBe("");
    expect(
      worktreeWarning(
        root,
        fakeGit([], listing(["P1-01", "P1-02", "P1-03", "P1-04"])),
      ),
    ).toMatch(/4 task worktrees/);
  });
});

describe("helpers", () => {
  it("parses checks and replaces sections", () => {
    expect(
      parseChecks("## Checks\n\n- `a b`\n`c`\n\n## Out of scope\n`d`"),
    ).toEqual(["a b", "c"]);
    expect(setSection("## A\n\nold\n\n## B\n\nkeep\n", "A", "new")).toBe(
      "## A\n\nnew\n\n## B\n\nkeep\n",
    );
  });
});
