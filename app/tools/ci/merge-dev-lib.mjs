// Local enforcement of the merge rule (ADR-010 step 5, threat T8).
// mergeDev() merges task/<id> into dev with --no-ff, only when every check passes.
// It never merges into anything but dev. Every refusal throws a Refusal.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { dirtyFiles, git, repoRoot } from "./git.mjs";
import { readCiResult } from "./record-result.mjs";
import { globToRegExp } from "./secret-scan.mjs";

export const REVIEWERS = ["reviewer", "security-reviewer"];
export const MERGE_TARGET = "dev";
const ALLOWED_RISK = new Set(["low", "medium"]);
const REVIEW_DIR = "tasks/review";
const DONE_DIR = "tasks/done";
const TASK_DIRS = [
  REVIEW_DIR,
  "tasks/doing",
  "tasks/todo",
  "docs/architecture/tasks",
];
// Where the review gate reads a task's risk and allowed files (D-056): the queue
// checkout only, never the branch and never the docs copy.
export const QUEUE_TASK_DIRS = [REVIEW_DIR, "tasks/doing"];

// The security surface of D-055 item 2: an allowed-file pattern that can touch one of
// these areas needs both reviewers, whatever the task's risk. Each rule is a test on the
// pattern text (catches shorthand and new paths) plus probe paths the pattern's glob must
// not match (catches broad globs such as `app/**`). When in doubt the rule fires: an
// unneeded security review costs a little, a missed one costs the gate.
/** @typedef {{ category: string, re: RegExp, paths: string[] }} SurfaceRule */

/** @type {SurfaceRule[]} */
export const SECURITY_SURFACE = [
  {
    category: "the API",
    re: /(?:^|\/)api(?:\/|$)/,
    paths: ["app/api/src/index.ts"],
  },
  {
    category: "the content tools",
    re: /(?:^|\/)(?:tools\/content|content)(?:\/|$)/,
    paths: ["app/tools/content/src/reader.ts", "content/golden/x.json"],
  },
  {
    category: "network access",
    re: /fetch|network|provider|webhook/,
    paths: [
      "app/web/src/game/api/client.ts",
      "app/packages/scoring/src/providers/groq.ts",
      "app/tools/eval/src/chain-spec.ts",
      "app/tools/security/src/zap.ts",
    ],
  },
  {
    category: "dependencies",
    re: /package\.json$|package-lock|shrinkwrap|pnpm-lock|yarn\.lock/,
    paths: [
      "package.json",
      "app/package.json",
      "app/packages/scoring/package.json",
      "package-lock.json",
      "app/package-lock.json",
    ],
  },
  {
    category: "secrets handling",
    re: /secret|allowlist|\.dev\.vars|\.env\b|(?:^|\/)hooks(?:\/|$)|settings\.json/,
    paths: [
      ".dev.vars",
      "ops/secret-scan-allowlist.txt",
      "app/tools/ci/secret-scan.mjs",
      ".claude/settings.json",
      ".claude/hooks/pre-check.sh",
    ],
  },
  {
    // The gate itself (D-059): a task that can touch the review or merge tooling always
    // gets both reviewers, whatever its risk label, so the rule cannot be edited away
    // by a task the rule would have gated.
    category: "the review and merge gate tooling",
    re: /(?:^|\/)(?:tools\/ops(?:\/|$)|merge-dev)/,
    paths: [
      "app/tools/ops/review-lib.mjs",
      "app/tools/ops/review.mjs",
      "app/tools/ci/merge-dev-lib.mjs",
      "app/tools/ci/merge-dev.mjs",
    ],
  },
];

/**
 * The surface area one allowed-file pattern can touch, or null for none.
 * @param {string} pattern
 * @returns {{ category: string, pattern: string } | null}
 */
export function surfaceHit(pattern) {
  const lower = pattern.toLowerCase();
  const re = globToRegExp(pattern);
  for (const rule of SECURITY_SURFACE) {
    if (rule.re.test(lower) || rule.paths.some((path) => re.test(path)))
      return { category: rule.category, pattern };
  }
  return null;
}

/**
 * The required reviewer set for a task (D-055 item 2, D-056): both reviewers for high
 * risk or a security-surface allowed file, the reviewer alone otherwise.
 * @param {{ risk?: string, patterns: string[] }} task
 * @returns {{ required: string[], reason: string }}
 */
export function requiredReviewers({ risk, patterns }) {
  if (risk === "high")
    return { required: [...REVIEWERS], reason: "risk: high" };
  for (const pattern of patterns) {
    const hit = surfaceHit(pattern);
    if (hit)
      return {
        required: [...REVIEWERS],
        reason: `allowed files touch ${hit.category} (${pattern})`,
      };
  }
  return {
    required: ["reviewer"],
    reason: `risk: ${risk || "missing"}; allowed files touch none of the surfaces that need the security reviewer`,
  };
}

/**
 * Reads the task's risk and allowed files from the queue checkout and returns the
 * required reviewer set. Returns null when no task file is found there.
 * @param {{ root: string, id: string, dirs?: string[] }} options
 * @returns {{ taskFile: string, required: string[], reason: string } | null}
 */
export function queueGate({ root, id, dirs = QUEUE_TASK_DIRS }) {
  for (const dir of dirs) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    const name = readdirSync(abs).find(
      (f) => f.startsWith(`${id}-`) || f === `${id}.md`,
    );
    if (!name) continue;
    const taskFile = join(dir, name);
    const text = readFileSync(join(root, taskFile), "utf8");
    return {
      taskFile,
      ...requiredReviewers({
        risk: parseFrontMatter(text).risk ?? "",
        patterns: parseAllowedFiles(text).patterns,
      }),
    };
  }
  return null;
}

/**
 * Sets `status: done` in an audit entry's front matter. An entry without front matter gets
 * one, so `npm run metrics` can read it.
 * @param {string} text
 * @param {string} id
 * @returns {string}
 */
export function markAuditDone(text, id) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match)
    return `---\nid: ${id}\nstatus: done\n---\n\n${text.replace(/^\n+/, "")}`;
  const front = /** @type {string} */ (match[1]);
  const next = /^status:/m.test(front)
    ? front.replace(/^status:.*$/m, "status: done")
    : `${front}\nstatus: done`;
  return `---\n${next}\n---${text.slice(match[0].length)}`;
}

export class Refusal extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "Refusal";
  }
}

/** @param {string} text @returns {Record<string, string>} */
export function parseFrontMatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  /** @type {Record<string, string>} */
  const fields = {};
  if (!match) return fields;
  for (const line of /** @type {string} */ (match[1]).split(/\r?\n/)) {
    const kv = /^([A-Za-z_]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (kv)
      fields[/** @type {string} */ (kv[1])] = /** @type {string} */ (kv[2]);
  }
  return fields;
}

/** @param {string} pattern @returns {string[]} */
export function expandBraces(pattern) {
  const match = /\{([^{}]*)\}/.exec(pattern);
  if (!match) return [pattern];
  const head = pattern.slice(0, match.index);
  const tail = pattern.slice(match.index + match[0].length);
  return /** @type {string} */ (match[1])
    .split(",")
    .flatMap((option) => expandBraces(`${head}${option}${tail}`));
}

/**
 * Reads the "## Allowed files" section of a task file: every backtick-quoted path in a
 * bullet is an allowed pattern. A bullet that says "scripts only" restricts that
 * package.json to its `scripts` key.
 * @param {string} text
 * @returns {{ patterns: string[], scriptsOnly: string[] }}
 */
export function parseAllowedFiles(text) {
  const section = /^## Allowed files\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(
    text,
  );
  /** @type {string[]} */
  const patterns = [];
  /** @type {string[]} */
  const scriptsOnly = [];
  if (!section) return { patterns, scriptsOnly };
  for (const line of /** @type {string} */ (section[1]).split(/\r?\n/)) {
    if (!/^\s*[-*]\s/.test(line)) continue;
    for (const span of line.matchAll(/`([^`]+)`/g)) {
      for (const path of expandBraces(/** @type {string} */ (span[1]))) {
        patterns.push(path);
        if (/scripts only/i.test(line) && path.endsWith("package.json"))
          scriptsOnly.push(path);
      }
    }
  }
  return { patterns, scriptsOnly };
}

/** @param {string[]} patterns @param {string} file */
export function isAllowedFile(patterns, file) {
  return patterns.some((pattern) => globToRegExp(pattern).test(file));
}

/**
 * Parses a review file. Each `## ` section with a `reviewer:` field is one review record.
 * Fields are `key: value` lines (optionally bullets). A finding is blocking if its line
 * contains `[blocking]`.
 * @param {string} text
 * @returns {{ reviewer: string, model?: string, commit?: string, task?: string, verdict?: string, blocking: string[] }[]}
 */
export function parseReview(text) {
  const sections = text.split(/^## (?!#)/m);
  const records = [];
  for (const section of sections) {
    /** @type {Record<string, string>} */
    const fields = {};
    /** @type {string[]} */
    const blocking = [];
    for (const line of section.split(/\r?\n/)) {
      const kv =
        /^\s*(?:[-*]\s+)?\**(reviewer|model|commit|verdict|task)\**\s*:\s*(.+?)\s*$/i.exec(
          line,
        );
      if (kv) {
        const key = /** @type {string} */ (kv[1]).toLowerCase();
        if (!(key in fields))
          fields[key] = /** @type {string} */ (kv[2])
            .replace(/[`*]/g, "")
            .trim();
      }
      if (
        /\[blocking\]/i.test(line) ||
        /^\s*[-*]?\s*blocking\s*:\s*(?:yes|true)\b/i.test(line)
      ) {
        blocking.push(line.trim());
      }
    }
    if (fields.reviewer) {
      records.push({
        reviewer: fields.reviewer.toLowerCase(),
        model: fields.model,
        commit: fields.commit?.toLowerCase(),
        task: fields.task,
        verdict: fields.verdict?.toLowerCase(),
        blocking,
      });
    }
  }
  return records;
}

/**
 * @param {string} text review file content
 * @param {string} id
 * @param {string} head full sha of the branch head
 * @param {string[]} [required] reviewers that must have passed; records from other
 *   reviewers are kept but not required (D-056)
 * @returns {string[]} problems, empty when the reviews pass
 */
export function checkReviews(text, id, head, required = REVIEWERS) {
  const problems = [];
  const records = parseReview(text);
  for (const name of required) {
    const mine = records.filter((r) => r.reviewer === name);
    if (mine.length === 0) {
      problems.push(`no review from ${name}`);
      continue;
    }
    for (const r of mine) {
      if (r.task && r.task !== id)
        problems.push(`${name}: review is for task ${r.task}, not ${id}`);
      if (r.verdict !== "pass") {
        problems.push(
          `${name}: verdict is "${r.verdict ?? "missing"}", not pass`,
        );
      }
      if (r.blocking.length > 0)
        problems.push(`${name}: ${r.blocking.length} blocking finding(s)`);
      if (
        !r.commit ||
        !/^[0-9a-f]{7,40}$/.test(r.commit) ||
        !head.startsWith(r.commit)
      ) {
        problems.push(
          `${name}: reviewed commit ${r.commit ?? "(missing)"} is not the branch head ${head.slice(0, 10)}`,
        );
      }
    }
  }
  return problems;
}

/** @param {string} root @param {string} branch @returns {string | null} */
function worktreeOf(root, branch) {
  const out = git(["worktree", "list", "--porcelain"], { cwd: root }) ?? "";
  for (const block of out.split(/\n\n/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (
      path &&
      new RegExp(
        `^branch refs/heads/${branch.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}$`,
        "m",
      ).test(block)
    ) {
      return path;
    }
  }
  return null;
}

/** @param {string} root @param {string} name */
function branchExists(root, name) {
  return (
    git(["rev-parse", "--verify", "--quiet", `refs/heads/${name}`], {
      cwd: root,
      allowFail: true,
    }) !== null
  );
}

/**
 * Default CI re-run: `npm run ci` in the task's worktree. The result only counts if the
 * worktree has no uncommitted changes, because CI must have run on the branch head.
 * @param {{ root: string, branch: string, head: string }} ctx
 */
function defaultRunCi({ root, branch, head }) {
  const wt = worktreeOf(root, branch);
  if (!wt)
    return {
      passed: false,
      reason: `no worktree for ${branch} to re-run CI in`,
    };
  if (dirtyFiles(wt).length > 0) {
    return {
      passed: false,
      reason: `worktree ${wt} has uncommitted changes, so CI would not be for ${head.slice(0, 10)}`,
    };
  }
  const result = spawnSync("npm", ["run", "ci"], {
    cwd: join(wt, "app"),
    stdio: "inherit",
  });
  return { passed: result.status === 0, reason: "npm run ci failed" };
}

/**
 * @typedef {{
 *   id: string,
 *   target?: string,
 *   cwd?: string,
 *   runCi?: (ctx: { root: string, branch: string, head: string }) => { passed: boolean, reason?: string } | Promise<{ passed: boolean, reason?: string }>,
 *   now?: () => Date,
 *   log?: (line: string) => void,
 * }} MergeOptions
 */

/**
 * @param {MergeOptions} options
 * @returns {Promise<{ id: string, branch: string, head: string, mergeCommit: string, ci: string, risk: string, files: string[], warnings: string[] }>}
 */
export async function mergeDev(options) {
  const {
    id,
    target = MERGE_TARGET,
    now = () => new Date(),
    log = console.log,
  } = options;
  const runCi = options.runCi ?? defaultRunCi;
  const root = repoRoot(options.cwd ?? process.cwd());

  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/.test(id ?? "")) {
    throw new Refusal(`invalid task id "${id}"`);
  }
  if (target !== MERGE_TARGET) {
    throw new Refusal(
      `refusing to merge into "${target}": merge:dev only merges into ${MERGE_TARGET}`,
    );
  }
  const current = git(["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: root,
    allowFail: true,
  });
  if (current !== MERGE_TARGET) {
    throw new Refusal(
      `current branch is "${current ?? "unknown"}", not ${MERGE_TARGET}: run merge:dev from the checkout on ${MERGE_TARGET}`,
    );
  }
  const branch = `task/${id}`;
  if (!branchExists(root, branch))
    throw new Refusal(`branch ${branch} does not exist`);
  const dirty = dirtyFiles(root);
  if (dirty.length > 0) {
    throw new Refusal(
      `working tree is not clean (${dirty.slice(0, 5).join(", ")}); commit or stash first`,
    );
  }

  const head = /** @type {string} */ (
    git(["rev-parse", branch], { cwd: root })
  );

  // 1. Task file and risk. Read from this checkout, not from the branch, so a branch cannot
  // change its own risk label or allowed files.
  const taskFile = TASK_DIRS.flatMap((dir) => {
    const abs = join(root, dir);
    if (!existsSync(abs)) return [];
    const git_ = git(["ls-files", dir], { cwd: root }) ?? "";
    return git_
      .split("\n")
      .filter(
        (f) =>
          f.split("/").pop()?.startsWith(`${id}-`) || f.endsWith(`/${id}.md`),
      );
  })[0];
  if (!taskFile)
    throw new Refusal(`no task file for ${id} in ${TASK_DIRS.join(", ")}`);
  // The task moves to tasks/done/ in the merge commit, so it must be in review first.
  if (!taskFile.startsWith(`${REVIEW_DIR}/`))
    throw new Refusal(
      `task file ${taskFile} is not in ${REVIEW_DIR}/: run task:finish first`,
    );
  const doneRel = `${DONE_DIR}/${taskFile.slice(REVIEW_DIR.length + 1)}`;
  if (existsSync(join(root, doneRel)))
    throw new Refusal(`${doneRel} already exists`);
  const taskText = readFileSync(join(root, taskFile), "utf8");
  const risk = parseFrontMatter(taskText).risk ?? "";
  if (!ALLOWED_RISK.has(risk)) {
    throw new Refusal(
      `task ${id} has risk "${risk || "missing"}": only low and medium risk tasks may auto-merge; the owner merges the rest`,
    );
  }

  // 2. Changed files stay inside the task's allowed files.
  const { patterns, scriptsOnly } = parseAllowedFiles(taskText);
  if (patterns.length === 0)
    throw new Refusal(`task ${id} lists no allowed files`);
  const base = /** @type {string} */ (
    git(["merge-base", MERGE_TARGET, head], { cwd: root })
  );
  const files = (
    git(["diff", "--name-only", "--no-renames", "-z", base, head], {
      cwd: root,
    }) ?? ""
  )
    .split("\0")
    .filter(Boolean);
  if (files.length === 0)
    throw new Refusal(`${branch} has no changes relative to ${MERGE_TARGET}`);
  const outside = files.filter((f) => !isAllowedFile(patterns, f));
  if (outside.length > 0) {
    throw new Refusal(
      `${branch} changed files outside the task's allowed files: ${outside.join(", ")}`,
    );
  }
  for (const pkg of scriptsOnly) {
    if (!files.includes(pkg)) continue;
    /** @param {string} rev */
    const load = (rev) => {
      const raw = git(["show", `${rev}:${pkg}`], {
        cwd: root,
        allowFail: true,
      });
      try {
        return raw === null ? {} : JSON.parse(raw);
      } catch {
        throw new Refusal(`${pkg} is not valid JSON at ${rev.slice(0, 10)}`);
      }
    };
    const before = load(base);
    const after = load(head);
    delete before.scripts;
    delete after.scripts;
    if (!isDeepStrictEqual(before, after)) {
      throw new Refusal(
        `${branch} changed ${pkg} outside "scripts", which the task does not allow`,
      );
    }
  }

  // 3. Reviews: the required reviewers (D-055 item 2, D-056) with verdict pass, no
  // blocking findings, for the branch head. Reviews from other reviewers are extra and
  // do not block.
  const { required, reason } = requiredReviewers({ risk, patterns });
  const reviewFile = join(root, "ops", "reviews", `${id}.md`);
  if (!existsSync(reviewFile))
    throw new Refusal(`ops/reviews/${id}.md does not exist`);
  const problems = checkReviews(
    readFileSync(reviewFile, "utf8"),
    id,
    head,
    required,
  );
  if (problems.length > 0)
    throw new Refusal(`review check failed: ${problems.join("; ")}`);

  // 4. CI passed on the branch head: a recorded result for this commit, or a re-run.
  let ci = "recorded result";
  const recorded = readCiResult(root, head);
  if (!(recorded?.passed && recorded.clean)) {
    log(`no clean CI record for ${head.slice(0, 10)}; re-running CI`);
    const result = await runCi({ root, branch, head });
    if (!result.passed)
      throw new Refusal(
        `CI did not pass on ${branch} @ ${head.slice(0, 10)}: ${result.reason ?? "failed"}`,
      );
    ci = "re-run";
  }

  // 5. Merge with --no-ff.
  try {
    git(
      [
        "merge",
        "--no-ff",
        "-m",
        `Merge ${branch} into ${MERGE_TARGET}`,
        branch,
      ],
      { cwd: root },
    );
  } catch (error) {
    git(["merge", "--abort"], { cwd: root, allowFail: true });
    throw new Refusal(
      `merge of ${branch} into ${MERGE_TARGET} failed and was aborted: ${error.message}`,
    );
  }
  const mergeCommit = /** @type {string} */ (
    git(["rev-parse", "HEAD"], { cwd: root })
  );

  // 6. Clean up: worktree, local branch, remote branch if it was pushed.
  /** @type {string[]} */
  const warnings = [];
  const wt = worktreeOf(root, branch);
  if (wt && wt !== root) {
    if (
      git(["worktree", "remove", "--force", wt], {
        cwd: root,
        allowFail: true,
      }) === null
    ) {
      warnings.push(`could not remove worktree ${wt}`);
    }
  }
  if (git(["branch", "-d", branch], { cwd: root, allowFail: true }) === null) {
    warnings.push(`could not delete local branch ${branch}`);
  }
  const remotes = (git(["remote"], { cwd: root }) ?? "").split("\n");
  if (remotes.includes("origin")) {
    const onRemote = git(["ls-remote", "--heads", "origin", branch], {
      cwd: root,
      allowFail: true,
    });
    if (onRemote) {
      if (
        git(["push", "origin", "--delete", branch], {
          cwd: root,
          allowFail: true,
        }) === null
      ) {
        warnings.push(`could not delete remote branch origin/${branch}`);
      }
    }
  }

  // 7. Mark the audit entry done, append the result, move the task file to tasks/done/,
  // and commit all three together on dev.
  const auditRel = `ops/audit/${id}.md`;
  const auditFile = join(root, auditRel);
  mkdirSync(dirname(auditFile), { recursive: true });
  const entry = [
    "## Merge result",
    `- merged at: ${now().toISOString()}`,
    `- branch: ${branch} @ ${head}`,
    `- into: ${MERGE_TARGET}, merge commit ${mergeCommit}`,
    `- risk: ${risk}`,
    `- ci: passed (${ci})`,
    `- reviews: ${required.map((r) => `${r} pass`).join(", ")} (${reason})`,
    `- files changed: ${files.length}`,
    `- task file: moved to ${doneRel}`,
    ...warnings.map((w) => `- warning: ${w}`),
    "",
  ].join("\n");
  const existing = existsSync(auditFile)
    ? readFileSync(auditFile, "utf8")
    : `---\nid: ${id}\n---\n\n# Audit: ${id}\n`;
  writeFileSync(
    auditFile,
    `${markAuditDone(existing, id).trimEnd()}\n\n${entry}`,
  );
  mkdirSync(dirname(join(root, doneRel)), { recursive: true });
  git(["mv", taskFile, doneRel], { cwd: root });
  git(["add", auditRel], { cwd: root });
  git(
    [
      "commit",
      "-m",
      `audit: merge result for ${id}`,
      "--",
      auditRel,
      taskFile,
      doneRel,
    ],
    { cwd: root },
  );

  log(`merged ${branch} into ${MERGE_TARGET} (${mergeCommit.slice(0, 10)})`);
  for (const w of warnings) log(`warning: ${w}`);
  return { id, branch, head, mergeCommit, ci, risk, files, warnings };
}
