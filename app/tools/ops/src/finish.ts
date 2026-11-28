import { existsSync } from "node:fs";
import {
  auditPath,
  type CheckRunner,
  type Git,
  moveTask,
  nowIso,
  OpsError,
  parseChecks,
  parseFrontmatter,
  readText,
  realGit,
  realRunner,
  requireTask,
  setFrontmatter,
  setSection,
  str,
  worktreeDir,
  writeText,
} from "./lib.ts";

export interface FinishOptions {
  git?: Git;
  runner?: CheckRunner;
  now?: () => string;
}

function changedFiles(git: Git, cwd: string, base: string): string[] {
  const files = new Set<string>();
  try {
    if (base)
      for (const f of git(["diff", "--name-only", base, "HEAD"], cwd).split(
        "\n",
      ))
        files.add(f);
    for (const line of git(["status", "--porcelain"], cwd).split("\n")) {
      const path = line.slice(3).trim();
      if (path) files.add(path.replace(/^.* -> /, ""));
    }
  } catch {
    // The listing is a convenience. A git failure must not block recording the checks.
  }
  files.delete("");
  return [...files].sort();
}

/** Finish a task: run its checks, record them, and move it to review if they all pass. */
export function finishTask(
  root: string,
  id: string | undefined,
  options: FinishOptions = {},
): string {
  const git = options.git ?? realGit;
  const runner = options.runner ?? realRunner;
  const task = requireTask(root, id);
  if (task.folder !== "doing") {
    throw new OpsError(
      `Task ${task.id} is in tasks/${task.folder}/, not tasks/doing/. Only a started task can be finished.`,
    );
  }
  const audit = auditPath(root, task.id);
  if (!existsSync(audit)) {
    throw new OpsError(
      `No audit entry ops/audit/${task.id}.md. Start the task with task:start first.`,
    );
  }

  const commands = parseChecks(readText(task.path));
  if (commands.length === 0)
    throw new OpsError(
      `Task ${task.id} lists no checks in its Checks section.`,
    );

  const dir = worktreeDir(root, task.id);
  const cwd = existsSync(dir) ? dir : root;
  const when = (options.now ?? nowIso)();
  const results = commands.map((command) => ({
    command,
    ...runner(command, cwd),
  }));
  const failed = results.filter((r) => r.code !== 0);

  let text = readText(audit);
  const base = str(parseFrontmatter(text).data.base);
  const block = [
    `Run at ${when} in ${cwd === dir ? `.worktrees/${task.id}` : "the repository root"}:`,
    "",
    ...results.map(
      (r) =>
        `- ${r.code === 0 ? "pass" : `FAIL (exit ${r.code})`}: \`${r.command}\``,
    ),
    ...failed.flatMap((r) => [
      "",
      `Output of \`${r.command}\` (last lines):`,
      "",
      "```",
      r.output,
      "```",
    ]),
  ].join("\n");
  text = setSection(text, "Checks", block, "append");
  text = setSection(
    text,
    "Files changed",
    changedFiles(git, cwd, base)
      .map((f) => `- ${f}`)
      .join("\n") || "- none",
  );

  if (failed.length > 0) {
    const retries = Number(str(parseFrontmatter(text).data.retries)) || 0;
    writeText(audit, setFrontmatter(text, { retries: String(retries + 1) }));
    throw new OpsError(
      `Checks failed for ${task.id} (${failed.map((r) => r.command).join("; ")}). Task stays in tasks/doing/. Details in ops/audit/${task.id}.md.`,
    );
  }

  writeText(audit, setFrontmatter(text, { finished: when, status: "review" }));
  moveTask(root, task, "review");
  return `Finished ${task.id}: ${results.length} check(s) passed, moved to tasks/review/.`;
}
