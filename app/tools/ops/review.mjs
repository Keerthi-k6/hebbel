// Review flow command line (P0-08).
//   node tools/ops/review.mjs prepare <id> [--head <sha>] [--json]
//   node tools/ops/review.mjs combine <id> [--head <sha>] [--keep-parts]
//   node tools/ops/review.mjs check   <id> [--head <sha>]
// Run from the checkout that will run `npm run merge:dev` (normally dev).
import { fileURLToPath } from "node:url";
import { git, repoRoot } from "../ci/git.mjs";
import {
  checkCombined,
  combineReview,
  prepareReview,
  ReviewError,
} from "./review-lib.mjs";

const USAGE =
  "usage: review.mjs prepare|combine|check <task id> [--head <sha>] [--json] [--keep-parts]";

/** @param {string} root @param {string} id @param {string | undefined} given */
function resolveHead(root, id, given) {
  const ref = given ?? `refs/heads/task/${id}`;
  const sha = git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
    cwd: root,
    allowFail: true,
  });
  if (!sha) throw new ReviewError(`cannot resolve ${ref} to a commit`);
  return sha;
}

/**
 * @param {string[]} argv
 * @param {{ cwd?: string, log?: (line: string) => void }} [io]
 * @returns {number} exit code
 */
export function main(argv, { cwd = process.cwd(), log = console.log } = {}) {
  const [command, id, ...rest] = argv;
  const flags = new Set(rest.filter((a) => a.startsWith("--")));
  const headIdx = rest.indexOf("--head");
  const headArg = headIdx >= 0 ? rest[headIdx + 1] : undefined;
  if (!command || !id || (headIdx >= 0 && !headArg)) {
    log(USAGE);
    return 2;
  }
  try {
    const root = repoRoot(cwd);
    const head = resolveHead(root, id, headArg);
    if (command === "prepare") {
      const gate = prepareReview({ root, id, head });
      if (flags.has("--json")) {
        log(JSON.stringify(gate, null, 2));
      } else {
        log(`required reviewers: ${gate.required.join(", ")} (${gate.reason})`);
        for (const p of gate.prompts) {
          log(`===== agent: ${p.agent} | writes: ${p.out} =====`);
          log(p.prompt);
        }
      }
      return 0;
    }
    if (command === "combine") {
      const result = combineReview({
        root,
        id,
        head,
        keepParts: flags.has("--keep-parts"),
      });
      log(`wrote ${result.file} for commit ${head.slice(0, 10)}`);
      log(
        `required reviewers: ${result.required.join(", ")} (${result.reason})`,
      );
      for (const [name, verdict] of Object.entries(result.verdicts))
        log(`${name}: ${verdict}`);
      for (const name of Object.keys(result.verdicts).filter(
        (n) => !result.required.includes(n),
      ))
        log(`extra review kept: ${name} (not required for this task)`);
      if (result.mergeProblems.length > 0) {
        log(`merge:dev would refuse: ${result.mergeProblems.join("; ")}`);
        return 1;
      }
      log(
        "merge:dev would accept these reviews. Commit the file on dev before merging.",
      );
      return 0;
    }
    if (command === "check") {
      const problems = checkCombined({ root, id, head });
      if (problems.length > 0) {
        log(`merge:dev would refuse: ${problems.join("; ")}`);
        return 1;
      }
      log("ok");
      return 0;
    }
    log(USAGE);
    return 2;
  } catch (error) {
    log(`review: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
