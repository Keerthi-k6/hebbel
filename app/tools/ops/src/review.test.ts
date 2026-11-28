import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

// The tools are plain .mjs files outside this package's type roots, so load them by URL.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const load = (path: string) => import(pathToFileURL(here(path)).href);
const lib = await load("../review-lib.mjs");
const cli = await load("../review.mjs");
const merge = await load("../../ci/merge-dev-lib.mjs");

const ID = "P9-01";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
const OTHER = "fedcba9876543210fedcba9876543210fedcba98";

function part(
  reviewer: string,
  opts: {
    commit?: string;
    verdict?: string;
    findings?: string;
    task?: string;
  } = {},
): string {
  return [
    `## Review: ${reviewer}`,
    "",
    `- task: ${opts.task ?? ID}`,
    `- reviewer: ${reviewer}`,
    "- model: opus",
    `- commit: ${opts.commit ?? HEAD}`,
    "",
    "### Findings",
    "",
    opts.findings ?? "- [non-blocking] src/a.ts:12 rename for clarity",
    "",
    `- verdict: ${opts.verdict ?? "pass"}`,
    "",
  ].join("\n");
}

const scratchBase = here("../../../.cache/tmp/");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function repo(parts: Record<string, string>): string {
  mkdirSync(scratchBase, { recursive: true });
  const root = mkdtempSync(join(scratchBase, "review-"));
  dirs.push(root);
  mkdirSync(join(root, "ops", "reviews"), { recursive: true });
  for (const [name, text] of Object.entries(parts))
    writeFileSync(join(root, "ops", "reviews", name), text);
  return root;
}

const goodParts = () => ({
  [`${ID}.reviewer.md`]: part("reviewer"),
  [`${ID}.security.md`]: part("security-reviewer", { findings: "- none" }),
});

describe("combined review accepted by merge-dev", () => {
  it("combines a valid pair into one file the merge parser accepts", () => {
    const root = repo(goodParts());
    const result = lib.combineReview({ root, id: ID, head: HEAD });
    const file = join(root, "ops", "reviews", `${ID}.md`);
    expect(result.file).toBe(file);
    expect(result.mergeProblems).toEqual([]);
    const text = readFileSync(file, "utf8");
    const records = merge.parseReview(text);
    expect(records.map((r: { reviewer: string }) => r.reviewer)).toEqual([
      "reviewer",
      "security-reviewer",
    ]);
    expect(
      records.every((r: { verdict: string }) => r.verdict === "pass"),
    ).toBe(true);
    expect(merge.checkReviews(text, ID, HEAD)).toEqual([]);
    expect(lib.checkCombined({ root, id: ID, head: HEAD })).toEqual([]);
    // Parts are removed so the checkout stays clean for merge:dev.
    expect(existsSync(join(root, "ops", "reviews", `${ID}.reviewer.md`))).toBe(
      false,
    );
    expect(existsSync(join(root, "ops", "reviews", `${ID}.security.md`))).toBe(
      false,
    );
  });

  it("accepts an abbreviated commit that prefixes the head, and keeps parts on request", () => {
    const root = repo({
      [`${ID}.reviewer.md`]: part("reviewer", { commit: HEAD.slice(0, 12) }),
      [`${ID}.security.md`]: part("security-reviewer", { findings: "- none" }),
    });
    const result = lib.combineReview({
      root,
      id: ID,
      head: HEAD,
      keepParts: true,
    });
    expect(result.mergeProblems).toEqual([]);
    expect(existsSync(join(root, "ops", "reviews", `${ID}.reviewer.md`))).toBe(
      true,
    );
  });

  it("can be re-run over its own earlier output", () => {
    const root = repo(goodParts());
    lib.combineReview({ root, id: ID, head: HEAD });
    for (const [name, text] of Object.entries(goodParts()))
      writeFileSync(join(root, "ops", "reviews", name), text);
    expect(() => lib.combineReview({ root, id: ID, head: HEAD })).not.toThrow();
  });
});

describe("planted blocking finding", () => {
  const blockingParts = () => ({
    [`${ID}.reviewer.md`]: part("reviewer", {
      verdict: "block",
      findings:
        "- [blocking] app/api/src/x.ts:7 edits a file outside the allowed files",
    }),
    [`${ID}.security.md`]: part("security-reviewer", { findings: "- none" }),
  });

  it("combines but the merge logic refuses", () => {
    const root = repo(blockingParts());
    const result = lib.combineReview({ root, id: ID, head: HEAD });
    expect(result.verdicts.reviewer).toBe("block");
    const problems = merge.checkReviews(
      readFileSync(result.file, "utf8"),
      ID,
      HEAD,
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('reviewer: verdict is "block"'),
        expect.stringContaining("reviewer: 1 blocking finding(s)"),
      ]),
    );
    expect(result.mergeProblems).toEqual(problems);
  });

  it("refuses a pass verdict that hides a blocking finding", () => {
    const root = repo({
      ...goodParts(),
      [`${ID}.reviewer.md`]: part("reviewer", {
        findings: "- [blocking] src/a.ts:1 bad",
      }),
    });
    expect(() => lib.combineReview({ root, id: ID, head: HEAD })).toThrow(
      /verdict is pass but 1/,
    );
  });

  it("refuses a second heading that would hide a blocking finding from the parser", () => {
    const sneaky = `${part("reviewer").replace("- verdict: pass\n", "")}\n## Notes\n\n- [blocking] src/a.ts:1 bad\n\n- verdict: pass\n`;
    const root = repo({ ...goodParts(), [`${ID}.reviewer.md`]: sneaky });
    expect(() => lib.combineReview({ root, id: ID, head: HEAD })).toThrow(
      /one "## " section/,
    );
  });
});

describe("combine refuses bad parts", () => {
  const refuses = (parts: Record<string, string>, pattern: RegExp) => {
    const root = repo(parts);
    expect(() => lib.combineReview({ root, id: ID, head: HEAD })).toThrow(
      pattern,
    );
    const combined = join(root, "ops", "reviews", `${ID}.md`);
    // Nothing is written, and a hand-written file is left untouched.
    if (existsSync(combined))
      expect(readFileSync(combined, "utf8")).toBe("# a hand-written review\n");
  };

  it("a missing part", () => {
    refuses(
      { [`${ID}.reviewer.md`]: part("reviewer") },
      /security-reviewer: part file is missing/,
    );
  });
  it("a bad verdict", () => {
    refuses(
      {
        ...goodParts(),
        [`${ID}.reviewer.md`]: part("reviewer", { verdict: "maybe" }),
      },
      /expected pass or block/,
    );
  });
  it("the wrong commit", () => {
    refuses(
      {
        ...goodParts(),
        [`${ID}.security.md`]: part("security-reviewer", {
          commit: OTHER,
          findings: "- none",
        }),
      },
      /is not the branch head/,
    );
  });
  it("the wrong task", () => {
    refuses(
      {
        ...goodParts(),
        [`${ID}.reviewer.md`]: part("reviewer", { task: "P9-02" }),
      },
      /not P9-01/,
    );
  });
  it("a part that names the other reviewer", () => {
    refuses(
      {
        ...goodParts(),
        [`${ID}.reviewer.md`]: part("security-reviewer", {
          findings: "- none",
        }),
      },
      /part names reviewer "security-reviewer"/,
    );
  });
  it("a finding without file and line", () => {
    refuses(
      {
        ...goodParts(),
        [`${ID}.reviewer.md`]: part("reviewer", {
          findings: "- [non-blocking] naming is off",
        }),
      },
      /finding must be/,
    );
  });
  it("a verdict that is not the last line", () => {
    refuses(
      {
        ...goodParts(),
        [`${ID}.reviewer.md`]: `${part("reviewer")}\nExtra notes.\n`,
      },
      /last non-empty line/,
    );
  });
  it("a combined file it did not write", () => {
    refuses(
      { ...goodParts(), [`${ID}.md`]: "# a hand-written review\n" },
      /not written by review.mjs/,
    );
  });
});

describe("prose notes between the findings and the verdict", () => {
  it("accepts a plain note that is not a finding", () => {
    const parts = goodParts();
    parts[`${ID}.security.md`] = part("security-reviewer", {
      findings:
        "- none\n\nChecked against the base commit. No secrets in the added lines.",
    });
    const root = repo(parts);
    const result = lib.combineReview({ root, id: ID, head: HEAD });
    expect(result.mergeProblems).toEqual([]);
  });

  it("refuses a note that carries the blocking tag, which merge-dev would count", () => {
    const parts = goodParts();
    parts[`${ID}.security.md`] = part("security-reviewer", {
      findings: "- none\n\nNote: this is a [blocking] concern in prose.",
    });
    const root = repo(parts);
    expect(() => lib.combineReview({ root, id: ID, head: HEAD })).toThrow(
      /note line holds the blocking tag/,
    );
  });
});

describe("prompts and template", () => {
  it("names distinct output files and the exact head", () => {
    const root = repo({});
    const prompts = lib.prepareReview({ root, id: ID, head: HEAD });
    expect(prompts.map((p: { agent: string }) => p.agent)).toEqual([
      "reviewer",
      "security-reviewer",
    ]);
    expect(prompts[0].prompt).toContain(
      `Write ONLY ops/reviews/${ID}.reviewer.md`,
    );
    expect(prompts[1].prompt).toContain(
      `Write ONLY ops/reviews/${ID}.security.md`,
    );
    for (const p of prompts) {
      expect(p.prompt).toContain(`- commit: ${HEAD}`);
      expect(p.out.endsWith(".md")).toBe(true);
    }
    expect(prompts[0].out).not.toBe(prompts[1].out);
  });

  it("the example part in a prompt passes the part check once findings are replaced", () => {
    const [first] = lib.prepareReview({ root: repo({}), id: ID, head: HEAD });
    const block = /```\n([\s\S]*?)\n```/.exec(first.prompt)?.[1] ?? "";
    const filled = block
      .split("\n")
      .filter((l) => !l.startsWith("- [") && !l.startsWith("(or"))
      .join("\n")
      .replace("### Findings\n", "### Findings\n\n- none")
      .replace("<your model name>", "opus");
    const checked = lib.checkPart(filled, {
      id: ID,
      reviewer: "reviewer",
      head: HEAD,
    });
    expect(checked.problems).toEqual([]);
  });

  it("TEMPLATE.md has the sections and fields merge-dev parses", () => {
    const template = readFileSync(
      here("../../../../ops/reviews/TEMPLATE.md"),
      "utf8",
    );
    const filled = template
      .replaceAll("<task id>", ID)
      .replaceAll(/<model[^>]*>/g, "opus")
      .replaceAll(/<full 40[^>]*>/g, HEAD)
      .replaceAll("[blocking|non-blocking]", "[non-blocking]")
      .replaceAll(
        /^- \[non-blocking\] <file>.*$/gm,
        "- [non-blocking] a.ts:1 note",
      )
      .replaceAll("- none\n", "")
      .replaceAll("pass | block", "pass");
    const records = merge.parseReview(filled);
    expect(records.map((r: { reviewer: string }) => r.reviewer)).toEqual(
      merge.REVIEWERS,
    );
    expect(merge.checkReviews(filled, ID, HEAD)).toEqual([]);
  });
});

describe("cli", () => {
  it("prints usage on missing arguments", () => {
    const lines: string[] = [];
    expect(cli.main([], { log: (l: string) => lines.push(l) })).toBe(2);
    expect(lines[0]).toContain("usage");
  });
});
