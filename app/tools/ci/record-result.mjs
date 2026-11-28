// Records "CI passed" for the current commit, as the last step of `npm run ci`.
// merge:dev reads this record. The result is stored in the shared .git directory, so every
// worktree sees it and it is never committed. It only counts when the tree was clean.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { commonGitDir, dirtyFiles, git, repoRoot } from "./git.mjs";

/** @param {string} root @param {string} sha */
function recordPath(root, sha) {
  return join(commonGitDir(root), "hebbel-ci", `${sha}.json`);
}

/**
 * @param {string} cwd
 * @returns {{ sha: string, passed: boolean, clean: boolean, recordedAt: string }}
 */
export function recordCiResult(cwd) {
  const root = repoRoot(cwd);
  const sha = /** @type {string} */ (git(["rev-parse", "HEAD"], { cwd: root }));
  const entry = {
    sha,
    passed: true,
    clean: dirtyFiles(root).length === 0,
    recordedAt: new Date().toISOString(),
  };
  const file = recordPath(root, sha);
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `${JSON.stringify(entry, null, 2)}\n`);
  return entry;
}

/**
 * @param {string} cwd
 * @param {string} sha
 * @returns {{ sha: string, passed: boolean, clean: boolean, recordedAt: string } | null}
 */
export function readCiResult(cwd, sha) {
  try {
    return JSON.parse(readFileSync(recordPath(repoRoot(cwd), sha), "utf8"));
  } catch {
    return null;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const entry = recordCiResult(process.cwd());
  console.log(
    `ci: recorded pass for ${entry.sha.slice(0, 10)}${entry.clean ? "" : " (working tree not clean, so merge:dev will re-run CI)"}`,
  );
}
