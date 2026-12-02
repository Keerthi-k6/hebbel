/**
 * Leak check for the live web build (P2-02, D-029). The build:live script runs it
 * on the fresh dist folder, so a build that would ship private or dev-only material
 * fails before the Worker upload, and deploy:dry/deploy can never skip it.
 *
 * Usage (from app/web/):
 *   node --no-warnings --experimental-strip-types src/build/check-live-dist.ts dist
 *
 * No packages: node builtins only, run under --experimental-strip-types. Failures
 * name the file and the rule, never the matched text (the text itself could be the
 * leak). The rules:
 *
 *   - dev hosts and flags: 127.0.0.1, localhost, JUDGE_MODE, dev-stub,
 *     local-dev-only-seed, .dev.vars
 *   - the static demo stand-in client and its bundled fixture day (marker strings
 *     of src/layouts/demo.ts and src/game/api/static-demo.ts)
 *   - the dev lab handle (__hebbelLab), and a dev/lab page that is more than the
 *     production stub (larger than 12 KB)
 *   - key-shaped strings: gsk_ followed by 20 or more characters
 *   - the bundled Worker content, plain, JSON-escaped or base64-encoded: the check
 *     decodes app/api/src/content/bundled.generated.ts (every day and fixture) and
 *     fails on a prompt id, an explanation, a source URL, or any listed answer or
 *     alias of 12 or more characters, except inside the allowlisted guide copy.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The generated Worker content, decoded by the bundled-content rule. */
const BUNDLED_SOURCE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "api",
  "src",
  "content",
  "bundled.generated.ts",
);

/** The dev lab page inside dist, and the size the production stub stays under. */
const LAB_PAGE = "dev/lab/index.html";
const LAB_PAGE_MAX_BYTES = 12 * 1024;

/** The lab test handle (app/web/src/lab/handle.ts), dev only (D-017). */
const LAB_HANDLE = "__hebbelLab";

/**
 * Marker strings of the static demo (P1-84): the stand-in client's storage-key
 * marker and demo line (src/layouts/demo.ts) and two strings of the fixture day
 * its client bundles. The same strings the build tests in src/layouts/ use.
 */
const DEMO_MARKERS = [
  "__HEBBEL_STATIC_DEMO__",
  "This is a demo with sample prompts. Your scores stay on this device.",
  "Name a programming language",
  "2026-12-01-1",
];

/**
 * Substring rules: the needle and the rule id reported for it. The needles are
 * dev-only vocabulary that must never reach a live build.
 */
const STRING_RULES: readonly { rule: string; needle: string }[] = [
  { rule: "loopback-address", needle: "127.0.0.1" },
  { rule: "localhost", needle: "localhost" },
  { rule: "judge-mode-flag", needle: "JUDGE_MODE" },
  { rule: "dev-stub", needle: "dev-stub" },
  { rule: "dev-seed", needle: "local-dev-only-seed" },
  { rule: "dev-vars-file", needle: ".dev.vars" },
  { rule: "lab-handle", needle: LAB_HANDLE },
];

/** A Groq key shape: gsk_ followed by 20 or more key characters. */
const KEY_SHAPE = /gsk_[A-Za-z0-9_-]{20,}/;

/**
 * The owner brief's example panel (ops/design-brief-v9.md, "How to play") is
 * permanent site copy on the guide page, and D-071 allowlists its exact strings.
 * The same list lives in src/layouts/demo-build.test.ts and seo-build.test.ts;
 * no shared export exists, so it is repeated here on purpose (P2-02 criterion 3).
 * Exact strings only: any other appearance of the words still fails.
 */
const GUIDE_PANEL_ALLOWLIST = [
  "Pinecone — Slop — +5 pts",
  "Qdrant — Fine-tuned — +45 pts",
  "Both fit. Qdrant leaves a stronger trace. The mascot has already formed an opinion.",
];

/**
 * The fly-through's sample prompts (D-067): the owner pulled the sample run forward on
 * 2026-11-30. These are the brief's public example prompts (ops/design-brief-v9.md,
 * first playable set), shown only in the fly-through, never day content — but the
 * first one equals the fixture day's first prompt, so the normal build's client
 * bundles carry it too (found in the P2-03 build:live run). The same list lives in
 * src/layouts/seo-build.test.ts; no shared export exists, so it is repeated here on
 * purpose. Client bundles are stripped before the demo-marker scan; HTML pages keep
 * the full guard.
 */
const SAMPLE_RUN_PROMPTS = [
  "Name a programming language.",
  "Name a vector database.",
  "Name an AI benchmark.",
  "Name a company that makes AI chips.",
  "Name an open-weight model family.",
  "Name a developer tool that uses AI.",
  "Name a GPU programming framework.",
];

/** Removes the sample-run prompts; exact strings only, so near misses still fail. */
function stripSampleRunPrompts(text: string): string {
  return SAMPLE_RUN_PROMPTS.reduce((t, p) => t.replaceAll(p, ""), text);
}

export interface LeakFailure {
  /** The file below dist, with forward slashes. */
  file: string;
  /** The rule id; the matched text is never included. */
  rule: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Collects the leak needles of one decoded day: prompt ids, explanations, source
 * URLs, and every listed answer or alias of 12 or more characters. Narrowing by
 * hand: the check runs outside the workspace build, so it imports no schemas.
 */
function collectDayNeedles(day: unknown, out: Set<string>): void {
  if (!isRecord(day) || !Array.isArray(day.prompts)) return;
  for (const prompt of day.prompts) {
    if (!isRecord(prompt)) continue;
    if (typeof prompt.id === "string") out.add(prompt.id);
    if (typeof prompt.explanation === "string") out.add(prompt.explanation);
    if (!Array.isArray(prompt.answers)) continue;
    for (const answer of prompt.answers) {
      if (!isRecord(answer)) continue;
      const texts = [answer.display, answer.id];
      if (Array.isArray(answer.aliases)) texts.push(...answer.aliases);
      for (const text of texts) {
        if (typeof text === "string" && text.length >= 12) out.add(text);
      }
      if (!Array.isArray(answer.sources)) continue;
      for (const source of answer.sources) {
        if (isRecord(source) && typeof source.url === "string") {
          out.add(source.url);
        }
      }
    }
  }
}

/**
 * The needles for the bundled-content rule, derived from the text of
 * bundled.generated.ts: every base64 day and fixture is decoded, and each needle
 * is searched plain, JSON-escaped and (for needles of 12 or more characters)
 * base64-encoded, so a leak in any of the three forms fails.
 */
export function bundledLeakNeedles(bundledText: string): string[] {
  const needles = new Set<string>();
  for (const match of bundledText.matchAll(/"([A-Za-z0-9+/]{16,}={0,2})"/g)) {
    const b64 = match[1] ?? "";
    let day: unknown;
    try {
      day = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    } catch {
      continue;
    }
    needles.add(b64);
    collectDayNeedles(day, needles);
  }
  const out = new Set<string>();
  for (const needle of needles) {
    out.add(needle);
    const escaped = JSON.stringify(needle).slice(1, -1);
    if (escaped !== needle) out.add(escaped);
    if (needle.length >= 12) {
      out.add(Buffer.from(needle, "utf8").toString("base64"));
    }
  }
  return [...out];
}

/** Reads and decodes the generated Worker content; throws when it is missing. */
export function loadBundledNeedles(): string[] {
  return bundledLeakNeedles(readFileSync(BUNDLED_SOURCE, "utf8"));
}

/** The failure lines: file and rule only, never the matched text. */
export function formatFailures(failures: readonly LeakFailure[]): string[] {
  return failures.map((f) => `${f.file}: ${f.rule}`);
}

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listFiles(path);
    return [path];
  });
}

/**
 * Runs every rule over the built site. Throws when dist is missing (the check
 * runs right after the build, so a missing folder is a build failure, not a
 * leak). Returns one failure per file and rule.
 */
export function checkLiveDist(
  distDir: string,
  options: { bundledText?: string } = {},
): LeakFailure[] {
  const bundled = options.bundledText
    ? bundledLeakNeedles(options.bundledText)
    : loadBundledNeedles();
  const failures = new Map<string, LeakFailure>();
  const add = (file: string, rule: string) => {
    failures.set(`${file}\u0000${rule}`, { file, rule });
  };
  for (const path of listFiles(distDir)) {
    const file = relative(distDir, path).split("\\").join("/");
    const text = readFileSync(path, "utf8");
    for (const { rule, needle } of STRING_RULES) {
      if (text.includes(needle)) add(file, rule);
    }
    if (KEY_SHAPE.test(text)) add(file, "api-key-shape");
    // The sample-run strip applies to client bundles only: the prompts are fly-through
    // copy that ships in the bundles, while the HTML pages keep the full demo guard.
    const isBundle = /\.(js|css)$/.test(file);
    const bundleText = isBundle ? stripSampleRunPrompts(text) : text;
    for (const marker of DEMO_MARKERS) {
      if (bundleText.includes(marker)) add(file, "static-demo-client");
    }
    // The guide-panel allowlist applies to the bundled content only: the panel is
    // site copy, while the dev strings above must fail wherever they appear.
    const stripped = GUIDE_PANEL_ALLOWLIST.reduce(
      (t, row) => t.replaceAll(row, ""),
      text,
    );
    for (const needle of bundled) {
      if (stripped.includes(needle)) {
        add(file, "bundled-content");
        break;
      }
    }
    if (file === LAB_PAGE && statSync(path).size > LAB_PAGE_MAX_BYTES) {
      add(file, "lab-page-size");
    }
  }
  return [...failures.values()].sort((a, b) =>
    `${a.file}${a.rule}` < `${b.file}${b.rule}` ? -1 : 1,
  );
}

function main(argv: readonly string[]): number {
  const dist = argv[2];
  if (!dist) {
    console.error(
      "usage: node --no-warnings --experimental-strip-types src/build/check-live-dist.ts <dist>",
    );
    return 2;
  }
  let failures: LeakFailure[];
  try {
    failures = checkLiveDist(dist);
  } catch (error) {
    console.error(
      `check-live-dist: cannot check ${dist}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return 2;
  }
  if (failures.length > 0) {
    console.error(`check-live-dist: ${failures.length} leak(s) in ${dist}`);
    for (const line of formatFailures(failures)) console.error(`  ${line}`);
    console.error(
      "the live build must not ship dev or private content; fix the build input, not this check",
    );
    return 1;
  }
  console.log(`check-live-dist: ok (${dist})`);
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exit(main(process.argv));
}
