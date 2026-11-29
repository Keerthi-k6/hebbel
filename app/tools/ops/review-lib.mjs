// Review flow helpers (P0-08). The reviewer agents each write their own part file;
// combineReview() checks them and joins them into the single ops/reviews/<id>.md that
// the merge script (tools/ci/merge-dev-lib.mjs) reads. The parser, the pass/block rules
// and the required reviewer set (D-055 item 2, D-056) come from merge-dev-lib, so the
// two cannot drift apart.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  checkReviews,
  parseReview,
  queueGate,
  REVIEWERS,
} from "../ci/merge-dev-lib.mjs";

export const COMBINED_MARKER =
  "<!-- combined by tools/ops/review.mjs; do not edit by hand -->";

/**
 * @typedef {{ reviewer: string, agent: string, suffix: string }} Part
 * @type {Part[]}
 */
export const PARTS = [
  { reviewer: "reviewer", agent: "reviewer", suffix: "reviewer" },
  {
    reviewer: "security-reviewer",
    agent: "security-reviewer",
    suffix: "security",
  },
];

export class ReviewError extends Error {
  /** @param {string} message @param {string[]} [problems] */
  constructor(message, problems = []) {
    super(problems.length > 0 ? `${message}: ${problems.join("; ")}` : message);
    this.name = "ReviewError";
    this.problems = problems;
  }
}

/** @param {string} id */
export function assertId(id) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,40}$/.test(id ?? ""))
    throw new ReviewError(`invalid task id "${id}"`);
}

/** @param {string} head */
export function assertHead(head) {
  if (!/^[0-9a-f]{40}$/.test(head ?? ""))
    throw new ReviewError(
      `head must be a full 40-character sha, got "${head}"`,
    );
}

/** @param {string} root @param {string} id */
export function reviewsDir(root, id) {
  assertId(id);
  return join(root, "ops", "reviews");
}

/** @param {string} root @param {string} id @param {Part} part */
export function partPath(root, id, part) {
  return join(reviewsDir(root, id), `${id}.${part.suffix}.md`);
}

/** @param {string} root @param {string} id */
export function combinedPath(root, id) {
  return join(reviewsDir(root, id), `${id}.md`);
}

/**
 * Checks one reviewer's part file. A part is exactly one `## ` section: header fields,
 * a `### Findings` list, and the verdict as the last line.
 * @param {string} text
 * @param {{ id: string, reviewer: string, head: string }} expect
 * @returns {{ problems: string[], body: string, verdict?: string, blocking: number }}
 */
export function checkPart(text, { id, reviewer, head }) {
  /** @type {string[]} */
  const problems = [];
  const lines = text.split(/\r?\n/);
  const headings = lines.filter((l) => /^## (?!#)/.test(l));
  const firstIdx = lines.findIndex((l) => l.trim() !== "");
  if (
    headings.length !== 1 ||
    firstIdx < 0 ||
    !/^## (?!#)/.test(lines[firstIdx] ?? "")
  ) {
    problems.push(
      `${reviewer}: part must be one "## " section that starts the file (found ${headings.length} headings)`,
    );
    return { problems, body: "", blocking: 0 };
  }
  const records = parseReview(text);
  const record = records[0];
  if (records.length !== 1 || !record) {
    problems.push(
      `${reviewer}: expected one record with a reviewer: field, found ${records.length}`,
    );
    return { problems, body: "", blocking: 0 };
  }
  if (record.reviewer !== reviewer)
    problems.push(`${reviewer}: part names reviewer "${record.reviewer}"`);
  if (record.task !== id)
    problems.push(
      `${reviewer}: part is for task "${record.task ?? "(missing)"}", not ${id}`,
    );
  if (!record.model) problems.push(`${reviewer}: model is missing`);
  if (
    !record.commit ||
    !/^[0-9a-f]{7,40}$/.test(record.commit) ||
    !head.startsWith(record.commit)
  ) {
    problems.push(
      `${reviewer}: reviewed commit ${record.commit ?? "(missing)"} is not the branch head ${head.slice(0, 10)}`,
    );
  }
  if (record.verdict !== "pass" && record.verdict !== "block") {
    problems.push(
      `${reviewer}: verdict is "${record.verdict ?? "missing"}", expected pass or block`,
    );
  }

  // Structure: findings between "### Findings" and the verdict line, verdict last.
  const nonEmpty = lines.filter((l) => l.trim() !== "");
  const last = nonEmpty[nonEmpty.length - 1] ?? "";
  if (!/^\s*(?:[-*]\s+)?verdict\s*:\s*(pass|block)\s*$/i.test(last))
    problems.push(
      `${reviewer}: the last non-empty line must be "verdict: pass" or "verdict: block"`,
    );
  const findingsIdx = lines.findIndex((l) => /^### Findings\s*$/.test(l));
  if (findingsIdx < 0) {
    problems.push(`${reviewer}: missing "### Findings" heading`);
  } else {
    const lastIdx = lines.lastIndexOf(last);
    for (const line of lines.slice(findingsIdx + 1, lastIdx)) {
      if (line.trim() === "" || /^\s+\S/.test(line)) continue;
      if (!/^\s*[-*]\s/.test(line)) {
        // A plain prose note (for example "Checked against ..."). It is not a finding, but
        // merge:dev counts any line holding the blocking tag, so a note must not carry it.
        if (/\[blocking\]/i.test(line))
          problems.push(
            `${reviewer}: a note line holds the blocking tag; write it as a finding bullet: ${line.trim().slice(0, 80)}`,
          );
        continue;
      }
      if (/^- none\s*$/.test(line)) continue;
      if (/^- \[(?:blocking|non-blocking)\] \S+:\d+\S*\s+\S/.test(line))
        continue;
      problems.push(
        `${reviewer}: finding must be "- [blocking|non-blocking] <file>:<line> <reason>" or "- none": ${line.trim().slice(0, 80)}`,
      );
    }
  }
  if (record.verdict === "pass" && record.blocking.length > 0)
    problems.push(
      `${reviewer}: verdict is pass but ${record.blocking.length} finding(s) are blocking`,
    );
  const body = lines
    .slice(firstIdx + 1)
    .join("\n")
    .trim();
  return {
    problems,
    body,
    verdict: record.verdict,
    blocking: record.blocking.length,
  };
}

/**
 * The required reviewer set for a task, read from the task file in the queue checkout
 * (tasks/review/ or tasks/doing/, never the branch). Throws when the queue checkout has
 * no task file, because the set cannot be decided without it.
 * @param {string} root @param {string} id
 * @returns {{ taskFile: string, required: string[], reason: string }}
 */
function gateFor(root, id) {
  const gate = queueGate({ root, id });
  if (!gate)
    throw new ReviewError(
      `no task file for ${id} in tasks/review/ or tasks/doing/: the required reviewers follow the task's risk and allowed files (D-056)`,
    );
  return gate;
}

/**
 * Joins the part files into the format merge-dev reads. Pure: no file access. Parts from
 * reviewers who are not required are still checked and kept; a missing required part is
 * a problem.
 * @param {{ id: string, head: string, parts: Record<string, string | null | undefined>, required?: string[] }} input
 * @returns {{ text: string | null, problems: string[], verdicts: Record<string, string | undefined> }}
 */
export function combineParts({ id, head, parts, required = REVIEWERS }) {
  assertId(id);
  assertHead(head);
  /** @type {string[]} */
  const problems = [];
  /** @type {Record<string, string | undefined>} */
  const verdicts = {};
  /** @type {string[]} */
  const sections = [];
  for (const part of PARTS) {
    const text = parts[part.reviewer];
    if (text == null || text.trim() === "") {
      if (required.includes(part.reviewer))
        problems.push(`${part.reviewer}: part file is missing or empty`);
      continue;
    }
    const checked = checkPart(text, { id, reviewer: part.reviewer, head });
    problems.push(...checked.problems);
    verdicts[part.reviewer] = checked.verdict;
    sections.push(`## Review: ${part.reviewer}\n\n${checked.body}\n`);
  }
  if (problems.length > 0) return { text: null, problems, verdicts };
  const text = `# Review: ${id}\n\n${COMBINED_MARKER}\n\n${sections.join("\n")}`;
  // Self-check with the merge script's own parser: every required reviewer present.
  const roles = new Set(parseReview(text).map((r) => r.reviewer));
  for (const name of required)
    if (!roles.has(name))
      problems.push(`combined file lost the ${name} section`);
  return { text: problems.length > 0 ? null : text, problems, verdicts };
}

/**
 * Reads the parts, refuses on any problem, writes ops/reviews/<id>.md and removes the
 * part files (so the checkout stays clean for merge:dev once the combined file is committed).
 * @param {{ root: string, id: string, head: string, keepParts?: boolean }} options
 * @returns {{ file: string, required: string[], reason: string, verdicts: Record<string, string | undefined>, mergeProblems: string[] }}
 */
export function combineReview({ root, id, head, keepParts = false }) {
  const gate = gateFor(root, id);
  const target = combinedPath(root, id);
  if (
    existsSync(target) &&
    !readFileSync(target, "utf8").includes(COMBINED_MARKER)
  ) {
    throw new ReviewError(
      `${target} exists and was not written by review.mjs; move it aside (reviewers must write the part files named in the prompt)`,
    );
  }
  /** @type {Record<string, string | null>} */
  const parts = {};
  for (const part of PARTS) {
    const file = partPath(root, id, part);
    parts[part.reviewer] = existsSync(file) ? readFileSync(file, "utf8") : null;
  }
  const { text, problems, verdicts } = combineParts({
    id,
    head,
    parts,
    required: gate.required,
  });
  if (text === null) throw new ReviewError("refusing to combine", problems);
  mkdirSync(reviewsDir(root, id), { recursive: true });
  writeFileSync(target, text);
  if (!keepParts)
    for (const part of PARTS) rmSync(partPath(root, id, part), { force: true });
  return {
    file: target,
    required: gate.required,
    reason: gate.reason,
    verdicts,
    mergeProblems: checkReviews(text, id, head, gate.required),
  };
}

/**
 * Dry run of the merge script's review gate on ops/reviews/<id>.md.
 * @param {{ root: string, id: string, head: string }} options
 * @returns {string[]} problems, empty when merge:dev would accept the reviews
 */
export function checkCombined({ root, id, head }) {
  assertHead(head);
  const gate = gateFor(root, id);
  const file = combinedPath(root, id);
  if (!existsSync(file)) return [`ops/reviews/${id}.md does not exist`];
  return checkReviews(readFileSync(file, "utf8"), id, head, gate.required);
}

/**
 * The prompt for one reviewer agent. Each agent runs in a fresh context and writes only
 * the part file named here, which overrides the output path in its agent definition.
 * @param {{ id: string, part: Part, head: string, outPath: string, worktree?: string }} input
 */
export function buildPrompt({ id, part, head, outPath, worktree }) {
  assertId(id);
  assertHead(head);
  const security = part.reviewer === "security-reviewer";
  const focus = security
    ? "Review for secrets, injection, unsafe commands and dependency risk, using your checklist."
    : "Review against the task file and the contracts, using your checklist.";
  return [
    `Review task ${id} as ${part.reviewer}. ${focus}`,
    "",
    `- Branch: task/${id}`,
    `- Commit to review (the branch head): ${head}`,
    worktree
      ? `- Worktree: ${worktree}`
      : "- Worktree: none; use git against the branch",
    `- Task file: tasks/review/${id}.md, or its copy under docs/architecture/tasks/`,
    `- Inspect with git, for example: git log dev..task/${id} and git diff dev...task/${id}`,
    "",
    "Output:",
    `- Write ONLY ${outPath}. This overrides the output path in your agent instructions. Do not write ops/reviews/${id}.md or ops/reviews/${id}-security.md.`,
    `- Before you finish, run git rev-parse task/${id}. If it is not ${head}, say so in your reply and do not write a verdict for a different commit.`,
    "",
    "File format (a review script checks it, and the merge script reads it):",
    "",
    "```",
    `## Review: ${part.reviewer}`,
    "",
    `- task: ${id}`,
    `- reviewer: ${part.reviewer}`,
    "- model: <your model name>",
    `- commit: ${head}`,
    "",
    "### Findings",
    "",
    "- [blocking] <file>:<line> <what is wrong, and the fix>",
    "- [non-blocking] <file>:<line> <what is wrong, and the fix>",
    "(or the single line: - none)",
    "",
    "- verdict: pass",
    "```",
    "",
    "Format rules:",
    "- The file starts with the one `## ` heading. Use no other `## ` heading.",
    "- Every finding is one bullet with a file and a line (use :0 when it applies to the whole file) and is tagged blocking or non-blocking. List only the findings you keep, with the tag you chose.",
    "- Write the blocking tag only on a real blocking finding, never in prose or examples. Put the file and line at the start of the finding.",
    "- The last line is the verdict: `- verdict: pass` or `- verdict: block`. Use block if any finding is blocking, and pass only if none is.",
    "- The review script and the merge script refuse a file that breaks these rules, or a commit that is not the branch head.",
    "",
  ].join("\n");
}

/**
 * Builds the prompts for the required reviewers (D-056): the set follows the task's risk
 * and allowed files, read from the queue checkout.
 * @param {{ root: string, id: string, head: string }} options
 * @returns {{ required: string[], reason: string, prompts: { reviewer: string, agent: string, out: string, prompt: string }[] }}
 */
export function prepareReview({ root, id, head }) {
  const gate = gateFor(root, id);
  const wt = join(root, ".worktrees", id);
  const worktree = existsSync(wt) ? wt : undefined;
  const prompts = PARTS.filter((part) =>
    gate.required.includes(part.reviewer),
  ).map((part) => {
    const out = partPath(root, id, part);
    return {
      reviewer: part.reviewer,
      agent: part.agent,
      out,
      prompt: buildPrompt({
        id,
        part,
        head,
        outPath: `ops/reviews/${id}.${part.suffix}.md`,
        worktree,
      }),
    };
  });
  return { required: gate.required, reason: gate.reason, prompts };
}
