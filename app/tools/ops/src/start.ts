import { existsSync } from "node:fs";
import {
  auditPath,
  findTask,
  type Git,
  list,
  moveTask,
  nowIso,
  OpsError,
  parseFrontmatter,
  readText,
  realGit,
  requireTask,
  str,
  worktreeDir,
  writeText,
} from "./lib.ts";

export interface StartOptions {
  agent?: string;
  model?: string;
  git?: Git;
  now?: () => string;
}

/** Start a task: check dependencies, branch and worktree, move to doing, open the audit entry. */
export function startTask(
  root: string,
  id: string | undefined,
  options: StartOptions = {},
): string {
  const git = options.git ?? realGit;
  const task = requireTask(root, id);
  if (task.folder !== "todo") {
    throw new OpsError(
      `Task ${task.id} is in tasks/${task.folder}/, not tasks/todo/. Only a todo task can be started.`,
    );
  }

  const { data } = parseFrontmatter(readText(task.path));
  const unmet = list(data.depends_on).filter(
    (dep) => findTask(root, dep)?.folder !== "done",
  );
  if (unmet.length > 0) {
    throw new OpsError(
      `Task ${task.id} has unmet dependencies (not in tasks/done/): ${unmet.join(", ")}.`,
    );
  }

  const audit = auditPath(root, task.id);
  if (existsSync(audit))
    throw new OpsError(
      `Audit entry ops/audit/${task.id}.md already exists. Refusing to overwrite it.`,
    );
  const dir = worktreeDir(root, task.id);
  if (existsSync(dir))
    throw new OpsError(`.worktrees/${task.id} already exists.`);

  // Create the worktree first: if git refuses, nothing has moved yet.
  const branch = `task/${task.id}`;
  git(["worktree", "add", "-b", branch, dir], root);
  const base = git(["rev-parse", "HEAD"], dir);

  moveTask(root, task, "doing");
  const agent = options.agent ?? process.env.HEBBEL_AGENT ?? "unassigned";
  const model =
    options.model ?? process.env.HEBBEL_MODEL ?? (str(data.model) || "unknown");
  const started = (options.now ?? nowIso)();
  writeText(
    audit,
    `---
id: ${task.id}
title: ${str(data.title)}
agent: ${agent}
model: ${model}
started: ${started}
finished:
status: doing
base: ${base}
branch: ${branch}
interventions: 0
retries: 0
tokens:
escaped_defects: 0
blocked_changes: 0
---

# Audit: ${task.id} ${str(data.title)}

## Files changed

## Checks

## Review verdicts

## Human interventions

## Advisor advice

## Notes
`,
  );
  return `Started ${task.id} on branch ${branch} in .worktrees/${task.id}. Audit entry: ops/audit/${task.id}.md`;
}
