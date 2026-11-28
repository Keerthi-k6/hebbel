// Small git helpers shared by the local CI scripts. No dependencies.
import { execFileSync } from "node:child_process";

/**
 * Run git and return stdout without the trailing newline.
 * With allowFail the function returns null instead of throwing.
 * @param {string[]} args
 * @param {{ cwd?: string, input?: string, allowFail?: boolean }} [options]
 * @returns {string | null}
 */
export function git(args, options = {}) {
  const { cwd, input, allowFail = false } = options;
  try {
    const out = execFileSync("git", args, {
      cwd,
      input,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
    });
    return out.replace(/\r?\n$/, "");
  } catch (error) {
    if (allowFail) return null;
    const stderr = error?.stderr ? String(error.stderr).trim() : "";
    throw new Error(`git ${args.join(" ")} failed: ${stderr || error.message}`);
  }
}

/** @param {string} cwd */
export function repoRoot(cwd) {
  return /** @type {string} */ (git(["rev-parse", "--show-toplevel"], { cwd }));
}

/**
 * Directory shared by all worktrees of the repository (the main .git folder).
 * @param {string} cwd
 */
export function commonGitDir(cwd) {
  return /** @type {string} */ (
    git(["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd })
  );
}

/**
 * Changed or untracked files in the working tree. Compiler build-info files are
 * ignored because tsc -b rewrites them on every run.
 * @param {string} cwd
 * @returns {string[]}
 */
export function dirtyFiles(cwd) {
  const out =
    git(["status", "--porcelain", "--untracked-files=normal"], { cwd }) ?? "";
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3))
    .filter((file) => !file.endsWith(".tsbuildinfo"));
}
