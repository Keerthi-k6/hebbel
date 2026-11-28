import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  auditPath,
  findTask,
  type Git,
  listWorktrees,
  parseFrontmatter,
  readText,
  realGit,
  str,
} from "./lib.ts";

export const WORKTREE_LIMIT = 3;

export interface PruneOptions {
  git?: Git;
  dryRun?: boolean;
  /** Remove even if the worktree has uncommitted changes. */
  force?: boolean;
}

/** Worktrees under .worktrees/ that belong to a task branch. */
export function taskWorktrees(
  root: string,
  git: Git,
): { id: string; path: string; branch: string }[] {
  const prefix = resolve(root, ".worktrees") + sep;
  return listWorktrees(root, git).flatMap((w) => {
    const branch = w.branch ?? "";
    return resolve(w.path).startsWith(prefix) && branch.startsWith("task/")
      ? [{ id: branch.slice("task/".length), path: w.path, branch }]
      : [];
  });
}

/** A task is stale when it is in done/, marked abandoned in its audit entry, or has no task file at all. */
export function staleReason(root: string, id: string): string | undefined {
  const task = findTask(root, id);
  if (task?.folder === "done") return "done";
  const audit = auditPath(root, id);
  if (
    existsSync(audit) &&
    str(parseFrontmatter(readText(audit)).data.status) === "abandoned"
  )
    return "abandoned";
  if (!task) return "abandoned (no task file)";
  return undefined;
}

export function pruneWorktrees(
  root: string,
  options: PruneOptions = {},
): string[] {
  const git = options.git ?? realGit;
  const lines: string[] = [];
  for (const worktree of taskWorktrees(root, git)) {
    const reason = staleReason(root, worktree.id);
    if (!reason) continue;
    if (options.dryRun) {
      lines.push(
        `Would remove ${worktree.path} and branch ${worktree.branch} (${reason}).`,
      );
      continue;
    }
    try {
      git(
        [
          "worktree",
          "remove",
          ...(options.force ? ["--force"] : []),
          worktree.path,
        ],
        root,
      );
      git(["branch", "-D", worktree.branch], root);
      lines.push(
        `Removed ${worktree.path} and branch ${worktree.branch} (${reason}).`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message.split("\n")[0] : String(error);
      lines.push(
        `Skipped ${worktree.path}: ${message}. Use --force to remove a dirty worktree.`,
      );
    }
  }
  return lines.length > 0 ? lines : ["Nothing to prune."];
}

/** For the Stop hook: a warning when more than three task worktrees exist, otherwise an empty string. */
export function worktreeWarning(root: string, git: Git = realGit): string {
  const count = taskWorktrees(root, git).length;
  return count > WORKTREE_LIMIT
    ? `Warning: ${count} task worktrees exist in .worktrees/ (limit ${WORKTREE_LIMIT}). Run npm run worktrees:prune.`
    : "";
}
